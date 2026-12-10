// Receipts: fetch prices and write supabase/seed.sql
//
//   node scripts/seed.mjs                         write supabase/seed.sql only
//   node scripts/seed.mjs --push                  also send the rows to the live database
//   node scripts/seed.mjs --push --reset-cheers   ...and set every cheer count back to 0
//   node scripts/seed.mjs --photos                also look up photos still missing (Wikipedia,
//                                                 slow and polite; results kept in scripts/photos.json)
//
// Node 24, no dependencies. Prices come from Yahoo's public chart endpoint
// (daily adjusted closes). The script prints a table so the numbers can be
// eyeballed, and refuses to write the file if a figure looks impossible.

import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { rpc } from './admin.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'supabase', 'seed.sql');
const PUSH = process.argv.includes('--push');
const RESET_CHEERS = process.argv.includes('--reset-cheers');
const PHOTOS = process.argv.includes('--photos'); // look up missing photos on Wikipedia
const PHOTO_CACHE = join(ROOT, 'scripts', 'photos.json');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const GENERIC_UA = 'receipts-leaderboard/1.0 (hackathon demo)';

const BENCHMARK = { id: 'sp500', name: 'S&P 500', role: 'The market', symbol: 'SPY' };

// `symbols` are tried in order; the first with usable history wins.
// `start` is the day the window opens; the first close on or after it is used.
// `start: null` means "from the first day of price data".
// Roles and labels were checked against each person's Wikipedia intro on
// 2026-12-10. Where someone no longer holds the top job, the label says so.
const PEOPLE = [
  {
    id: 'buffett', name: 'Warren Buffett', role: 'Berkshire Hathaway',
    symbols: [{ symbol: 'BRK-A' }], start: '1993-01-29',
    since_label: 'since Jan 1993, where shared price data starts. He ran it from 1965 until the end of 2025. He died on 1 December 2026.',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d4/Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit_%28cropped%29.jpg/330px-Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit_%28cropped%29.jpg',
    credit: 'USA International Trade Administration, public domain',
  },
  {
    id: 'wood', name: 'Cathie Wood', role: 'ARK Innovation ETF',
    symbols: [{ symbol: 'ARKK' }], start: '2014-10-31',
    since_label: 'since the fund launched, Oct 2014',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Cathie_Wood_ARK_Invest_Photo.jpg/330px-Cathie_Wood_ARK_Invest_Photo.jpg',
    credit: 'Caroline Wood, CC BY-SA 4.0',
  },
  {
    id: 'dimon', name: 'Jamie Dimon', role: 'JPMorgan Chase',
    symbols: [{ symbol: 'JPM' }], start: '2005-12-31',
    since_label: 'since he became CEO, Dec 2005',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/00/Chancellor_Rachel_Reeves_meets_Jamie_Dimon_%2854838700663%29_%28cropped%29_%28cropped%29.jpg/330px-Chancellor_Rachel_Reeves_meets_Jamie_Dimon_%2854838700663%29_%28cropped%29_%28cropped%29.jpg',
    credit: 'Lauren Hurley / No 10 Downing Street, OGL 3',
  },
  {
    id: 'ackman', name: 'Bill Ackman', role: 'Pershing Square Holdings',
    symbols: [
      // US dollar shares first, so the comparison with the S&P 500 is like for like.
      { symbol: 'PSHZF', start: null, since_label: 'since US dollar price data starts, June 2015' },
      { symbol: 'PSH.L', start: '2017-03-10', since_label: 'since London price data starts, 2017 (London shares, priced in pence)' },
    ],
    photo_url: 'https://upload.wikimedia.org/wikipedia/commons/0/07/Valeant_Pharmaceuticals%27_Business_Model_%28headshot%29.jpg',
    credit: 'Senate Democrats, CC BY 2.0',
  },
  {
    id: 'huang', name: 'Jensen Huang', role: 'Nvidia',
    symbols: [{ symbol: 'NVDA' }], start: '1999-01-22',
    since_label: 'since the IPO, Jan 1999',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Jensen_Huang_Stanford_2026-04-30_010_%28cropped%29.jpg/330px-Jensen_Huang_Stanford_2026-04-30_010_%28cropped%29.jpg',
    credit: 'Anderseidesvik, CC BY-SA 4.0',
  },
  {
    id: 'musk', name: 'Elon Musk', role: 'Tesla',
    symbols: [{ symbol: 'TSLA' }], start: '2010-06-29',
    since_label: 'since the IPO, June 2010',
    // Found on 2026-12-10 by lookupPhoto() below (Wikipedia lead image, credit from Commons).
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/69/Elon_Musk_-_54820081119_%283x4_cropped%2C_Rule_of_thirds%29.jpg/330px-Elon_Musk_-_54820081119_%283x4_cropped%2C_Rule_of_thirds%29.jpg',
    credit: 'Gage Skidmore, CC BY-SA 4.0',
    photo_lookup: 'Elon_Musk', // only used if photo_url is ever emptied
  },
  {
    id: 'zuckerberg', name: 'Mark Zuckerberg', role: 'Meta',
    symbols: [{ symbol: 'META' }], start: '2012-05-18',
    since_label: 'since the IPO, May 2012',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/P20260929DT-1655_%2855561811540%29_%28cropped_2%29.jpg/330px-P20260929DT-1655_%2855561811540%29_%28cropped_2%29.jpg',
    credit: 'The White House, public domain',
  },
  {
    id: 'cook', name: 'Tim Cook', role: 'Apple',
    symbols: [{ symbol: 'AAPL' }], start: '2011-08-24',
    since_label: 'since he became CEO, Aug 2011. He handed the job to John Ternus on 1 Sep 2026 and is now executive chairman.',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/10/Tim_Cook_in_New_York_City_-_2026_%28cropped%29.jpg/330px-Tim_Cook_in_New_York_City_-_2026_%28cropped%29.jpg',
    credit: 'Dati Bendo / European Union, CC BY 4.0',
  },
  {
    id: 'nadella', name: 'Satya Nadella', role: 'Microsoft',
    symbols: [{ symbol: 'MSFT' }], start: '2014-02-04',
    since_label: 'since he became CEO, Feb 2014',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/78/MS-Exec-Nadella-Satya-2017-08-31-22_%28cropped%29.jpg/330px-MS-Exec-Nadella-Satya-2017-08-31-22_%28cropped%29.jpg',
    credit: 'Brian Smale and Microsoft, CC BY-SA 4.0',
  },
  {
    id: 'su', name: 'Lisa Su', role: 'AMD',
    symbols: [{ symbol: 'AMD' }], start: '2014-10-08',
    since_label: 'since she became CEO, Oct 2014',
    photo_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/de/SXSW-2024-alih-OB7A0861-Lisa_Su_%28cropped_2%29.jpg/330px-SXSW-2024-alih-OB7A0861-Lisa_Su_%28cropped_2%29.jpg',
    credit: 'Fuzheado, CC BY 4.0',
  },
  // More investors (round 3).
  {
    id: 'icahn', name: 'Carl Icahn', role: 'Icahn Enterprises',
    symbols: [{ symbol: 'IEP' }], start: '1993-01-29', optional: true, expect: /Icahn/i,
    since_label: 'since Jan 1993, where shared price data starts. He is its founder and controlling shareholder.',
    photo_url: null, credit: null, photo_lookup: 'Carl_Icahn',
  },
  {
    id: 'schwarzman', name: 'Stephen Schwarzman', role: 'Blackstone',
    symbols: [{ symbol: 'BX' }], start: '2007-06-22', optional: true, expect: /Blackstone/i,
    since_label: 'since the IPO, Jun 2007',
    photo_url: null, credit: null, photo_lookup: 'Stephen_A._Schwarzman',
  },
  {
    id: 'saylor', name: 'Michael Saylor', role: 'Strategy',
    symbols: [{ symbol: 'MSTR' }], start: '1998-06-11', optional: true, expect: /Strategy/i,
    since_label: 'since the IPO, Jun 1998. He is co-founder and executive chairman, not CEO.',
    photo_url: null, credit: null, photo_lookup: 'Michael_J._Saylor',
  },
  // More investors (round 6), each tied to a listed fund or company they run
  // or front. For these the window opens at the first price Yahoo has (never
  // before the S&P 500 data starts) and the label is written from that date:
  // from_data 'listing' = its listing, 'fund' = the fund's first price,
  // 'usd' = where the US dollar price line starts.
  // Mohnish Pabrai (Pabrai Wagons Fund, WAGNX) is left out: Yahoo returned no prices for it.
  {
    id: "einhorn", name: "David Einhorn", role: "Greenlight Re, the reinsurer whose investments his fund manages",
    symbols: [{ symbol: "GLRE" }], start: null, from_data: "listing", optional: true, expect: /Greenlight Capital Re/i,
    since_label: '', note: null,
    photo_url: null, credit: null, photo_lookup: "David_Einhorn_(hedge_fund_manager)",
  },
  {
    id: "watsa", name: "Prem Watsa", role: "Fairfax Financial",
    symbols: [{ symbol: "FRFHF" }], start: null, from_data: "usd", optional: true, expect: /Fairfax Financial/i,
    since_label: '', note: "He is its founder, chairman and CEO.",
    photo_url: null, credit: null, photo_lookup: "Prem_Watsa",
  },
  {
    id: "gabelli", name: "Mario Gabelli", role: "Gabelli Equity Trust, a fund from his firm Gamco",
    symbols: [{ symbol: "GAB" }], start: null, from_data: "fund", optional: true, expect: /Gabelli Equity Trust/i,
    since_label: '', note: null,
    photo_url: null, credit: null, photo_lookup: "Mario_Gabelli",
  },
  {
    id: "baron", name: "Ron Baron", role: "Baron Partners Fund, from his firm Baron Capital",
    symbols: [{ symbol: "BPTRX" }], start: null, from_data: "fund", optional: true, expect: /Baron Partners/i,
    since_label: '', note: null,
    photo_url: null, credit: null, photo_lookup: "Ronald_S._Baron",
  },
  {
    id: "greenblatt", name: "Joel Greenblatt", role: "Gotham Absolute Return Fund, from his firm Gotham",
    symbols: [{ symbol: "GARIX" }], start: null, from_data: "fund", optional: true, expect: /Gotham Absolute Return/i,
    since_label: '', note: null,
    photo_url: null, credit: null, photo_lookup: "Joel_Greenblatt",
  },
  {
    id: "son", name: "Masayoshi Son", role: "SoftBank Group",
    symbols: [{ symbol: "SFTBY" }], start: null, from_data: "usd", optional: true, expect: /SoftBank Group/i,
    since_label: '', note: "He is its founder, chairman and CEO.",
    photo_url: null, credit: null, photo_lookup: "Masayoshi_Son",
  },
  {
    id: "tomlee", name: "Tom Lee", role: "Granny Shots US Large Cap ETF, from his firm Fundstrat",
    symbols: [{ symbol: "GRNY" }], start: null, from_data: "fund", optional: true, expect: /Fundstrat Granny Shots/i,
    since_label: '', note: "A short record, just over 2 years.",
    photo_url: null, credit: null, photo_lookup: "Thomas_Lee_(analyst)",
  },
  {
    id: "ives", name: "Dan Ives", role: "Dan Ives Wedbush AI Revolution ETF, the fund that carries his name",
    symbols: [{ symbol: "IVES" }], start: null, from_data: "fund", optional: true, expect: /Dan Ives Wedbush/i,
    since_label: '', note: null,
    photo_url: null, credit: null,
  },
  {
    id: "oleary", name: "Kevin O'Leary", role: "O'Shares U.S. Quality Dividend ETF, an index fund from the brand he chairs",
    symbols: [{ symbol: "OUSA" }], start: null, from_data: "fund", optional: true, expect: /O'Shares U\.S\. Quality Dividend/i,
    since_label: '', note: null,
    photo_url: null, credit: null, photo_lookup: "Kevin_O'Leary",
  },
  // Politicians. These are NOT any one politician's returns: each is a listed
  // fund that copies the share trades members of the US Congress disclose,
  // one fund per party. No face, no person's name.
  {
    id: 'democrats', name: 'Democrats in Congress', role: 'NANC, a fund that copies their disclosed trades',
    symbols: [{ symbol: 'NANC' }], start: '2023-02-07', optional: true, expect: /Congressional Democrats/i,
    since_label: 'since the fund launched, Feb 2023',
    photo_url: null, credit: null,
  },
  {
    id: 'republicans', name: 'Republicans in Congress', role: 'GOP, a fund that copies their disclosed trades',
    symbols: [{ symbol: 'GOP' }], start: '2023-02-07', optional: true, expect: /Congressional Republicans/i,
    since_label: 'since the fund launched, Feb 2023',
    photo_url: null, credit: null,
  },
  // Added in round 2. Photos for these are looked up once on Wikipedia and
  // then kept in scripts/photos.json, so later runs make no lookups.
  {
    id: "tan", name: "Anthony Tan", role: "Grab",
    symbols: [{ symbol: "GRAB" }], start: "2021-12-02",
    since_label: "since the Nasdaq listing, Dec 2021",
    photo_url: null, credit: null, photo_lookup: "Anthony_Tan",
  },
  {
    id: "li", name: "Forrest Li", role: "Sea",
    symbols: [{ symbol: "SE" }], start: "2017-10-20",
    since_label: "since the IPO, Oct 2017",
    photo_url: null, credit: null, photo_lookup: "Forrest_Li",
  },
  {
    id: "lipbutan", name: "Lip-Bu Tan", role: "Intel",
    symbols: [{ symbol: "INTC" }], start: "2025-03-18",
    since_label: "since he became CEO, Mar 2025",
    photo_url: null, credit: null, photo_lookup: "Lip-Bu_Tan",
  },
  {
    id: "jassy", name: "Andy Jassy", role: "Amazon",
    symbols: [{ symbol: "AMZN" }], start: "2021-07-05",
    since_label: "since he became CEO, Jul 2021",
    photo_url: null, credit: null, photo_lookup: "Andy_Jassy",
  },
  {
    id: "pichai", name: "Sundar Pichai", role: "Alphabet",
    symbols: [{ symbol: "GOOGL" }], start: "2015-10-02",
    since_label: "since he became Google's CEO, Oct 2015",
    photo_url: null, credit: null, photo_lookup: "Sundar_Pichai",
  },
  {
    id: "fink", name: "Larry Fink", role: "BlackRock",
    symbols: [{ symbol: "BLK" }], start: "1999-10-01",
    since_label: "since the IPO, Oct 1999",
    photo_url: null, credit: null, photo_lookup: "Larry_Fink",
  },
  {
    id: "chesky", name: "Brian Chesky", role: "Airbnb",
    symbols: [{ symbol: "ABNB" }], start: "2020-12-10",
    since_label: "since the IPO, Dec 2020",
    photo_url: null, credit: null, photo_lookup: "Brian_Chesky",
  },
  {
    id: "khosrowshahi", name: "Dara Khosrowshahi", role: "Uber",
    symbols: [{ symbol: "UBER" }], start: "2019-05-10",
    since_label: "since the IPO, May 2019",
    photo_url: null, credit: null, photo_lookup: "Dara_Khosrowshahi",
  },
  {
    id: "barra", name: "Mary Barra", role: "General Motors",
    symbols: [{ symbol: "GM" }], start: "2014-01-15",
    since_label: "since she became CEO, Jan 2014",
    photo_url: null, credit: null, photo_lookup: "Mary_Barra",
  },
  // Bob Iger (Disney) left out on purpose: he stopped being CEO in 2026, so a
  // window running to today would credit him with months under his successor.
];

// Groups for the board's tabs. Anyone not listed here is a 'ceo'.
const CATEGORY = {
  buffett: 'investor', wood: 'investor', ackman: 'investor',
  icahn: 'investor', schwarzman: 'investor', saylor: 'investor',
  einhorn: 'investor', watsa: 'investor', gabelli: 'investor', baron: 'investor', greenblatt: 'investor',
  son: 'investor', tomlee: 'investor', ives: 'investor', oleary: 'investor',
  democrats: 'politician', republicans: 'politician',
};
// 'sg' marks Singapore and South-East Asia names.
const REGION = { tan: 'sg', li: 'sg', lipbutan: 'sg' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const byDate = new Map(); // a repeated date keeps its latest value
  r.timestamp.forEach((t, i) => {
    const price = adj[i];
    if (price == null || !Number.isFinite(price) || price <= 0) return;
    byDate.set(new Date((t + offset) * 1000).toISOString().slice(0, 10), price);
  });
  const bars = [...byDate].map(([date, price]) => ({ date, price })).sort((a, b) => (a.date < b.date ? -1 : 1));
  return { symbol, currency: r.meta.currency, longName: r.meta.longName ?? r.meta.shortName ?? '', bars };
}

function usable(history) {
  if (!history || history.bars.length < 120) return false; // at least about six months of prices
  const last = history.bars.at(-1).date;
  return daysBetween(last, today()) <= 10; // still trading
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const today = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
const pct = (x) => Math.round(x * 10000) / 100;
const money = (x) => Number(x < 1 ? x.toPrecision(6) : x.toFixed(4));

// Annualised growth between two closes, as a fraction.
function cagr(startPrice, endPrice, startDate, endDate) {
  const years = daysBetween(startDate, endDate) / 365.25;
  return Math.pow(endPrice / startPrice, 1 / years) - 1;
}

const firstOnOrAfter = (bars, date) => bars.find((b) => b.date >= date);
const lastOnOrBefore = (bars, date) => bars.findLast((b) => b.date <= date);

// "How have they been doing": growth of 100 from the start date, month by
// month, next to the S&P 500 over the same months.
// Returns [["YYYY-MM", person, market], ...], at most 60 points, always with
// the first and the last month.
function growthSeries(bars, start, marketBars, marketStart) {
  const monthEnds = new Map(); // month -> its last bar
  for (const b of bars) if (b.date >= start.date) monthEnds.set(b.date.slice(0, 7), b);
  let points = [...monthEnds.values()];
  if (points.length > 1) points[0] = start; // the series opens at exactly 100
  if (points.length > 60) {
    const n = points.length;
    const keep = new Set(Array.from({ length: 60 }, (_, i) => Math.round((i * (n - 1)) / 59)));
    points = points.filter((_, i) => keep.has(i));
  }
  const one = (x) => Math.round(x * 10) / 10;
  return points.map((b) => [
    b.date.slice(0, 7),
    one((b.price / start.price) * 100),
    one((lastOnOrBefore(marketBars, b.date).price / marketStart.price) * 100),
  ]);
}

function figures(history, startDate, market) {
  const { bars } = history;
  const start = startDate ? firstOnOrAfter(bars, startDate) : bars[0];
  const last = bars.at(-1);
  const weekAgo = bars.at(-6); // five trading days before the latest close
  const mStart = firstOnOrAfter(market.bars, start.date);
  const mEnd = lastOnOrBefore(market.bars, last.date);
  return {
    start_date: start.date,
    start_price: money(start.price),
    last_price: money(last.price),
    price_date: last.date,
    currency: history.currency,
    week_pct: pct(last.price / weekAgo.price - 1),
    cagr_pct: pct(cagr(start.price, last.price, start.date, last.date)),
    market_cagr_pct: pct(cagr(mStart.price, mEnd.price, start.date, last.date)),
    history: growthSeries(bars, start, market.bars, mStart),
  };
}

// One Wikipedia lookup for the lead photo, one Commons lookup for author and
// licence. Polite: generic User-Agent, 5 seconds between calls, one attempt
// each, and no more lookups in that run once Wikipedia refuses one.
let photoBlocked = false;
async function lookupPhoto(title) {
  const polite = async (url) => {
    await sleep(5000); // slow on purpose: one attempt, no retry
    return getJson(url, GENERIC_UA);
  };
  try {
    const page = await polite(
      'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=pageimages%7Cdescription' +
        `&piprop=thumbnail%7Cname&pithumbsize=330&pilicense=free&redirects=1&titles=${encodeURIComponent(title)}`,
    );
    const p = page?.query?.pages?.[0];
    if (!p?.thumbnail?.source || !p?.pageimage) return { none: true };
    const info = await polite(
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo' +
        `&iiprop=extmetadata&titles=${encodeURIComponent('File:' + p.pageimage)}`,
    );
    const meta = info?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata;
    const strip = (html) => (html ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    let artist = strip(meta?.Artist?.value);
    if (artist.length > 70) artist = artist.slice(0, 70).trim() + '…';
    const licence = strip(meta?.LicenseShortName?.value);
    if (!artist || !licence) return { none: true }; // no credit, no photo
    return { photo_url: p.thumbnail.source.split('?')[0], credit: `${artist}, ${licence}`, file: p.pageimage, page: `${p.title}: ${p.description ?? ''}` };
  } catch (err) {
    console.warn(`Photo lookup for ${title} failed: ${err.message.slice(0, 60)}`);
    if (/HTTP (429|403)/.test(err.message)) photoBlocked = true; // rate limited: stop asking
    return null;
  }
}

const sql = (v) =>
  v == null ? 'null'
  : typeof v === 'number' ? String(v)
  : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
  : `'${String(v).replace(/'/g, "''")}'`;

const COLUMNS = [
  'id', 'kind', 'name', 'role', 'symbol', 'photo_url', 'credit', 'since_label',
  'start_date', 'start_price', 'last_price', 'currency',
  'week_pct', 'cagr_pct', 'market_cagr_pct', 'price_date',
  'category', 'region', 'history',
];

function check(row) {
  const problems = [];
  for (const k of ['start_price', 'last_price', 'week_pct', 'cagr_pct', 'market_cagr_pct']) {
    if (typeof row[k] !== 'number' || !Number.isFinite(row[k])) problems.push(`${k} is missing`);
  }
  if (!row.start_date || !row.price_date) problems.push('a date is missing');
  const h = row.history ?? [];
  if (h.length < 2 || h.length > 60 || h[0][1] !== 100 || h[0][2] !== 100) problems.push('history series looks wrong');
  if (h.some((p) => !Number.isFinite(p[1]) || !Number.isFinite(p[2]))) problems.push('history has a missing value');
  if (row.cagr_pct > 200 || row.cagr_pct < -60) problems.push(`CAGR ${row.cagr_pct}% looks impossible`);
  if (row.market_cagr_pct > 40 || row.market_cagr_pct < -20) problems.push(`market CAGR ${row.market_cagr_pct}% looks impossible`);
  if (Math.abs(row.week_pct) > 50) problems.push(`week move ${row.week_pct}% looks impossible`);
  if (daysBetween(row.price_date, today()) > 7) problems.push(`latest price is stale (${row.price_date})`);
  return problems;
}

// Send the rows to the live database through public.admin_apply()
// (see supabase/admin.sql). The publishable key comes from config.js, the
// admin secret from the git-ignored .env file. The secret is never printed.
async function push(rows) {
  const written = await rpc('admin_apply', {
    rows: rows.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, r[c] ?? null]))),
    reset_cheers: RESET_CHEERS,
  });
  console.log(`Pushed to the live database: ${written} rows written${RESET_CHEERS ? ', cheers reset to 0' : ''}.`);
}

async function main() {
  const market = await fetchHistory(BENCHMARK.symbol);
  if (!usable(market)) throw new Error('No usable S&P 500 (SPY) history');

  const rows = [];
  const notes = [];
  const firstBars = {};
  let photoCache = {};
  try {
    photoCache = JSON.parse(readFileSync(PHOTO_CACHE, 'utf8'));
  } catch {
    // no cache yet
  }

  for (const person of PEOPLE) {
    let chosen = null;
    for (const option of person.symbols) {
      await sleep(400);
      let history = null;
      try {
        history = await fetchHistory(option.symbol);
      } catch (err) {
        notes.push(`${person.name}: ${option.symbol} failed (${err.message})`);
      }
      const nameOk = !person.expect || person.expect.test(history?.longName ?? '');
      if (usable(history) && nameOk) {
        chosen = { option, history };
        break;
      }
      if (history && !nameOk) notes.push(`${person.name}: ${option.symbol} is "${history.longName}", not what was expected`);
      notes.push(`${person.name}: ${option.symbol} has no usable history, trying the next symbol`);
    }
    if (!chosen && person.optional) {
      notes.push(`${person.name}: LEFT OUT, no symbol checked out`);
      continue;
    }
    if (!chosen) throw new Error(`No usable price history for ${person.name}`);

    let { photo_url, credit } = person;
    if (!photo_url && person.photo_lookup) {
      if (!photoCache[person.id] && PHOTOS && !photoBlocked) {
        const found = await lookupPhoto(person.photo_lookup);
        if (found) {
          photoCache[person.id] = found;
          writeFileSync(PHOTO_CACHE, JSON.stringify(photoCache, null, 2) + '\n');
        }
      }
      if (photoCache[person.id]?.photo_url) ({ photo_url, credit } = photoCache[person.id]);
      else notes.push(`${person.name}: no photo (${photoCache[person.id]?.none ? 'Wikipedia has no free one' : 'not looked up, or rate limited'})`);
    }

    let start = 'start' in chosen.option ? chosen.option.start : person.start;
    const dataFrom = chosen.history.bars[0].date;
    const marketFrom = market.bars[0].date;
    if (person.from_data) start = dataFrom < marketFrom ? marketFrom : dataFrom;
    const numbers = figures(chosen.history, start, market);
    let since_label = chosen.option.since_label ?? person.since_label;
    if (person.from_data) {
      const when = monthYear(numbers.start_date);
      since_label =
        dataFrom < marketFrom ? `since ${when}, where shared price data starts`
        : person.from_data === 'listing' ? `since its listing, ${when}`
        : person.from_data === 'usd' ? `since US dollar price data starts, ${when}`
        : `since the fund's first price, ${when}`;
    }
    if (daysBetween(numbers.start_date, numbers.price_date) < 730) since_label += ' (under 2 years)';
    if (person.note) since_label += `. ${person.note}`;
    const firstBar = chosen.history.bars[0].date;
    if (start && daysBetween(start, numbers.start_date) > 5) {
      notes.push(`${person.name}: price data for ${chosen.option.symbol} starts ${firstBar}, later than the stated ${start}. Fix the label.`);
    }
    firstBars[person.id] = firstBar;
    rows.push({
      id: person.id,
      kind: 'person',
      name: person.name,
      role: person.role,
      symbol: chosen.option.symbol,
      category: CATEGORY[person.id] ?? 'ceo',
      region: REGION[person.id] ?? null,
      photo_url,
      credit,
      since_label,
      ...numbers,
    });
  }

  const own = figures(market, null, market);
  rows.push({
    id: BENCHMARK.id,
    kind: 'benchmark',
    name: BENCHMARK.name,
    role: BENCHMARK.role,
    symbol: BENCHMARK.symbol,
    category: null,
    region: null,
    photo_url: null,
    credit: null,
    since_label: 'since the S&P 500 fund (SPY) started trading, Jan 1993',
    ...own,
    market_cagr_pct: own.cagr_pct,
  });

  console.table(
    rows.map((r) => ({
      id: r.id, group: r.category, sg: r.region ?? '', symbol: r.symbol, start: r.start_date, start_price: r.start_price,
      last: r.last_price, as_of: r.price_date, 'week %': r.week_pct, 'CAGR %': r.cagr_pct,
      'S&P %': r.market_cagr_pct, hist: `${r.history.length} pts, ends ${r.history.at(-1)[1]} v ${r.history.at(-1)[2]}`, photo: r.photo_url ? 'yes' : 'NO',
    })),
  );
  notes.forEach((n) => console.log('note:', n));

  const problems = rows.flatMap((r) => check(r).map((p) => `${r.id}: ${p}`));
  if (problems.length) {
    console.error('\nNot writing seed.sql. Fix these first:\n  ' + problems.join('\n  '));
    process.exit(1);
  }

  const asOf = rows.map((r) => r.price_date).sort().at(-1);
  const values = rows.map((r) => '  (' + COLUMNS.map((c) => sql(r[c])).join(', ') + ')').join(',\n');
  const updates = COLUMNS.filter((c) => c !== 'id').map((c) => `  ${c} = excluded.${c}`).join(',\n');
  const out =
    `-- Receipts seed data. Written by scripts/seed.mjs, do not edit by hand.\n` +
    `-- Prices: Yahoo Finance daily adjusted closes, as of ${asOf}.\n` +
    `-- Safe to run again: it refreshes the numbers and never touches cheers.\n\n` +
    `insert into public.people\n  (${COLUMNS.join(', ')})\nvalues\n${values}\n` +
    `on conflict (id) do update set\n${updates},\n  updated_at = now();\n`;
  writeFileSync(OUT, out);
  console.log(`\nWrote ${rows.length} rows to supabase/seed.sql (prices as of ${asOf}).`);

  if (PUSH) await push(rows);
  else if (RESET_CHEERS) console.log('--reset-cheers does nothing without --push.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
