// Receipts: "Famous last words". Builds supabase/calls.sql: the table, its read-only policy and the rows.
//
//   node scripts/calls.mjs                              work out the price receipts and write supabase/calls.sql
//   node scripts/admin.mjs run supabase/calls.sql       put it on the live database
//
// Every quote below was checked on 10 Dec 2026 against the page named in `checked` (wording and date).
// Nothing here is from memory alone. Price figures are worked out fresh from Yahoo's public chart endpoint
// (adjusted for splits and dividends), the same source the board uses. Node 24, no dependencies.
//
// Left out on purpose, because the check could not be finished in time:
//   Irving Fisher, "permanently high plateau" (1929): wording confirmed, exact date not confirmed.
// Buffett's ten-year bet: the yearly return figures differ between sources (7.1% in the Long Now announcement,
// 8.5% in later reports), so the card quotes only the ruling and the winnings, which do not.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- prices (same fetch as scripts/seed.mjs) ----------
async function getJson(url, userAgent) {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// Daily adjusted closes for one symbol, oldest first: [{ date: 'YYYY-MM-DD', price }]
async function fetchHistory(symbol) {
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=0&period2=${Math.floor(Date.now() / 1000)}&interval=1d&events=div%2Csplits`;
  let json;
  try {
    json = await getJson(url, BROWSER_UA);
  } catch (err) {
    await sleep(3000); // one retry
    json = await getJson(url, BROWSER_UA);
  }
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) throw new Error(`No price data for ${symbol}`);
  const adj = r.indicators?.adjclose?.[0]?.adjclose ?? r.indicators.quote[0].close;
  const offset = r.meta.gmtoffset ?? 0;
  const byDate = new Map();
  r.timestamp.forEach((t, i) => {
    const price = adj[i];
    if (price == null || !Number.isFinite(price) || price <= 0) return;
    byDate.set(new Date((t + offset) * 1000).toISOString().slice(0, 10), price);
  });
  return [...byDate].map(([date, price]) => ({ date, price })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// From the first close on or after `from` to the last finished day.
async function since(symbol, from) {
  const today = new Date().toISOString().slice(0, 10);
  const bars = (await fetchHistory(symbol)).filter((bar) => bar.date < today); // today's bar may still be moving
  const first = bars.find((bar) => bar.date >= from);
  const last = bars.at(-1);
  if (!first || !last) throw new Error(`No prices for ${symbol} from ${from}`);
  return { first, last, times: last.price / first.price };
}

const day = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
const times = (m) => (m >= 10 ? String(Math.round(m)) : m.toFixed(1));
const dollars = (n) => '$' + Math.round(n).toLocaleString('en-US');

// ---------- the calls ----------
async function build() {
  const spy = await since('SPY', '2008-10-17');
  await sleep(1200);
  const aapl = await since('AAPL', '2007-04-30');
  await sleep(1200);
  const btc = await since('BTC-USD', '2017-09-12');

  return [
    {
      id: 'cramer-bear-stearns-2008',
      person: 'Jim Cramer',
      said_on: '2008-03-11',
      quote: 'Bear Stearns is fine! Do not take your money out.',
      context: 'On his CNBC show Mad Money, to a viewer asking whether to pull their money out of Bear Stearns.',
      verdict: 'aged_badly',
      what_happened:
        'Bear Stearns shares were at $62.97 at the time; within the week the bank was sold to JPMorgan in a rescue that ended up paying $10 a share. Cramer has said he meant money kept in an account at Bear, not the shares.',
      source_name: 'CBS News MoneyWatch',
      source_url: 'https://www.cbsnews.com/news/8-dumbest-things-we-heard-this-decade-bear-stearns-is-fine/',
      video_url: null,
      checked: 'CBS News page (quote, date, $62.97, $10); Wikipedia "Bear Stearns" ($2 offer raised to $10) and "Jon Stewart-Jim Cramer conflict" (his explanation)',
    },
    {
      id: 'buffett-buy-american-2008',
      person: 'Warren Buffett',
      said_on: '2008-10-17',
      quote: 'Be fearful when others are greedy, and be greedy when others are fearful.',
      context: 'From "Buy American. I Am.", his New York Times article during the 2008 financial crisis, in which he said he was moving his own money into US shares.',
      verdict: 'aged_well',
      what_happened: `The S&P 500 fund SPY, with dividends counted, is worth about ${times(spy.times)} times what it was at that day's close (Yahoo Finance, ${day(spy.first.date)} to ${day(spy.last.date)}).`,
      source_name: 'NBC News (Associated Press report on the article)',
      source_url: 'https://www.nbcnews.com/id/wbna27235731',
      video_url: null,
      checked: 'NBC News / AP page (quote, title, "Friday\'s New York Times" = 17 Oct 2008, personal account into US stocks)',
    },
    {
      id: 'musk-funding-secured-2018',
      person: 'Elon Musk',
      said_on: '2018-08-07',
      quote: 'Am considering taking Tesla private at $420. Funding secured.',
      context: 'Posted on Twitter while he was chief executive and chairman of Tesla.',
      verdict: 'aged_badly',
      what_happened:
        'The SEC charged him with securities fraud, saying he had not discussed deal terms, including price, with any funding partner. He settled without admitting or denying it: a $20 million penalty each for him and Tesla, and he stepped down as chairman.',
      source_name: 'US Securities and Exchange Commission',
      source_url: 'https://www.sec.gov/newsroom/press-releases/2018-226',
      video_url: null,
      checked: 'X (Twitter) oEmbed for status 1026872652290379776 (exact wording, 7 Aug 2018); SEC press release 2018-226 (charge, settlement terms)',
    },
    {
      id: 'buffett-index-bet-2008',
      person: 'Warren Buffett',
      said_on: '2008-01-01',
      quote: 'Over a ten-year period commencing on January 1, 2008 … the S&P 500 will outperform a portfolio of funds of hedge funds, when performance is measured on a basis net of fees, costs and expenses.',
      context: 'His ten-year public wager against the hedge fund firm Protégé Partners, recorded at Long Bets.',
      verdict: 'aged_well',
      what_happened:
        'The Long Now Foundation, which runs Long Bets, ruled in February 2018 that he had won "by a significant margin". The winnings, $2.2 million, went to the charity he chose, Girls Inc. of Omaha.',
      source_name: 'The Long Now Foundation (Long Bets, bet 362)',
      source_url: 'https://longnow.org/ideas/warren-buffett-wins-million-dollar-long-bet/',
      video_url: null,
      checked: 'longbets.org/362 (exact wording of the prediction); Long Now announcement of 9 Feb 2018 (ruling, $2.2 million, Girls Inc. of Omaha)',
    },
    {
      id: 'ballmer-iphone-2007',
      person: 'Steve Ballmer',
      said_on: '2007-04-30',
      quote: "There's no chance that the iPhone is going to get any significant market share. No chance.",
      context: 'Then chief executive of Microsoft, in an interview with USA Today, reported on 30 April 2007.',
      verdict: 'aged_badly',
      what_happened: `A share of Apple bought that day is worth about ${times(aapl.times)} times as much now, with splits and dividends counted (Yahoo Finance, ${day(aapl.first.date)} to ${day(aapl.last.date)}).`,
      source_name: 'Engadget',
      source_url: 'https://www.engadget.com/2007-04-30-ballmer-on-iphone.html',
      video_url: null,
      checked: 'Engadget 30 Apr 2007 and MacRumors 30 Apr 2007 (same wording); Wikipedia "Steve Ballmer"',
    },
    {
      id: 'dimon-bitcoin-2017',
      person: 'Jamie Dimon',
      said_on: '2017-09-12',
      quote: "It's worse than tulip bulbs. It won't end well. Someone is going to get killed.",
      context: "JPMorgan's chief executive on bitcoin, which he also called a 'fraud' that day, as reported by CNBC.",
      verdict: 'aged_badly',
      what_happened: `Bitcoin closed at about ${dollars(btc.first.price)} that day and at about ${dollars(btc.last.price)} on ${day(btc.last.date)}, roughly ${times(btc.times)} times higher (Yahoo Finance, BTC-USD).`,
      source_name: 'CNBC',
      source_url: 'https://www.cnbc.com/2017/09/12/jpmorgan-ceo-jamie-dimon-raises-flag-on-trading-revenue-sees-20-percent-fall-for-the-third-quarter.html',
      video_url: null,
      checked: 'CNBC page of 12 Sep 2017 (headline and key-point quote)',
    },
  ];
}

// ---------- SQL ----------
const q = (value) => (value == null ? 'null' : `'${String(value).replace(/'/g, "''")}'`);

function toSql(calls) {
  const rows = calls
    .map((c, i) => `  (${[c.id, c.person, c.said_on, c.quote, c.context, c.verdict, c.what_happened, c.source_name, c.source_url, c.video_url].map(q).join(', ')}, ${i + 1})`)
    .join(',\n');
  return `-- Receipts: famous market calls, in the speaker's own words, with what happened next.
-- WRITTEN BY scripts/calls.mjs: change the calls there, not here. Safe to run more than once.

create table if not exists public.calls (
  id            text primary key,
  person        text not null,
  said_on       date not null,
  quote         text not null,      -- their exact words, a short excerpt
  context       text,               -- one plain line: where they said it
  verdict       text not null check (verdict in ('aged_badly', 'aged_well')),
  what_happened text not null,      -- the receipt: one or two sentences with a real number
  source_name   text not null,
  source_url    text not null,
  video_url     text,               -- only ever the original broadcaster's or publisher's own page
  sort          integer not null default 0
);

-- Anyone may read, nobody may write through the API.
alter table public.calls enable row level security;

drop policy if exists "Anyone can read calls" on public.calls;
create policy "Anyone can read calls"
  on public.calls
  for select
  to anon, authenticated
  using (true);

revoke all on public.calls from anon, authenticated;
grant select on public.calls to anon, authenticated;

insert into public.calls (id, person, said_on, quote, context, verdict, what_happened, source_name, source_url, video_url, sort) values
${rows}
on conflict (id) do update set
  person = excluded.person, said_on = excluded.said_on, quote = excluded.quote, context = excluded.context,
  verdict = excluded.verdict, what_happened = excluded.what_happened, source_name = excluded.source_name,
  source_url = excluded.source_url, video_url = excluded.video_url, sort = excluded.sort;

delete from public.calls where id not in (${calls.map((c) => q(c.id)).join(', ')});

notify pgrst, 'reload schema';
`;
}

const calls = await build();
writeFileSync(join(ROOT, 'supabase', 'calls.sql'), toSql(calls));
for (const c of calls) console.log(`${c.verdict.padEnd(10)} ${c.person}: ${c.what_happened}`);
console.log(`\nWrote supabase/calls.sql with ${calls.length} calls. Now run: node scripts/admin.mjs run supabase/calls.sql`);
