// Receipts: well-known funds and their top holdings, from SEC Form 13F filings.
//
//   node scripts/funds.mjs           fetch, print a summary, write supabase/funds_seed.sql
//   node scripts/funds.mjs --push    also load the fund rows and their holdings live
//   node scripts/funds.mjs --check   only count what is live now (no SEC requests)
//   node scripts/funds.mjs --saved [--push]   no SEC requests: show (and with --push load)
//                                    the rows already saved in supabase/funds_seed.sql
//
// Node 24, no dependencies. Same reading rules as scripts/holdings.mjs:
// 'current' is the latest 13F-HR filing, 'past' the one before it; top 10 long
// positions by value, weights as a share of the filing's total; option lines
// (put/call) are never listed. A 13F lists US-listed positions at a quarter
// end and is filed up to 45 days later: a snapshot, not a live portfolio.
//
// A fund row has NO performance figures on purpose: a fund has no listed
// share to price, so every number stays empty. Nothing here invents one.
//
// SEC fair-access rules: a User-Agent that says who is asking, and at most
// 2 requests a second. If the SEC refuses (HTTP 403 or 429) the script stops;
// it does not retry or disguise itself.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { rpc, runFile } from './admin.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'supabase', 'funds_seed.sql');
const PUSH = process.argv.includes('--push');
const CHECK = process.argv.includes('--check');
const SAVED = process.argv.includes('--saved'); // no SEC requests: use the rows already in supabase/funds_seed.sql
const SEC_UA = 'ReceiptsBuilderDay/1.0 (hackathon demo)';
const TOP = 10;
const FRESH_QUARTERS = ['2026-09-30', '2026-06-30']; // a fund whose latest filing is older is left out

const PLAIN = 'Holdings only. This fund has no listed share to price.';
const SLICE = 'Holdings only: the US-listed shares it reports to the SEC, a slice of the whole fund.';

// `expect` must match the filer name the SEC returns for that CIK, or the fund is left out.
const FUNDS = [
  { id: 'temasek', name: 'Temasek', role: "Singapore's state investment company", cik: 1021944, expect: /Temasek/i, region: 'sg', since_label: SLICE },
  { id: 'gic', name: 'GIC', role: "Singapore's sovereign wealth fund", cik: 930796, expect: /\bGIC\b/i, region: 'sg', since_label: SLICE },
  { id: 'bridgewater', name: 'Bridgewater Associates', role: 'Founded by Ray Dalio', cik: 1350694, expect: /Bridgewater Associates/i },
  { id: 'renaissance', name: 'Renaissance Technologies', role: 'Founded by Jim Simons', cik: 1037389, expect: /Renaissance Technologies/i },
  { id: 'tiger-global', name: 'Tiger Global', role: 'Founded by Chase Coleman', cik: 1167483, expect: /Tiger Global/i },
  { id: 'soros-fund', name: 'Soros Fund Management', role: "George Soros's family office", cik: 1029160, expect: /Soros Fund Management/i },
  { id: 'duquesne', name: 'Duquesne Family Office', role: "Stanley Druckenmiller's family office", cik: 1536411, expect: /Duquesne Family Office/i },
  { id: 'appaloosa', name: 'Appaloosa', role: 'Founded by David Tepper', cik: 1656456, expect: /Appaloosa/i },
  { id: 'third-point', name: 'Third Point', role: 'Founded by Dan Loeb', cik: 1040273, expect: /Third Point/i },
  { id: 'baupost', name: 'Baupost Group', role: 'Led by Seth Klarman', cik: 1061768, expect: /Baupost/i },
  { id: 'himalaya', name: 'Himalaya Capital', role: 'Founded by Li Lu', cik: 1709323, expect: /Himalaya Capital/i },
  { id: 'greenlight', name: 'Greenlight Capital', role: 'Founded by David Einhorn', cik: 1079114, expect: /Greenlight Capital/i },
  // An existing person row: holdings only, its people row is never touched here.
  { id: 'icahn', cik: 921669, expect: /Icahn/i, holdingsOnly: true },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastCall = 0;
async function sec(url) {
  const wait = lastCall + 600 - Date.now(); // at most 2 requests a second
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const res = await fetch(url, {
    headers: { 'User-Agent': SEC_UA, 'Accept-Encoding': 'gzip, deflate' },
    signal: AbortSignal.timeout(60000),
  });
  if (res.status === 403 || res.status === 429) {
    const err = new Error(`The SEC refused the request (HTTP ${res.status}) for ${url}`);
    err.blocked = true;
    throw err;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

const unescapeXml = (s) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&quot;/g, '"');
const tag = (block, name) =>
  block.match(new RegExp(`<(?:\\w+:)?${name}>\\s*([^<]*?)\\s*</(?:\\w+:)?${name}>`))?.[1] ?? null;
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-/&(.])([a-z])/g, (_, a, b) => a + b.toUpperCase());
const human = (iso) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Positions of one filing, biggest first, with the filing's total value.
async function readFiling(cik, accession) {
  const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}`;
  const index = JSON.parse(await sec(`${folder}/index.json`));
  const tables = (index.directory?.item ?? [])
    .filter((f) => /\.xml$/i.test(f.name) && !/primary_doc/i.test(f.name))
    .sort((a, b) => Number(b.size || 0) - Number(a.size || 0));
  if (!tables.length) throw new Error(`No holdings table found in ${folder}`);
  const xml = await sec(`${folder}/${tables[0].name}`);

  const blocks = xml.match(/<(?:\w+:)?infoTable>[\s\S]*?<\/(?:\w+:)?infoTable>/g) ?? [];
  const byIssuer = new Map();
  let total = 0;
  let options = 0;
  for (const block of blocks) {
    const value = Number(tag(block, 'value'));
    const issuer = unescapeXml(tag(block, 'nameOfIssuer') ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (!issuer || !Number.isFinite(value)) continue;
    total += value;
    if (tag(block, 'putCall')) {
      options += value; // options count towards the total but are not listed as positions
      continue;
    }
    byIssuer.set(issuer, (byIssuer.get(issuer) ?? 0) + value);
  }
  if (!byIssuer.size || total <= 0) throw new Error(`Could not read any positions from ${folder}/${tables[0].name}`);
  // Since 2023 the SEC wants whole dollars, but a few filers still write thousands.
  // Only managers with $100m or more must file a 13F, so a smaller total means the
  // unit is not dollars. Weights are a ratio inside one filing and are right either
  // way; the dollar values of such a filing are left empty rather than guessed.
  const dollars = total >= 1e8 && total <= 1e12;
  const positions = [...byIssuer].map(([name, value]) => ({ name: titleCase(name), value })).sort((a, b) => b.value - a.value);
  return { positions, total, options, dollars, url: `${folder}/${accession}-index.htm` };
}

async function holdingsFor(fund) {
  const cik10 = String(fund.cik).padStart(10, '0');
  const sub = JSON.parse(await sec(`https://data.sec.gov/submissions/CIK${cik10}.json`));
  if (!fund.expect.test(sub.name ?? '')) throw new Error(`CIK ${fund.cik} is "${sub.name}", not what was expected`);

  const recent = sub.filings.recent;
  const picks = [];
  for (let i = 0; i < recent.form.length && picks.length < 2; i++) {
    if (recent.form[i] !== '13F-HR') continue; // original quarterly reports only, no amendments
    if (picks.some((p) => p.reportDate === recent.reportDate[i])) continue;
    picks.push({ accession: recent.accessionNumber[i], reportDate: recent.reportDate[i], filed: recent.filingDate[i] });
  }
  if (picks.length < 2) throw new Error(`fewer than two 13F-HR filings for ${sub.name}`);
  if (!FRESH_QUARTERS.includes(picks[0].reportDate)) {
    throw new Error(`latest 13F-HR of ${sub.name} is for the quarter ending ${picks[0].reportDate}, too old`);
  }

  const rows = [];
  const summary = { fund: fund.id, 'SEC filer': sub.name };
  for (const [n, pick] of picks.entries()) {
    const period = n === 0 ? 'current' : 'past';
    const filing = await readFiling(fund.cik, pick.accession);
    filing.positions.slice(0, TOP).forEach((p, i) => {
      rows.push({
        person_id: fund.id,
        period,
        as_of: pick.reportDate,
        rank: i + 1,
        name: p.name,
        weight_pct: Math.round((p.value / filing.total) * 10000) / 100,
        value_usd: filing.dollars ? Math.round(p.value) : null,
        source: `SEC Form 13F, as of ${human(pick.reportDate)}, filed with the SEC up to 45 days later`,
        source_url: filing.url,
      });
    });
    summary[`${period} as of`] = pick.reportDate;
    summary[`${period} $bn`] = filing.dollars ? Math.round(filing.total / 1e7) / 100 : 'unit unclear, left empty';
    summary[`${period} options %`] = Math.round((filing.options / filing.total) * 1000) / 10;
    if (n === 0) {
      summary.positions = filing.positions.length;
      summary['top 3 (current)'] = rows
        .filter((r) => r.period === 'current')
        .slice(0, 3)
        .map((r) => `${r.name} ${r.weight_pct}%`)
        .join(' | ');
    }
  }
  return { rows, summary };
}

// ---- the live database, read with the public key the site itself uses ----
function publicApi() {
  const config = readFileSync(join(ROOT, 'config.js'), 'utf8');
  const url = config.match(/url:\s*['"]([^'"]+)['"]/)?.[1] ?? 'https://clbbocwnjdkobipwdidu.supabase.co';
  const key = config.match(/key:\s*['"]([^'"]+)['"]/)?.[1];
  if (!key) throw new Error('No publishable key found in config.js');
  return { url, key };
}
async function readLive(query) {
  const { url, key } = publicApi();
  const res = await fetch(`${url}/rest/v1/${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Reading ${query.split('?')[0]} failed: HTTP ${res.status}`);
  return res.json();
}
async function liveCounts() {
  const ids = FUNDS.map((f) => `"${f.id}"`).join(',');
  const people = await readLive(`people?select=id,name,category,region,cheers,cagr_pct&id=in.(${ids})`);
  const holdings = await readLive(`holdings?select=person_id,period,as_of&person_id=in.(${ids})&limit=2000`);
  const allFunds = await readLive(`people?select=id&category=eq.fund`);
  console.table(
    FUNDS.map((f) => {
      const p = people.find((x) => x.id === f.id);
      const mine = holdings.filter((h) => h.person_id === f.id);
      return {
        id: f.id,
        'people row': p ? `${p.name} (${p.category}${p.region ? ', ' + p.region : ''})` : 'none',
        current: mine.filter((h) => h.period === 'current').length,
        past: mine.filter((h) => h.period === 'past').length,
        'as of': [...new Set(mine.map((h) => h.as_of))].sort().reverse().join(', '),
      };
    }),
  );
  console.log(`Live now: ${allFunds.length} people rows with category 'fund', ${holdings.length} holdings rows for the ids above.`);
  return { people, holdings };
}

const sql = (v) => (v == null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const COLUMNS = ['person_id', 'period', 'as_of', 'rank', 'name', 'weight_pct', 'value_usd', 'source', 'source_url'];

async function main() {
  if (CHECK) {
    await liveCounts();
    return;
  }

  const rows = [];
  const kept = [];
  const summaries = [];
  const leftOut = [];
  for (const fund of FUNDS) {
    try {
      const got = await holdingsFor(fund); // all of a fund's rows, or none
      rows.push(...got.rows);
      summaries.push(got.summary);
      kept.push(fund);
    } catch (err) {
      if (err.blocked) throw err; // the SEC said no: stop everything
      leftOut.push(`${fund.id}: ${err.message}`);
    }
  }

  console.table(summaries);
  leftOut.forEach((n) => console.log('LEFT OUT:', n));
  if (!rows.length) throw new Error('No holdings read. Nothing written.');
  if (rows.some((r) => !(r.weight_pct > 0 && r.weight_pct <= 100) || !r.name || !r.as_of)) {
    throw new Error('A holdings figure looks wrong. Nothing written.');
  }
  for (const fund of kept) {
    for (const period of ['current', 'past']) {
      const sum = rows.filter((r) => r.person_id === fund.id && r.period === period).reduce((a, r) => a + r.weight_pct, 0);
      if (sum > 100.5) throw new Error(`${fund.id} ${period}: top weights add up to ${sum.toFixed(1)}%. Nothing written.`);
    }
  }

  const people = peopleRows(kept);

  const groups = [];
  for (const fund of kept) {
    for (const period of ['current', 'past']) {
      const n = rows.filter((r) => r.person_id === fund.id && r.period === period).length;
      groups.push(`(${sql(fund.id)}, ${sql(period)}, ${n})`);
    }
  }
  const out =
    `-- Receipts funds data. Written by scripts/funds.mjs, do not edit by hand.\n` +
    `-- Source: SEC Form 13F filings (US-listed long positions at each quarter end,\n` +
    `-- filed up to 45 days later). Run after holdings.sql. Safe to run again.\n` +
    `-- Fund rows carry no performance figures on purpose, and cheers are never touched.\n` +
    `-- value_usd is null where a filing is not written in whole dollars (weights are unaffected).\n\n` +
    `insert into public.people as p\n  (id, kind, name, role, since_label, category, region, updated_at)\nvalues\n` +
    people.map((p) => `  (${[p.id, p.kind, p.name, p.role, p.since_label, p.category, p.region].map(sql).join(', ')}, now())`).join(',\n') +
    `\non conflict (id) do update set\n  name = excluded.name, role = excluded.role, since_label = excluded.since_label,\n` +
    `  region = excluded.region, updated_at = now()\nwhere p.category = 'fund';\n\n` +
    `insert into public.holdings as h\n  (${COLUMNS.join(', ')})\nvalues\n` +
    rows.map((r) => '  (' + COLUMNS.map((c) => (c === 'as_of' ? `date ${sql(r[c])}` : sql(r[c]))).join(', ') + ')').join(',\n') +
    `\non conflict (person_id, period, rank) do update set\n  as_of = excluded.as_of, name = excluded.name, weight_pct = excluded.weight_pct,\n` +
    `  value_usd = excluded.value_usd, source = excluded.source, source_url = excluded.source_url;\n\n` +
    `delete from public.holdings h\n using (values\n  ${groups.join(',\n  ')}\n ) as keep (person_id, period, n)\n` +
    ` where h.person_id = keep.person_id and h.period = keep.period and h.rank > keep.n;\n`;
  writeFileSync(OUT, out);
  console.log(`\nRead ${kept.length} of ${FUNDS.length}: ${people.length} fund rows and ${rows.length} holdings rows. Wrote supabase/funds_seed.sql.`);

  if (!PUSH) {
    console.log('Nothing was sent to the live database. Use --push for that.');
    return;
  }
  await pushLive(people, kept);
}

// No SEC requests: work from the rows already written to supabase/funds_seed.sql.
async function mainSaved() {
  const text = readFileSync(OUT, 'utf8');
  const lines = [...text.matchAll(/^  \('([a-z0-9-]+)', '(current|past)', date '(\d{4}-\d{2}-\d{2})', (\d+), '((?:[^']|'')*)', ([\d.]+), (\d+|null), /gm)];
  const ids = [...new Set(lines.map((m) => m[1]))];
  const strangers = ids.filter((id) => !FUNDS.some((f) => f.id === id));
  if (!ids.length || strangers.length) throw new Error(`supabase/funds_seed.sql does not look right (${strangers.join(', ') || 'no rows'}). Nothing pushed.`);
  const kept = FUNDS.filter((f) => ids.includes(f.id));
  const people = peopleRows(kept);
  console.table(
    kept.map((f) => {
      const mine = lines.filter((m) => m[1] === f.id);
      const top = mine.filter((m) => m[2] === 'current').slice(0, 3);
      return {
        fund: f.id,
        'people row': f.holdingsOnly ? 'existing, not touched' : `${f.name} (fund${f.region ? ', ' + f.region : ''})`,
        current: mine.filter((m) => m[2] === 'current').length,
        past: mine.filter((m) => m[2] === 'past').length,
        'as of': [...new Set(mine.map((m) => m[3]))].join(', '),
        'dollar values': mine.every((m) => m[7] === 'null') ? 'empty' : 'yes',
        'top 3 (current)': top.map((m) => `${m[5].replace(/''/g, "'")} ${m[6]}%`).join(' | '),
      };
    }),
  );
  console.log(`Saved file: ${people.length} fund rows and ${lines.length} holdings rows. No SEC request was made.`);
  if (!PUSH) {
    console.log('Nothing was sent to the live database. Use --push --saved for that.');
    return;
  }
  await pushLive(people, kept);
}

// People rows: funds only, never an existing person. Every number stays empty.
function peopleRows(kept) {
  return kept
    .filter((f) => !f.holdingsOnly)
    .map((f) => ({
      id: f.id, kind: 'person', name: f.name, role: f.role, symbol: null, photo_url: null, credit: null,
      since_label: f.since_label ?? PLAIN,
      start_date: null, start_price: null, last_price: null, currency: null,
      week_pct: null, cagr_pct: null, market_cagr_pct: null, price_date: null,
      category: 'fund', region: f.region ?? null, history: null,
    }));
}

async function pushLive(people, kept) {
  // Never overwrite a row that is not a fund (an id clash with a person would wipe their numbers).
  const ids = people.map((p) => `"${p.id}"`).join(',');
  const clash = (await readLive(`people?select=id,category&id=in.(${ids})`)).filter((p) => p.category !== 'fund');
  if (clash.length) throw new Error(`These ids already belong to non-fund rows: ${clash.map((c) => c.id).join(', ')}. Nothing pushed.`);
  const persons = (await readLive(`people?select=id&id=in.(${kept.filter((f) => f.holdingsOnly).map((f) => `"${f.id}"`).join(',') || '""'})`)).map((p) => p.id);
  const orphan = kept.filter((f) => f.holdingsOnly && !persons.includes(f.id));
  if (orphan.length) throw new Error(`No people row yet for: ${orphan.map((f) => f.id).join(', ')}. Nothing pushed.`);

  console.log('Loading the fund rows (cheers are not touched):');
  const written = await rpc('admin_apply', { rows: people, reset_cheers: false });
  console.log(`  ${written} people rows written.`);
  console.log('Loading the holdings:');
  await runFile(OUT);
  console.log('Funds are live. Reading back:');
  await liveCounts();
}

(SAVED ? mainSaved : main)().catch((err) => {
  console.error(err.message);
  process.exit(err.blocked ? 3 : 1);
});
