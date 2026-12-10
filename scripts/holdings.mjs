// Receipts: each investor's top holdings, from their SEC Form 13F filings.
//
//   node scripts/holdings.mjs           fetch, print, write supabase/holdings_seed.sql
//   node scripts/holdings.mjs --push    also create the table if needed and load it live
//
// Node 24, no dependencies. 'current' is the latest 13F-HR filing, 'past' the
// one before it; top 10 positions by value, weights as a share of the
// filing's total. A 13F lists US-listed long positions at a quarter end and
// is filed up to 45 days later, so it is a snapshot, not a live portfolio.
//
// SEC fair-access rules: a User-Agent that says who is asking, and at most
// 2 requests a second. If the SEC refuses (HTTP 403 or 429) the script stops;
// it does not retry or disguise itself.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { adminRun, runFile } from './admin.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'supabase', 'holdings_seed.sql');
const PUSH = process.argv.includes('--push');
const SEC_UA = 'ReceiptsBuilderDay/1.0 (hackathon demo)';
const TOP = 10;

// `expect` must match the filer name the SEC returns for that CIK.
const FILERS = [
  { person_id: 'buffett', cik: 1067983, expect: /Berkshire Hathaway/i },
  // Pershing Square Capital Management (CIK 1336528) stopped listing holdings itself in mid 2026:
  // its Form 13F-NT notices say they are now reported by Pershing Square Inc. (CIK 2026053).
  { person_id: 'ackman', cik: 2026053, expect: /Pershing Square/i },
  { person_id: 'wood', cik: 1697748, expect: /ARK Invest/i },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastCall = 0;
async function sec(url) {
  const wait = lastCall + 600 - Date.now(); // at most 2 requests a second
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const res = await fetch(url, {
    headers: { 'User-Agent': SEC_UA, 'Accept-Encoding': 'gzip, deflate' },
    signal: AbortSignal.timeout(30000),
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
  for (const block of blocks) {
    const value = Number(tag(block, 'value'));
    const issuer = unescapeXml(tag(block, 'nameOfIssuer') ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (!issuer || !Number.isFinite(value)) continue;
    total += value;
    if (tag(block, 'putCall')) continue; // options count towards the total but are not listed as positions
    byIssuer.set(issuer, (byIssuer.get(issuer) ?? 0) + value);
  }
  if (!byIssuer.size || total <= 0) throw new Error(`Could not read any positions from ${folder}/${tables[0].name}`);
  const positions = [...byIssuer].map(([name, value]) => ({ name: titleCase(name), value })).sort((a, b) => b.value - a.value);
  return { positions, total, url: `${folder}/${accession}-index.htm` };
}

async function holdingsFor(filer) {
  const cik10 = String(filer.cik).padStart(10, '0');
  const sub = JSON.parse(await sec(`https://data.sec.gov/submissions/CIK${cik10}.json`));
  if (!filer.expect.test(sub.name ?? '')) throw new Error(`CIK ${filer.cik} is "${sub.name}", not what was expected`);

  const recent = sub.filings.recent;
  const picks = [];
  for (let i = 0; i < recent.form.length && picks.length < 2; i++) {
    if (recent.form[i] !== '13F-HR') continue; // original quarterly reports only, no amendments
    if (picks.some((p) => p.reportDate === recent.reportDate[i])) continue;
    picks.push({ accession: recent.accessionNumber[i], reportDate: recent.reportDate[i], filed: recent.filingDate[i] });
  }
  if (picks.length < 2) throw new Error(`Fewer than two 13F-HR filings for ${sub.name}`);

  const rows = [];
  for (const [n, pick] of picks.entries()) {
    const filing = await readFiling(filer.cik, pick.accession);
    filing.positions.slice(0, TOP).forEach((p, i) => {
      rows.push({
        person_id: filer.person_id,
        period: n === 0 ? 'current' : 'past',
        as_of: pick.reportDate,
        rank: i + 1,
        name: p.name,
        weight_pct: Math.round((p.value / filing.total) * 10000) / 100,
        value_usd: Math.round(p.value),
        source: `SEC Form 13F, as of ${human(pick.reportDate)}, filed with the SEC up to 45 days later`,
        source_url: filing.url,
      });
    });
    console.log(
      `${sub.name}: ${n === 0 ? 'current' : 'past'} = quarter ending ${pick.reportDate}, filed ${pick.filed}, ` +
        `${filing.positions.length} positions, total $${(filing.total / 1e9).toFixed(1)}bn`,
    );
  }
  return rows;
}

const sql = (v) => (v == null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const COLUMNS = ['person_id', 'period', 'as_of', 'rank', 'name', 'weight_pct', 'value_usd', 'source', 'source_url'];

async function main() {
  const rows = [];
  const leftOut = [];
  for (const filer of FILERS) {
    try {
      rows.push(...(await holdingsFor(filer))); // all of a filer's rows, or none
    } catch (err) {
      if (err.blocked) throw err; // the SEC said no: stop everything
      leftOut.push(`${filer.person_id}: ${err.message}`);
    }
  }

  console.table(
    rows.map((r) => ({
      who: r.person_id, period: r.period, as_of: r.as_of, rank: r.rank, name: r.name,
      'weight %': r.weight_pct, '$bn': Math.round(r.value_usd / 1e7) / 100,
    })),
  );
  leftOut.forEach((n) => console.log('LEFT OUT:', n));
  if (!rows.length) throw new Error('No holdings read. Nothing written.');
  if (rows.some((r) => !(r.weight_pct > 0 && r.weight_pct <= 100) || !r.name || !r.as_of)) {
    throw new Error('A holdings figure looks wrong. Nothing written.');
  }

  const ids = FILERS.map((f) => sql(f.person_id)).join(', ');
  const out =
    `-- Receipts holdings data. Written by scripts/holdings.mjs, do not edit by hand.\n` +
    `-- Source: SEC Form 13F filings (US-listed long positions at each quarter end,\n` +
    `-- filed up to 45 days later). Run after holdings.sql. Safe to run again.\n\n` +
    `delete from public.holdings where person_id in (${ids});\n\n` +
    `insert into public.holdings\n  (${COLUMNS.join(', ')})\nvalues\n` +
    rows.map((r) => '  (' + COLUMNS.map((c) => sql(r[c])).join(', ') + ')').join(',\n') +
    `;\n`;
  writeFileSync(OUT, out);
  console.log(`\nWrote ${rows.length} rows to supabase/holdings_seed.sql.`);

  if (PUSH) {
    console.log('Creating the table if needed:');
    await runFile(join(ROOT, 'supabase', 'holdings.sql'));
    console.log('Loading the rows:');
    await runFile(OUT);
    await adminRun("notify pgrst, 'reload schema'");
    console.log('Holdings are live.');
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(err.blocked ? 3 : 1);
});
