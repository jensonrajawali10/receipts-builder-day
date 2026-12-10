// Receipts front end.
// Reads public.people from Supabase. It runs from the labelled fixture below ONLY when config.js is missing
// or the address has ?fixture=1, and then shows a "Demo data" chip, so nothing made up can pass for real.

const $ = (selector, root = document) => root.querySelector(selector);
const cfg = window.RECEIPTS;
const query = new URLSearchParams(location.search);
const DEMO = query.get('fixture') === '1' || !(cfg && cfg.url && cfg.key);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = 'cubic-bezier(.38, 1.21, .22, 1)';

const list = $('[data-people]');
const people = new Map(); // id -> row from the table
const rows = new Map(); // id -> <li>
let sortBy = 'cagr';
let firstPaint = true;
let db = null;

// ---------- fixture (demo mode only): placeholder names, placeholder numbers ----------
function fixture() {
  const sample = (letter, cagr, week, cheers) => ({
    id: 'sample-' + letter.toLowerCase(), kind: 'person', name: 'Sample ' + letter, role: 'Placeholder, not a real person',
    symbol: 'DEMO' + letter, photo_url: null, credit: null, since_label: 'since a made-up start, Jan 2010',
    start_date: '2010-01-04', start_price: 10, last_price: +(10 * Math.pow(1 + cagr / 100, 16.9)).toFixed(2), currency: 'USD',
    week_pct: week, cagr_pct: cagr, market_cagr_pct: 10.5, cheers, price_date: '2026-12-09', updated_at: '2026-12-10T00:00:00Z',
  });
  return [
    sample('A', 31, 2.4, 3), sample('B', 22, -1.1, 1), sample('C', 14.5, 0.8, 0),
    sample('D', 9, 4, 5), sample('E', 4, -2.6, 0), sample('F', -3, 0.3, 2),
    { ...sample('X', 10.5, 0.6, 0), id: 'sample-index', kind: 'benchmark', name: 'Sample index', role: 'The market line', symbol: 'INDEX' },
  ];
}

// ---------- formatting ----------
const num = (value) => (value === null || value === undefined || value === '' || Number.isNaN(Number(value)) ? null : Number(value));
function pct(value, places = 1) {
  if (value === null) return 'n/a';
  const fixed = Math.abs(value).toFixed(places);
  return (value > 0 ? '+' : value < 0 ? '−' : '') + fixed + '%';
}
const dir = (value) => (value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down');
function initials(name) {
  const words = String(name || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}
function day(iso) {
  const date = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function clean(raw) {
  return { ...raw, id: String(raw.id), week_pct: num(raw.week_pct), cagr_pct: num(raw.cagr_pct), market_cagr_pct: num(raw.market_cagr_pct),
    start_price: num(raw.start_price), last_price: num(raw.last_price), cheers: num(raw.cheers) || 0 };
}

// A number that counts to its new value instead of jumping.
function countTo(node, to, format) {
  cancelAnimationFrame(node._frame);
  const from = typeof node._value === 'number' ? node._value : 0;
  node._value = to;
  // a tab in the background gets no animation frames, so write the final figure straight away there
  if (to === null || still() || from === to || document.hidden) { node.textContent = format(to); return; }
  node.textContent = format(from);
  const start = performance.now();
  const length = 800;
  const step = (now) => {
    const t = Math.min(1, (now - start) / length);
    const eased = 1 - Math.pow(1 - t, 3);
    node.textContent = format(from + (to - from) * eased);
    if (t < 1) node._frame = requestAnimationFrame(step);
  };
  node._frame = requestAnimationFrame(step);
}

// ---------- rows ----------
const SORTS = {
  cagr: (person) => person.cagr_pct,
  week: (person) => person.week_pct,
};
function ordered() {
  const key = SORTS[sortBy] || SORTS.cagr;
  return [...people.values()].sort((a, b) => {
    const left = key(a), right = key(b);
    if (left === null && right === null) return a.name.localeCompare(b.name);
    if (left === null) return 1;
    if (right === null) return -1;
    return right - left || a.name.localeCompare(b.name);
  });
}

function makeRow(person) {
  const li = document.createElement('li');
  li.className = 'row';
  li.dataset.id = person.id;
  const numbers = '<span class="wkbox"><small>1 week</small><span class="wk" data-b="week"></span></span>'
    + '<span class="cgbox"><small>a year, all-time</small><b class="cg" data-b="cagr"></b></span>';
  if (person.kind === 'benchmark') {
    li.classList.add('market');
    li.innerHTML = '<span class="nm"><b data-b="name"></b><span>The market line</span></span>' + numbers;
  } else {
    li.innerHTML = '<span class="rk" data-b="rank"></span><span class="ph"><span class="ini" data-b="initials"></span></span>'
      + '<span class="nm"><b data-b="name"></b><span data-b="role"></span></span>' + numbers;
  }
  return li;
}

function fillRow(li, person, rank) {
  const set = (name, text) => { const node = $('[data-b="' + name + '"]', li); if (node && node.textContent !== text) node.textContent = text; };
  set('name', person.name || '');
  const week = $('[data-b="week"]', li);
  week.dataset.dir = dir(person.week_pct);
  countTo(week, person.week_pct, (value) => pct(value));
  countTo($('[data-b="cagr"]', li), person.cagr_pct, (value) => pct(value));
  if (person.kind === 'benchmark') return;
  set('role', person.role || '');
  set('rank', String(rank));
  set('initials', initials(person.name));
  const frame = $('.ph', li);
  const shown = $('img', frame);
  if (person.photo_url && (!shown || shown.dataset.src !== person.photo_url)) {
    if (shown) shown.remove();
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.dataset.src = person.photo_url;
    img.onerror = () => img.remove(); // falls back to the initials underneath
    img.src = person.photo_url;
    frame.append(img);
  } else if (!person.photo_url && shown) shown.remove();
}

function render() {
  const order = ordered();
  const before = new Map([...list.children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
  for (const ghost of list.querySelectorAll('.ghost')) ghost.remove();

  // drop rows that left the table
  for (const [id, li] of rows) if (!people.has(id)) { li.remove(); rows.delete(id); }

  const leader = order.find((person) => person.kind !== 'benchmark');
  let rank = 0;
  const wanted = order.map((person) => {
    let li = rows.get(person.id);
    if (!li) { li = makeRow(person); rows.set(person.id, li); }
    if (person.kind !== 'benchmark') rank += 1;
    fillRow(li, person, rank);
    li.classList.toggle('first', person === leader);
    return li;
  });

  // re-order only when the order really changed, so a number update never interrupts a row mid-animation
  const current = [...list.children];
  if (wanted.length !== current.length || wanted.some((li, index) => li !== current[index])) list.append(...wanted);

  // large corners at both ends of each run of plain rows
  const plain = (li) => li && !li.classList.contains('first') && !li.classList.contains('market');
  wanted.forEach((li, index) => {
    li.classList.toggle('run-start', plain(li) && !plain(wanted[index - 1]));
    li.classList.toggle('run-end', plain(li) && !plain(wanted[index + 1]));
  });

  if (!still()) {
    wanted.forEach((li, index) => {
      if (firstPaint || !before.has(li.dataset.id)) {
        li.animate([{ opacity: 0, transform: 'translateY(28px) scale(.97)' }, { opacity: 1, transform: 'none' }],
          { duration: 560, delay: firstPaint ? index * 60 : 0, easing: SPRING, fill: 'backwards' });
        return;
      }
      const moved = before.get(li.dataset.id) - li.getBoundingClientRect().top;
      if (Math.abs(moved) > 1) li.animate([{ transform: 'translateY(' + moved + 'px)' }, { transform: 'none' }], { duration: 560, easing: SPRING });
    });
  }
  if (wanted.length) firstPaint = false;

  paintTape(order);
  paintStatus(order);
}

// The tape in the landing: everyone's week, running along.
function paintTape(order) {
  const tape = $('[data-tape]');
  const signature = order.map((person) => person.id + ':' + person.week_pct).join('|');
  if (!tape || tape.dataset.signature === signature) return;
  tape.dataset.signature = signature;
  tape.textContent = '';
  const byWeek = order.filter((person) => person.week_pct !== null).sort((a, b) => b.week_pct - a.week_pct);
  if (!byWeek.length) return;
  for (let copy = 0; copy < 2; copy += 1) {
    for (const person of byWeek) {
      const item = document.createElement('span');
      item.className = 'it';
      const chip = document.createElement('span');
      chip.className = 'wk';
      chip.dataset.dir = dir(person.week_pct);
      chip.textContent = pct(person.week_pct);
      item.append(person.name, chip);
      tape.append(item);
    }
  }
  tape.style.animationDuration = Math.max(18, byWeek.length * 5) + 's';
}

function paintStatus(order) {
  const dates = order.map((person) => person.price_date).filter(Boolean).sort();
  $('[data-asof]').textContent = dates.length ? 'Prices to ' + day(dates[dates.length - 1]) : '';
}
function setLive(text, on = true) {
  $('[data-live-text]').textContent = text;
  $('[data-live]').dataset.live = on ? 'on' : 'off';
}
function showState(text, retry = false) {
  const box = $('[data-state]');
  box.hidden = !text;
  $('[data-state-text]').textContent = text || '';
  $('[data-retry]').hidden = !retry;
}

// ---------- data ----------
function take(rowsFromTable) {
  people.clear();
  for (const raw of rowsFromTable) people.set(String(raw.id), clean(raw));
  render();
  showState(people.size ? '' : 'The board is being filled in. It will appear here by itself.');
}

async function library() {
  try { return await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'); }
  catch (error) { return import('https://esm.sh/@supabase/supabase-js@2'); }
}

async function refresh() {
  const { data, error } = await db.from('people').select('*');
  if (error) throw error;
  take(data || []);
}

// ---------- realtime: every open screen hears every change ----------
// One change to one row: update it, let the board re-sort itself, and give the row a small pop.
function change(event) {
  const kind = event.eventType;
  if (kind === 'DELETE') {
    const gone = event.old && event.old.id;
    if (gone !== undefined && gone !== null) people.delete(String(gone));
    render();
    return;
  }
  if (!event.new || event.new.id === undefined || event.new.id === null) return;
  const next = clean(event.new);
  const previous = people.get(next.id);
  people.set(next.id, next);
  render();
  const li = rows.get(next.id);
  const moved = previous && (previous.cagr_pct !== next.cagr_pct || previous.week_pct !== next.week_pct);
  if (li && moved && !still()) {
    li.animate([{ scale: '1' }, { scale: '1.03' }, { scale: '1' }], { duration: 480, easing: SPRING });
  }
}

let channel = null;
function listen() {
  if (channel) return;
  channel = db.channel('receipts-board')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'people' }, change)
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setLive('Live');
        refresh().catch(() => {}); // catch up on anything missed while connecting
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        setLive('Reconnecting', false);
      }
    });
  // safety net: if the live connection drops quietly, the numbers still catch up
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 45000);
}

async function start() {
  showState('');
  if (!people.size) {
    list.innerHTML = '<li class="row ghost"></li><li class="row ghost run-start"></li><li class="row ghost"></li><li class="row ghost run-end"></li>';
  }
  if (DEMO) {
    $('[data-demo]').hidden = false;
    $('[data-live]').hidden = true;
    take(fixture());
    return;
  }
  try {
    if (!db) {
      const { createClient } = await library();
      db = createClient(cfg.url, cfg.key);
    }
    await refresh();
    setLive('Live');
    listen();
  } catch (error) {
    console.warn('Receipts could not load the board:', error && error.message ? error.message : error);
    for (const ghost of list.querySelectorAll('.ghost')) ghost.remove();
    setLive('Offline', false);
    if (!people.size) showState('The board could not be reached just now.', true);
  }
}

// ---------- controls ----------
// the scalloped edge of the leader's portrait: a circle whose radius ripples twelve times
(() => {
  const points = [];
  for (let i = 0; i < 180; i += 1) {
    const angle = (i / 180) * Math.PI * 2;
    const radius = 46.2 + 3.8 * Math.cos(12 * angle);
    points.push((50 + radius * Math.sin(angle)).toFixed(1) + '% ' + (50 - radius * Math.cos(angle)).toFixed(1) + '%');
  }
  document.documentElement.style.setProperty('--scallop', 'polygon(' + points.join(',') + ')');
})();

document.addEventListener('click', (event) => {
  const sort = event.target.closest('[data-sort]');
  if (sort && sort.dataset.sort !== sortBy) {
    sortBy = sort.dataset.sort;
    for (const button of document.querySelectorAll('[data-sort]')) button.setAttribute('aria-pressed', String(button === sort));
    render();
  }
  if (event.target.closest('[data-retry]')) start();
});

// when the tab comes back to the front, make sure the numbers are current
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && db) refresh().catch(() => {});
});

start();
