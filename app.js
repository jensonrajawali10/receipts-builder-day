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
let group = 'all'; // which group the board shows: all, ceo, investor, politician or sg
let firstPaint = true;
let db = null;

// ---------- fixture (demo mode only): placeholder names, placeholder numbers ----------
function fixture() {
  const groups = ['ceo', 'investor', 'ceo', 'investor', 'ceo', 'politician'];
  return fixtureFunds().concat(fixtureBase().map((row, index) => {
    if (row.kind === 'benchmark') return row;
    const history = [];
    for (let step = 0; step <= 36; step += 1) {
      const years = (step / 36) * 16.9;
      const month = new Date(Date.UTC(2010, Math.round(years * 12), 1)).toISOString().slice(0, 7);
      history.push([month, +(100 * Math.pow(1 + row.cagr_pct / 100, years)).toFixed(1), +(100 * Math.pow(1.105, years)).toFixed(1)]);
    }
    return { ...row, category: groups[index % groups.length], region: index === 3 ? 'sg' : null, history };
  }));
}
// placeholder funds for demo mode: no prices at all, holdings only
function fixtureFunds() {
  const fund = (letter, cheers, region) => ({
    id: 'sample-fund-' + letter.toLowerCase(), kind: 'person', category: 'fund', region, name: 'Sample Fund ' + letter,
    role: 'founded by a placeholder, not a real fund', symbol: null, photo_url: null, credit: null,
    since_label: 'Holdings only. This fund has no listed share to price.', start_date: null, start_price: null, last_price: null,
    currency: null, week_pct: null, cagr_pct: null, market_cagr_pct: null, history: null, cheers, price_date: null, updated_at: '2026-12-10T00:00:00Z',
  });
  return [fund('A', 2, 'sg'), fund('B', 0, null), fund('C', 4, null)];
}
function fixtureHoldings(id) {
  if (!String(id).startsWith('sample-fund-')) return [];
  const out = [];
  for (const [period, asOf] of [['current', '2026-09-30'], ['past', '2026-06-30']]) {
    for (let rank = 1; rank <= 10; rank += 1) {
      out.push({ person_id: id, period, as_of: asOf, rank, name: 'Placeholder holding ' + rank + (period === 'past' ? ' (past)' : ''),
        weight_pct: +(30 / rank).toFixed(1), value_usd: null, source: 'Demo data, not a real filing', source_url: null });
    }
  }
  return out;
}
function fixtureBase() {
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
  cheers: (person) => person.cheers,
};
// Groups: the market line stays in every group.
// Holdings-only funds (category 'fund') have no listed share, so no price, week, growth, stamp or rank.
// They show only under Funds, and under Singapore when they are based there.
const holdingsOnly = (person) => person.category === 'fund';
// a row with no numbers at all is never ranked or made the leader
const unranked = (person) => holdingsOnly(person) || (person.cagr_pct === null && person.week_pct === null);
function inGroup(person, which = group) {
  if (holdingsOnly(person)) return which === 'fund' || (which === 'sg' && person.region === 'sg');
  if (which === 'all') return true;
  return which === 'sg' ? person.region === 'sg' : person.category === which;
}
// Rows that are not a person get a neutral mark instead of a face: the two "politician" rows (funds that copy
// trades disclosed in the US Congress) and the holdings-only funds.
const isFund = (person) => person.category === 'politician' || holdingsOnly(person);

function paintFilters() {
  const box = $('[data-filters]');
  if (!box) return;
  const folk = [...people.values()].filter((person) => person.kind !== 'benchmark');
  let groupsWithRows = 0;
  for (const chip of box.querySelectorAll('[data-group]')) {
    const key = chip.dataset.group;
    const count = folk.filter((person) => inGroup(person, key)).length;
    chip.hidden = key !== 'all' && count === 0;
    if (key !== 'all' && count) groupsWithRows += 1;
    chip.setAttribute('aria-pressed', String(key === group));
    const badge = $('b', chip);
    if (badge) badge.textContent = String(count);
  }
  box.hidden = groupsWithRows === 0; // no group data yet: no chips
}

function ordered() {
  const key = SORTS[sortBy] || SORTS.cagr;
  // the market line has no place in the room's pick: nobody cheers for an index
  // ... and none among funds, which have no price to rank
  const pool = [...people.values()].filter((person) => (person.kind === 'benchmark' ? sortBy !== 'cheers' && group !== 'fund' : inGroup(person)));
  const tie = (person) => (person.cagr_pct === null ? -Infinity : person.cagr_pct);
  const priced = pool.filter((person) => !holdingsOnly(person)).sort((a, b) => {
    const left = key(a), right = key(b);
    if (left === null && right === null) return a.name.localeCompare(b.name);
    if (left === null) return 1;
    if (right === null) return -1;
    return right - left || tie(b) - tie(a) || a.name.localeCompare(b.name);
  });
  // funds are never ranked against the market: they follow, by cheers and then by name
  const funds = pool.filter(holdingsOnly).sort((a, b) => b.cheers - a.cheers || a.name.localeCompare(b.name));
  return priced.concat(funds);
}

// a neutral mark for rows that are funds, so they never look like a person
const FUND_MARK = '<span class="glyph" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.6 12 4l9 5.6V11H3zM5 12.6h2.6v5.8H5zm5.7 0h2.6v5.8h-2.6zm5.7 0H19v5.8h-2.6zM3 19.8h18v1.7H3z"/></svg></span>';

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
    li.innerHTML = '<span class="rk" data-b="rank"></span><span class="ph"><span class="ini" data-b="initials"></span>' + FUND_MARK + '</span>'
      + '<span class="nm"><button type="button" class="who" data-open><b data-b="name"></b></button><span data-b="role"></span></span>' + numbers
      + '<span class="t3box" data-top3box hidden><small>Top holdings</small><ul class="top3" data-top3></ul></span>'
      + '<span class="stamp" data-stamp hidden><span data-b="stamp1"></span><span data-b="stamp2"></span></span>'
      + '<button type="button" class="cheer" data-cheer><span>Cheer</span><b data-b="cheers">0</b></button>';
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
  // a missing number shows nothing at all, never an empty chip
  $('.wkbox', li).hidden = person.week_pct === null;
  $('.cgbox', li).hidden = person.cagr_pct === null;
  if (person.kind === 'benchmark') return;
  set('role', person.role || '');
  const book = holdingsOnly(person);
  li.classList.toggle('book', book);
  set('rank', unranked(person) ? '' : String(rank));
  $('[data-b="rank"]', li).hidden = unranked(person);

  // a fund's preview: its top three current holdings
  const picks = book ? (previews.get(person.id) || []) : [];
  const preview = $('[data-top3box]', li);
  preview.hidden = !picks.length;
  const signature = picks.map((pick) => pick.name + ':' + pick.weight).join('|');
  if (preview.dataset.signature !== signature) {
    preview.dataset.signature = signature;
    const ul = $('[data-top3]', li);
    ul.textContent = '';
    for (const pick of picks) {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = pick.name;
      const weight = document.createElement('b');
      weight.textContent = pick.weight === null ? '' : pick.weight.toFixed(1) + '%';
      item.append(name, weight);
      ul.append(item);
    }
  }
  set('initials', initials(person.name));
  const fund = isFund(person);
  li.classList.toggle('fund', fund);
  $('.ph .ini', li).hidden = fund;
  $('.ph .glyph', li).hidden = !fund;

  // the stamp: their yearly growth against the S&P 500 over the same years
  const stamp = $('[data-stamp]', li);
  const known = person.cagr_pct !== null && person.market_cagr_pct !== null;
  const beat = known && person.cagr_pct > person.market_cagr_pct;
  stamp.hidden = !known;
  stamp.dataset.verdict = beat ? 'beat' : 'lost';
  set('stamp1', beat ? 'Beat the' : 'Lost to an');
  set('stamp2', beat ? 'market' : 'index fund');

  const count = $('[data-b="cheers"]', li);
  const cheers = String(person.cheers);
  if (count.textContent !== cheers) {
    count.textContent = cheers;
    if (!firstPaint && !still()) count.animate([{ scale: '1' }, { scale: '1.5' }, { scale: '1' }], { duration: 380, easing: SPRING });
  }
  $('[data-cheer]', li).setAttribute('aria-label', 'Cheer for ' + person.name + ', ' + cheers + ' so far');
  $('[data-open]', li).setAttribute('aria-label', person.name + (book ? ': open the holdings' : ': open the receipt'));
  const frame = $('.ph', li);
  const shown = $('img', frame);
  if (person.photo_url && !fund && (!shown || shown.dataset.src !== person.photo_url)) {
    if (shown) shown.remove();
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.dataset.src = person.photo_url;
    img.onerror = () => img.remove(); // falls back to the initials underneath
    img.src = person.photo_url;
    frame.append(img);
  } else if ((!person.photo_url || fund) && shown) shown.remove();
}

function render() {
  // a group that has lost all its rows falls back to everyone
  if (group !== 'all' && ![...people.values()].some((person) => person.kind !== 'benchmark' && inGroup(person))) group = 'all';
  const order = ordered();
  const before = new Map([...list.children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
  for (const ghost of list.querySelectorAll('.ghost')) ghost.remove();

  // drop rows that left the table
  for (const [id, li] of rows) if (!people.has(id)) { li.remove(); rows.delete(id); }

  const ranked = (person) => person.kind !== 'benchmark' && !unranked(person);
  const leader = order.find(ranked);
  for (const node of document.querySelectorAll('[data-sortbar]')) node.hidden = !order.some(ranked);
  ensurePreviews();
  let rank = 0;
  const wanted = order.map((person) => {
    let li = rows.get(person.id);
    if (!li) { li = makeRow(person); rows.set(person.id, li); }
    if (ranked(person)) rank += 1;
    fillRow(li, person, rank);
    li.classList.toggle('first', person === leader);
    return li;
  });

  // re-order only when the order really changed, so a number update never interrupts a row mid-animation
  const keep = new Set(wanted);
  for (const li of [...list.children]) if (!keep.has(li)) li.remove();
  const current = [...list.children];
  if (wanted.length !== current.length || wanted.some((li, index) => li !== current[index])) list.append(...wanted);

  // large corners at both ends of each run of plain rows
  const plain = (li) => li && !li.classList.contains('first') && !li.classList.contains('market');
  wanted.forEach((li, index) => {
    li.classList.toggle('run-start', plain(li) && !plain(wanted[index - 1]));
    li.classList.toggle('run-end', plain(li) && !plain(wanted[index + 1]));
  });

  if (!still() && !document.hidden) {
    wanted.forEach((li, index) => {
      if (firstPaint || !before.has(li.dataset.id)) {
        li.animate([{ opacity: 0, transform: 'translateY(28px) scale(.97)' }, { opacity: 1, transform: 'none' }],
          { duration: 560, delay: firstPaint ? index * 60 : 0, easing: SPRING, fill: 'backwards' });
        const stamp = $('[data-stamp]', li);
        if (stamp) stamp.animate([{ opacity: 0, scale: '2.6' }, { opacity: 1, scale: '1' }],
          { duration: 300, delay: (firstPaint ? index * 60 : 0) + 520, easing: 'cubic-bezier(.3, 1.5, .5, 1)', fill: 'backwards' });
        return;
      }
      const moved = before.get(li.dataset.id) - li.getBoundingClientRect().top;
      if (Math.abs(moved) > 1) li.animate([{ transform: 'translateY(' + moved + 'px)' }, { transform: 'none' }], { duration: 560, easing: SPRING });
    });
  }
  if (wanted.length) firstPaint = false;

  paintTape();
  paintStatus();
  paintCredits();
  paintFilters();
}

// Photo credits for everyone on the board, in the footer.
function paintCredits() {
  const box = $('[data-credits]');
  if (!box) return;
  const lines = [...people.values()]
    .filter((person) => person.kind !== 'benchmark' && person.photo_url && person.credit)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((person) => person.name + ': ' + person.credit);
  const text = lines.length ? lines.join('. ') + '.' : (people.size ? 'No photos on the board.' : '');
  if (box.textContent !== text) box.textContent = text;
}

// The tape in the landing: everyone's week, running along.
function paintTape() {
  const tape = $('[data-tape]');
  const order = [...people.values()].filter((person) => person.week_pct !== null);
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

function paintStatus() {
  const dates = [...people.values()].map((person) => person.price_date).filter(Boolean).sort();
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
  const shown = new Map([...people].map(([id, person]) => [id, person.cheers]));
  people.clear();
  for (const raw of rowsFromTable) {
    const row = clean(raw);
    if ((mine.get(row.id) || 0) > 0 && shown.has(row.id)) row.cheers = Math.max(row.cheers, shown.get(row.id));
    people.set(row.id, row);
  }
  render();
  showState(people.size ? '' : 'The board is being filled in. It will appear here by itself.');
  if (people.size) hintOnce();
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
  // my own cheers are already on screen, so the server's echo of them must not count twice or take one back
  const fresh = previous ? next.cheers - previous.cheers : 0;
  if (previous && fresh < 0 && (mine.get(next.id) || 0) > 0) next.cheers = previous.cheers;
  people.set(next.id, next);
  render();
  const li = rows.get(next.id);
  if (fresh > 0) {
    burst(li, fresh);
    // someone else in the room cheered: the Room's pick tab gives a short pulse
    const tab = $('[data-sort="cheers"]');
    if (tab && !still() && !document.hidden) {
      tab.animate([{ scale: '1', boxShadow: '0 0 0 0 rgb(17 17 17 / .55)' }, { scale: '1.07', boxShadow: '0 0 0 9px rgb(17 17 17 / 0)', offset: 0.5 }, { scale: '1', boxShadow: '0 0 0 9px rgb(17 17 17 / 0)' }],
        { duration: 620, easing: SPRING });
    }
  }
  const moved = previous && (previous.cagr_pct !== next.cagr_pct || previous.week_pct !== next.week_pct);
  if (li && moved && !still()) {
    li.animate([{ scale: '1' }, { scale: '1.03' }, { scale: '1' }], { duration: 480, easing: SPRING });
  }
}

// ---------- cheering ----------
const mine = new Map(); // id -> cheers I sent that the server has not answered yet
const sky = document.createElement('div');
sky.className = 'fx';
sky.setAttribute('aria-hidden', 'true');
document.body.append(sky);

// a small burst of shapes from a person's Cheer button
function burst(li, amount = 1) {
  const button = li && $('[data-cheer]', li);
  if (!button || still() || document.hidden) return;
  const box = button.getBoundingClientRect();
  if (box.bottom < 0 || box.top > innerHeight) return;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const bits = Math.min(20, 9 + amount * 2);
  for (let i = 0; i < bits; i += 1) {
    const bit = document.createElement('i');
    bit.className = 'bit bit' + (i % 4);
    bit.style.left = x + 'px';
    bit.style.top = y + 'px';
    sky.append(bit);
    setTimeout(() => bit.remove(), 1600); // in case the animation never gets to finish
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
    const reach = 46 + Math.random() * 74;
    const dx = Math.cos(angle) * reach;
    const dy = Math.sin(angle) * reach;
    const turn = (Math.random() - 0.5) * 540;
    bit.animate([
      { transform: 'translate(-50%, -50%) scale(.3)', opacity: 1 },
      { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px)) rotate(' + turn + 'deg) scale(1)', opacity: 1, offset: 0.55 },
      { transform: 'translate(calc(-50% + ' + dx * 1.2 + 'px), calc(-50% + ' + (dy * 1.2 + 36) + 'px)) rotate(' + turn * 1.4 + 'deg) scale(.7)', opacity: 0 },
    ], { duration: 760 + Math.random() * 320, easing: 'cubic-bezier(.2, .8, .3, 1)' }).onfinish = () => bit.remove();
  }
  const plus = document.createElement('b');
  plus.className = 'plus';
  plus.textContent = '+' + amount;
  plus.style.left = x + 'px';
  plus.style.top = box.top + 'px';
  sky.append(plus);
  setTimeout(() => plus.remove(), 1600);
  plus.animate([
    { transform: 'translate(-50%, -60%) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%, -150%) scale(1.15)', opacity: 1, offset: 0.35 },
    { transform: 'translate(-50%, -260%) scale(1)', opacity: 0 },
  ], { duration: 900, easing: 'cubic-bezier(.2, .8, .3, 1)' }).onfinish = () => plus.remove();
  button.animate([{ scale: '1' }, { scale: '1.22' }, { scale: '1' }], { duration: 420, easing: SPRING });
}

async function cheer(id) {
  const person = people.get(id);
  if (!person || person.kind === 'benchmark') return;
  person.cheers += 1; // show it at once; the server's count follows
  render();
  burst(rows.get(id), 1);
  if (DEMO || !db) return;
  mine.set(id, (mine.get(id) || 0) + 1);
  let result;
  try { result = await db.rpc('cheer', { person_id: id }); }
  catch (error) { result = { error }; }
  mine.set(id, Math.max(0, (mine.get(id) || 1) - 1));
  const now = people.get(id);
  if (!now) return;
  if (result.error) {
    console.warn('Receipts could not send a cheer:', result.error.message || result.error);
    now.cheers = Math.max(0, now.cheers - 1);
    render();
    return;
  }
  const counted = num(result.data);
  if (counted !== null && counted + (mine.get(id) || 0) > now.cheers) { now.cheers = counted + (mine.get(id) || 0); render(); }
}

// ---------- the receipt: the working behind one person's number ----------
const sheet = $('[data-sheet]');
function money(value, currency) {
  if (value === null) return 'n/a';
  const code = String(currency || 'USD');
  if (code === 'GBp' || code === 'GBX') return value.toLocaleString('en-GB', { maximumFractionDigits: value < 100 ? 2 : 0 }) + 'p';
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: code.toUpperCase(), minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value); }
  catch (error) { return value.toFixed(2) + ' ' + code; }
}
// The growth of 100: [["YYYY-MM", person, market], ...]. Anything malformed is dropped, so a bad row never draws.
function historyOf(person) {
  let raw = person.history;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (error) { raw = null; } }
  if (!Array.isArray(raw)) return [];
  return raw
    .map((point) => (Array.isArray(point) ? { month: String(point[0] || ''), me: num(point[1]), market: num(point[2]) } : null))
    .filter((point) => point && /^\d{4}-\d{2}/.test(point.month) && point.me !== null);
}
const monthName = (month) => {
  const date = new Date(month.slice(0, 7) + '-01T00:00:00');
  return Number.isNaN(date.getTime()) ? month : date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};
const whole = (value) => Math.round(value).toLocaleString('en-US');

// One clean line chart, drawn by hand: the person in black, the market in grey.
function paintChart(person) {
  const box = $('[data-chart]', sheet);
  if (!box) return;
  const points = historyOf(person);
  box.hidden = points.length < 3;
  if (box.hidden) return;
  const W = 320, H = 150, left = 4, right = 4, top = 10, bottom = 8;
  const hasMarket = points.every((point) => point.market !== null);
  const values = points.flatMap((point) => (hasMarket ? [point.me, point.market] : [point.me])).concat(100);
  const low = Math.min(...values), high = Math.max(...values);
  const span = high - low || 1;
  const x = (index) => left + (index / (points.length - 1)) * (W - left - right);
  const y = (value) => top + (1 - (value - low) / span) * (H - top - bottom);
  const path = (key) => points.map((point, index) => (index ? 'L' : 'M') + x(index).toFixed(1) + ' ' + y(point[key]).toFixed(1)).join(' ');
  const last = points[points.length - 1];
  const end = points.length - 1;
  $('[data-chart-svg]', box).innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Line chart: growth of 100 over time">'
    + '<line class="base" x1="' + left + '" x2="' + (W - right) + '" y1="' + y(100).toFixed(1) + '" y2="' + y(100).toFixed(1) + '"/>'
    + (hasMarket ? '<path class="line mk" pathLength="1" d="' + path('market') + '"/><circle class="dot mk" r="4" cx="' + x(end).toFixed(1) + '" cy="' + y(last.market).toFixed(1) + '"/>' : '')
    + '<path class="line me" pathLength="1" d="' + path('me') + '"/><circle class="dot me" r="5" cx="' + x(end).toFixed(1) + '" cy="' + y(last.me).toFixed(1) + '"/>'
    + '</svg>';
  const put = (name, text) => { const node = $('[data-chart-' + name + ']', box); if (node) node.textContent = text; };
  put('from', monthName(points[0].month));
  put('to', monthName(last.month));
  put('me', person.name + ': 100 became ' + whole(last.me));
  put('mk', hasMarket ? 'The S&P 500: 100 became ' + whole(last.market) : '');
  $('[data-chart-mk]', box).parentElement.hidden = !hasMarket;
}

// ---------- fund previews: the top three current holdings of every holdings-only fund ----------
const previews = new Map(); // fund id -> [{ name, weight }]
let previewsFor = ''; // the fund ids the last lookup covered
let previewsAt = 0;
let previewsBusy = false;
async function loadPreviews(ids) {
  if (DEMO) return ids.flatMap((id) => fixtureHoldings(id).filter((row) => row.period === 'current' && row.rank <= 3));
  if (!db) return [];
  const { data, error } = await db.from('holdings').select('person_id,period,as_of,rank,name,weight_pct')
    .eq('period', 'current').in('person_id', ids).lte('rank', 3);
  return error ? [] : (data || []);
}
function ensurePreviews() {
  const ids = [...people.values()].filter(holdingsOnly).map((person) => person.id).sort();
  if (!ids.length || previewsBusy) return;
  const key = ids.join(',');
  const missing = ids.some((id) => !previews.has(id));
  // ask again only when the list of funds changed, or some are still missing and 20 seconds have passed
  if (key === previewsFor && (!missing || Date.now() - previewsAt < 20000)) return;
  previewsFor = key;
  previewsAt = Date.now();
  previewsBusy = true;
  let found = false;
  loadPreviews(ids).then((list) => {
    const byFund = new Map();
    for (const row of list) {
      const id = String(row.person_id);
      if (!byFund.has(id)) byFund.set(id, []);
      byFund.get(id).push(row);
    }
    for (const [id, mine] of byFund) {
      const set = holdingSet(mine, 'current');
      if (set) { previews.set(id, set.list.slice(0, 3).map((row) => ({ name: row.name || '', weight: num(row.weight_pct) }))); found = true; }
    }
  }).catch(() => {}).finally(() => { previewsBusy = false; if (found) render(); });
}

// ---------- holdings: only for people who have rows in public.holdings ----------
const holdingsSeen = new Map(); // person id -> { at, rows }
let hold = { id: null, sets: null, period: 'current' };
let holdingsQuietUntil = 0; // after a failed lookup, wait a minute before asking again

async function loadHoldings(id) {
  if (DEMO) return fixtureHoldings(id);
  if (!db || Date.now() < holdingsQuietUntil) return [];
  const seen = holdingsSeen.get(id);
  if (seen && Date.now() - seen.at < 5 * 60 * 1000) return seen.rows;
  try {
    const { data, error } = await db.from('holdings').select('*').eq('person_id', id).order('rank', { ascending: true });
    if (error) { holdingsQuietUntil = Date.now() + 60000; return []; } // the table is not there yet, or not readable: show nothing
    holdingsSeen.set(id, { at: Date.now(), rows: data || [] });
    return data || [];
  } catch (error) { return []; }
}
// the newest filing of one kind ('current' or 'past'), top ten by rank
function holdingSet(rows, period) {
  const mine = rows.filter((row) => row.period === period);
  if (!mine.length) return null;
  const newest = mine.map((row) => String(row.as_of || '')).sort().pop();
  const list = mine.filter((row) => String(row.as_of || '') === newest)
    .sort((a, b) => (num(a.rank) ?? 999) - (num(b.rank) ?? 999)).slice(0, 10);
  return { asOf: newest, list };
}
function paintHoldings() {
  const box = $('[data-hold]', sheet);
  if (!box) return;
  const sets = hold.sets;
  const set = sets && (sets[hold.period] || sets.current || sets.past);
  box.hidden = !set;
  if (!set) return;
  const showing = sets[hold.period] ? hold.period : (sets.current ? 'current' : 'past');
  $('[data-hold-title]', box).textContent = showing === 'current' ? 'Current holdings' : 'Past holdings';
  $('[data-hold-asof]', box).textContent = set.asOf ? 'as of ' + day(set.asOf) : '';
  const list = $('[data-hold-list]', box);
  list.textContent = '';
  const weights = set.list.map((row) => num(row.weight_pct)).filter((weight) => weight !== null);
  const top = Math.max(...weights, 1);
  for (const row of set.list) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = row.name || '';
    const figure = document.createElement('b');
    const weight = num(row.weight_pct);
    const value = num(row.value_usd);
    figure.textContent = weight !== null ? weight.toFixed(1) + '%'
      : value !== null ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(value) : '';
    const bar = document.createElement('i');
    bar.style.width = (weight !== null ? Math.max(1.5, (weight / top) * 100) : 0) + '%';
    li.append(name, figure, bar);
    list.append(li);
  }
  const first = set.list[0] || {};
  $('[data-hold-src]', box).textContent = first.source ? 'Source: ' + first.source + (/[.!?]$/.test(first.source) ? '' : '.') : '';
  const link = $('[data-hold-link]', box);
  const url = String(first.source_url || '');
  link.hidden = !/^https?:\/\//i.test(url);
  if (!link.hidden) link.href = url;
  const other = showing === 'current' ? 'past' : 'current';
  const button = $('[data-hold-swap]', box);
  button.hidden = !sets[other];
  button.textContent = other === 'past' ? 'See past holdings' : 'See current holdings';
  button.dataset.to = other;
}

function openSheet(id) {
  const person = people.get(id);
  if (!person || person.kind === 'benchmark' || !sheet || typeof sheet.showModal !== 'function') return;
  const book = holdingsOnly(person);
  sheet.classList.toggle('book', book);
  const put = (name, text) => { for (const node of sheet.querySelectorAll('[data-s="' + name + '"]')) node.textContent = text; };
  put('name', person.name || '');
  put('role', person.role || '');
  put('initials', initials(person.name));
  const fundRow = isFund(person);
  $('[data-s-photo] .ini', sheet).hidden = fundRow;
  $('[data-s-photo] .glyph', sheet).hidden = !fundRow;
  put('symbol', person.symbol || '');
  put('from', money(person.start_price, person.currency));
  put('start', day(person.start_date));
  put('to', money(person.last_price, person.currency));
  put('end', day(person.price_date));
  const times = person.start_price && person.last_price ? person.last_price / person.start_price : null;
  put('times', times === null ? '' : '\u00d7' + (times >= 100 ? Math.round(times).toLocaleString('en-US') : times >= 10 ? times.toFixed(1) : times.toFixed(2)) + ' the starting price');
  $('[data-s="times"]', sheet).hidden = times === null;
  put('since', !person.since_label ? '' : book ? person.since_label : 'Counted ' + person.since_label + '.');
  put('kicker', book ? 'The holdings' : 'The receipt');
  put('who', person.name || '');
  put('cagr', pct(person.cagr_pct) + ' a year');
  put('market', pct(person.market_cagr_pct) + ' a year');
  put('credit', person.photo_url && person.credit ? person.credit : 'No photo');

  const known = person.cagr_pct !== null && person.market_cagr_pct !== null;
  const beat = known && person.cagr_pct > person.market_cagr_pct;
  const gap = known ? Math.abs(person.cagr_pct - person.market_cagr_pct).toFixed(1) : '';
  put('verdict', !known ? '' : beat ? 'Beat the market by ' + gap + ' points a year.' : 'Lost to an index fund by ' + gap + ' points a year.');
  const stamp = $('[data-s-stamp]', sheet);
  stamp.hidden = !known;
  stamp.dataset.verdict = beat ? 'beat' : 'lost';
  put('stamp1', beat ? 'Beat the' : 'Lost to an');
  put('stamp2', beat ? 'market' : 'index fund');

  // two bars on one scale: theirs and the market's over the same years
  const top = Math.max(Math.abs(person.cagr_pct || 0), Math.abs(person.market_cagr_pct || 0), 1);
  const width = (value) => Math.max(3, (Math.abs(value || 0) / top) * 100) + '%';
  const me = $('[data-s-bar="me"]', sheet);
  const market = $('[data-s-bar="mk"]', sheet);
  me.style.width = market.style.width = '0';
  setTimeout(() => { me.style.width = width(person.cagr_pct); market.style.width = width(person.market_cagr_pct); }, 60);

  paintChart(person);

  hold = { id, sets: null, period: 'current' };
  paintHoldings(); // hidden until rows arrive
  loadHoldings(id).then((rows) => {
    if (hold.id !== id || !rows.length) return;
    hold.sets = { current: holdingSet(rows, 'current'), past: holdingSet(rows, 'past') };
    paintHoldings();
  });

  const frame = $('[data-s-photo]', sheet);
  for (const old of frame.querySelectorAll('img')) old.remove();
  if (person.photo_url && !fundRow) {
    const img = new Image();
    img.alt = '';
    img.onerror = () => img.remove();
    img.src = person.photo_url;
    frame.append(img);
  }
  sheet.showModal();
  sheet.scrollTop = 0;
}
if (sheet) {
  sheet.addEventListener('click', (event) => {
    const flip = event.target.closest('[data-hold-swap]');
    if (flip) { hold.period = flip.dataset.to; paintHoldings(); return; }
    if (event.target === sheet || event.target.closest('[data-close]')) sheet.close();
  });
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

// A hint on the first visit only: rows can be tapped and cheered.
let hinted = false;
function hintOnce() {
  if (hinted) return;
  hinted = true;
  const box = $('[data-hint]');
  if (!box) return;
  let seen = false;
  try { seen = localStorage.getItem('receipts-hint') === '1'; } catch (error) { /* private window: show it */ }
  if (seen) return;
  setTimeout(() => {
    if (sheet && sheet.open) return;
    box.hidden = false;
    try { localStorage.setItem('receipts-hint', '1'); } catch (error) { /* not remembered */ }
    const away = () => { box.hidden = true; document.removeEventListener('pointerdown', away, true); };
    document.addEventListener('pointerdown', away, true);
    setTimeout(away, 8000);
  }, 1800);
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
  const clap = event.target.closest('[data-cheer]');
  if (clap) { cheer(clap.closest('.row').dataset.id); return; }
  const pick = event.target.closest('[data-group]');
  if (pick) { group = pick.dataset.group; render(); return; }
  const who = event.target.closest('[data-open]');
  if (who) { openSheet(who.closest('.row').dataset.id); return; }
  const sort = event.target.closest('[data-sort]');
  if (sort && sort.dataset.sort !== sortBy) {
    sortBy = sort.dataset.sort;
    for (const button of document.querySelectorAll('[data-sort]')) button.setAttribute('aria-pressed', String(button === sort));
    render();
  }
  if (event.target.closest('[data-retry]')) start();
});

// for checking the live behaviour from the console: __receipts.change({ eventType: 'UPDATE', new: { ...row } })
window.__receipts = {
  change,
  people,
  // draw the holdings section of the open receipt from rows you pass in (nothing is saved)
  holdings(rows) { hold.sets = { current: holdingSet(rows, 'current'), past: holdingSet(rows, 'past') }; hold.period = 'current'; paintHoldings(); },
};

// when the tab comes back to the front, make sure the numbers are current
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && db) refresh().catch(() => {});
});

start();
