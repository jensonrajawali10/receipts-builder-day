// Receipts: famous last words.
// Reads public.calls from Supabase with the publishable key (read-only: row level security allows SELECT only).
// Every card is a real, sourced quote stored in that table (see scripts/calls.mjs); nothing is made up here.

const $ = (selector, root = document) => root.querySelector(selector);
const cfg = window.RECEIPTS;
const deck = $('[data-calls]');
const state = $('[data-state]');
const stateText = $('[data-state-text]');
const retry = $('[data-retry]');
const filters = $('[data-filters]');

const LABEL = { aged_badly: 'Aged badly', aged_well: 'Aged well' };
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const safeUrl = (value) => (typeof value === 'string' && /^https:\/\/[^\s"'<>]+$/.test(value) ? value : null);

let calls = [];
let verdict = 'all';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function link(href, label, extraClass) {
  const a = el('a', 'src' + (extraClass ? ' ' + extraClass : ''), label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>');
  return a;
}

function card(call) {
  const article = el('article', 'call');
  article.dataset.verdict = call.verdict;

  const top = el('div', 'call-top');
  const who = el('div', 'who');
  who.append(el('b', '', call.person));
  const when = new Date(call.said_on + 'T00:00:00Z');
  if (!Number.isNaN(when.getTime())) {
    const time = el('time', '', day.format(when));
    time.dateTime = call.said_on;
    who.append(time);
  }
  const stamp = el('span', 'vstamp', LABEL[call.verdict] ?? '');
  stamp.dataset.verdict = call.verdict;
  top.append(who, stamp);

  const receipt = el('div', 'rcpt');
  receipt.append(el('small', '', 'What happened next'), el('p', '', call.what_happened));

  const links = el('div', 'links');
  const video = safeUrl(call.video_url);
  const source = safeUrl(call.source_url);
  if (video) links.append(link(video, 'Watch the clip', 'clip'));
  if (source) links.append(link(source, 'Read the source'));
  if (call.source_name) links.append(el('span', 'src-name', call.source_name));

  article.append(top, el('blockquote', 'quote', call.quote), el('p', 'ctx', call.context), receipt, links);
  return article;
}

function paint() {
  const shown = calls.filter((call) => verdict === 'all' || call.verdict === verdict);
  deck.replaceChildren(...shown.map(card));
  for (const chip of filters.querySelectorAll('[data-verdict]')) {
    const key = chip.dataset.verdict;
    const count = key === 'all' ? calls.length : calls.filter((call) => call.verdict === key).length;
    chip.querySelector('b').textContent = String(count);
    chip.setAttribute('aria-pressed', String(key === verdict));
    chip.hidden = key !== 'all' && count === 0;
  }
}

async function load() {
  state.hidden = false;
  retry.hidden = true;
  stateText.textContent = 'Loading the receipts.';
  try {
    if (!(cfg && cfg.url && cfg.key)) throw new Error('No Supabase settings in config.js');
    const fields = 'id,person,said_on,quote,context,verdict,what_happened,source_name,source_url,video_url,sort';
    const res = await fetch(`${cfg.url}/rest/v1/calls?select=${fields}&order=sort.asc`, {
      headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    calls = rows.filter((row) => row && row.person && row.quote && LABEL[row.verdict]);
    if (!calls.length) throw new Error('No calls in the table');
    state.hidden = true;
    filters.hidden = false;
    paint();
  } catch (err) {
    console.warn('Receipts: could not load the calls.', err);
    filters.hidden = true;
    deck.replaceChildren();
    stateText.textContent = 'The calls could not be loaded just now.';
    retry.hidden = false;
  }
}

filters.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-verdict]');
  if (!chip) return;
  verdict = chip.dataset.verdict;
  paint();
});
retry.addEventListener('click', load);

load();
