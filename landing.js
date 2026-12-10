// Receipts front page.
// Every figure on the page is worked out here from public.people in Supabase. Nothing is typed in by hand:
// if the table cannot be reached the page says so instead of showing numbers.

const $ = (selector, root = document) => root.querySelector(selector);
const cfg = window.RECEIPTS;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = 'cubic-bezier(.38, 1.21, .22, 1)';

const people = new Map(); // id -> row from the table
const threeRows = new Map(); // id -> <li> in the top three
let db = null;
let channel = null;
let firstPaint = true;
let queued = 0;

// ---------- formatting ----------
const num = (value) => (value === null || value === undefined || value === '' || Number.isNaN(Number(value)) ? null : Number(value));
function pct(value, places = 1) {
  if (value === null) return 'n/a';
  const fixed = Math.abs(value).toFixed(places);
  return (value > 0 ? '+' : value < 0 ? '−' : '') + fixed + '%';
}
const dir = (value) => (value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down');
function initials(person) {
  if (person.kind === 'benchmark') return 'S&P';
  const words = String(person.name || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}
function day(iso) {
  const date = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
const whole = (value) => String(Math.round(value || 0));
const cheersWord = (count) => count + (count === 1 ? ' cheer' : ' cheers');
function clean(raw) {
  return { ...raw, id: String(raw.id), week_pct: num(raw.week_pct), cagr_pct: num(raw.cagr_pct), market_cagr_pct: num(raw.market_cagr_pct), cheers: num(raw.cheers) || 0 };
}
function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }

// A number that counts to its new value instead of jumping.
function countTo(node, to, format, length = 800) {
  if (!node) return;
  cancelAnimationFrame(node._frame);
  clearTimeout(node._settle);
  const from = typeof node._value === 'number' ? node._value : 0;
  node._value = to;
  node._format = format;
  if (to === null || still() || from === to || document.hidden) { node.textContent = format(to); return; }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / length);
    const eased = 1 - Math.pow(1 - t, 3);
    node.textContent = format(from + (to - from) * eased);
    if (t < 1) node._frame = requestAnimationFrame(step);
  };
  node._frame = requestAnimationFrame(step);
  // if the browser pauses animation frames (a background tab, a recorder), the real figure still lands
  node._settle = setTimeout(() => { cancelAnimationFrame(node._frame); node.textContent = format(to); }, length + 250);
}

// A portrait, with the initials underneath in case the photo is missing or fails.
function portrait(frame, person) {
  if (!frame) return;
  let letters = $('.ini', frame);
  if (!letters) { letters = document.createElement('span'); letters.className = 'ini'; frame.prepend(letters); }
  setText(letters, person ? initials(person) : '');
  const shown = $('img', frame);
  const src = person && person.photo_url;
  if (src && (!shown || shown.dataset.src !== src)) {
    if (shown) shown.remove();
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.dataset.src = src;
    img.onerror = () => img.remove();
    img.src = src;
    frame.append(img);
  } else if (!src && shown) shown.remove();
}

// ---------- 1. the top three ----------
function makeRow() {
  const li = document.createElement('li');
  li.className = 'row';
  li.innerHTML = '<span class="rk" data-b="rank"></span><span class="ph"></span>'
    + '<span class="nm"><b data-b="name"></b><span data-b="role"></span></span>'
    + '<span class="wkbox"><small>1 week</small><span class="wk" data-b="week"></span></span>'
    + '<span class="cgbox"><small>a year, all-time</small><b class="cg" data-b="cagr"></b>'
    + '<span class="vs">S&amp;P 500<i>, same years</i><b data-b="market"></b></span></span>';
  return li;
}

function paintThree(ranked, howMany) {
  const list = $('[data-three]');
  const top = ranked.slice(0, 3);
  const before = new Map([...list.children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
  for (const ghost of list.querySelectorAll('.ghost')) ghost.remove();
  for (const [id, li] of threeRows) if (!top.some((person) => person.id === id)) { li.remove(); threeRows.delete(id); }

  const wanted = top.map((person, index) => {
    let li = threeRows.get(person.id);
    if (!li) { li = makeRow(); li.dataset.id = person.id; threeRows.set(person.id, li); }
    setText($('[data-b="rank"]', li), String(index + 1));
    setText($('[data-b="name"]', li), person.name || '');
    setText($('[data-b="role"]', li), person.role || '');
    portrait($('.ph', li), person);
    const week = $('[data-b="week"]', li);
    week.dataset.dir = dir(person.week_pct);
    countTo(week, person.week_pct, (value) => pct(value));
    countTo($('[data-b="cagr"]', li), person.cagr_pct, (value) => pct(value));
    countTo($('[data-b="market"]', li), person.market_cagr_pct, (value) => pct(value));
    $('.vs', li).hidden = person.market_cagr_pct === null;
    li.classList.toggle('first', index === 0);
    li.classList.toggle('run-start', index === 1);
    li.classList.toggle('run-end', index === top.length - 1 && index > 0);
    return li;
  });

  const current = [...list.children];
  if (wanted.length !== current.length || wanted.some((li, index) => li !== current[index])) list.append(...wanted);

  if (!still()) {
    wanted.forEach((li, index) => {
      if (firstPaint || !before.has(li.dataset.id)) {
        li.animate([{ opacity: 0, transform: 'translateY(28px) scale(.97)' }, { opacity: 1, transform: 'none' }],
          { duration: 560, delay: firstPaint ? index * 90 : 0, easing: SPRING, fill: 'backwards' });
        return;
      }
      const moved = before.get(li.dataset.id) - li.getBoundingClientRect().top;
      if (Math.abs(moved) > 1) li.animate([{ transform: 'translateY(' + moved + 'px)' }, { transform: 'none' }], { duration: 560, easing: SPRING });
    });
  }
  if (wanted.length) firstPaint = false;

  const more = $('[data-more]');
  more.hidden = howMany <= top.length;
  setText(more, 'See all ' + howMany + ' on the board');
}

// ---------- 2. the verdict ----------
function paintVerdict(persons) {
  const judged = persons.filter((person) => person.cagr_pct !== null && person.market_cagr_pct !== null);
  countTo($('[data-beat]'), judged.filter((person) => person.cagr_pct > person.market_cagr_pct).length, whole);
  countTo($('[data-lost]'), judged.filter((person) => person.cagr_pct < person.market_cagr_pct).length, whole);
  setText($('[data-total]'), String(judged.length));

  const moved = persons.filter((person) => person.week_pct !== null).sort((a, b) => b.week_pct - a.week_pct);
  mover($('[data-riser]'), moved[0] || null);
  mover($('[data-faller]'), moved.length > 1 ? moved[moved.length - 1] : null);
}
function mover(line, person) {
  if (!line) return;
  line.hidden = !person;
  if (!person) return;
  setText($('[data-mover-name]', line), person.name || '');
  portrait($('[data-mover-face]', line), person);
  const chip = $('[data-mover-pct]', line);
  chip.dataset.dir = dir(person.week_pct);
  countTo(chip, person.week_pct, (value) => pct(value));
}

// The room's pick: whoever has the most cheers, and the total. Cheering itself happens on the board.
function paintRoom(all) {
  const total = all.reduce((sum, person) => sum + person.cheers, 0);
  const most = all.reduce((max, person) => Math.max(max, person.cheers), 0);
  const leaders = most > 0 ? all.filter((person) => person.cheers === most) : [];
  countTo($('[data-cheers]'), total, whole, 420);
  setText($('[data-cheers-word]'), total === 1 ? 'cheer so far' : 'cheers so far');

  const line = $('[data-pick]');
  const face = $('[data-pick-face]');
  const count = $('[data-pick-count]');
  if (!line || !face || !count) return;
  const key = leaders.map((person) => person.id).sort().join('|');
  const changed = line.dataset.key !== undefined && line.dataset.key !== key;
  line.dataset.key = key;
  face.hidden = leaders.length !== 1;
  count.hidden = !leaders.length;
  if (!leaders.length) {
    setText($('[data-pick-name]'), 'Nobody yet');
  } else if (leaders.length === 1) {
    portrait(face, leaders[0]);
    setText($('[data-pick-name]'), leaders[0].name);
    setText(count, cheersWord(most));
  } else {
    setText($('[data-pick-name]'), leaders.length === 2 ? leaders[0].name + ' and ' + leaders[1].name : 'A ' + leaders.length + '-way tie');
    setText(count, cheersWord(most) + ' each');
  }
  if (changed && !still()) line.animate([{ transform: 'scale(.94)' }, { transform: 'none' }], { duration: 520, easing: SPRING });
}

// ---------- 3. how to read it, with the current no. 1's real row ----------
function paintExample(person) {
  if (!person || !$('[data-ex-week]')) return;
  portrait($('[data-ex-face]'), person);
  setText($('[data-ex-name]'), person.name || '');
  setText($('[data-ex-role]'), person.role || '');

  const week = $('[data-ex-week]');
  week.dataset.dir = dir(person.week_pct);
  countTo(week, person.week_pct, (value) => pct(value));
  countTo($('[data-ex-cagr]'), person.cagr_pct, (value) => pct(value));
  countTo($('[data-ex-market]'), person.market_cagr_pct, (value) => pct(value));

  setText($('[data-ex-cagr-text]'), 'Growth a year, compounded, ' + (person.since_label ? person.since_label : 'from their start date to the latest close') + '.');
  let side = '';
  if (person.cagr_pct !== null && person.market_cagr_pct !== null) {
    const gap = person.cagr_pct - person.market_cagr_pct;
    side = gap > 0 ? ' ' + person.name + ' is ahead of it: that is beating the market.'
      : gap < 0 ? ' ' + person.name + ' is behind it: an index fund did better.' : ' ' + person.name + ' is level with it.';
  }
  setText($('[data-ex-market-text]'), 'What a plain index fund did over exactly the same years.' + side);
}

// ---------- 5. small print ----------
function paintFine(all) {
  const dates = all.map((person) => person.price_date).filter(Boolean).sort();
  const latest = dates.length ? day(dates[dates.length - 1]) : '';
  setText($('[data-asof]'), latest ? 'Prices to ' + latest : '');
  setText($('[data-fine-date]'), latest ? ', to ' + latest : '');
  const credits = $('[data-credits]');
  if (!credits) return;
  const credited = all.filter((person) => person.photo_url && person.credit);
  credits.hidden = !credited.length;
  setText(credits, 'Photos: ' + credited.map((person) => person.name + ' (' + person.credit + ')').join('; ') + '.');
}

// ---------- drawing everything from the rows ----------
function render() {
  const all = [...people.values()];
  const persons = all.filter((person) => person.kind !== 'benchmark');
  const ranked = persons.filter((person) => person.cagr_pct !== null)
    .sort((a, b) => b.cagr_pct - a.cagr_pct || a.name.localeCompare(b.name));
  paintThree(ranked, persons.length);
  paintVerdict(persons);
  paintRoom(all);
  paintExample(ranked[0] || null);
  paintFine(all);
}
function renderSoon() {
  cancelAnimationFrame(queued);
  clearTimeout(renderSoon.timer);
  queued = requestAnimationFrame(render);
  renderSoon.timer = setTimeout(render, 300); // still redraws if animation frames are paused
}

function setLive(text, on = true) {
  setText($('[data-live-text]'), text);
  $('[data-live]').dataset.live = on ? 'on' : 'off';
}
function showState(text, retry = false) {
  const box = $('[data-state]');
  box.hidden = !text;
  setText($('[data-state-text]'), text || '');
  $('[data-retry]').hidden = !retry;
}

// ---------- data ----------
async function library() {
  try { return await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'); }
  catch (error) { return import('https://esm.sh/@supabase/supabase-js@2'); }
}

async function refresh() {
  const { data, error } = await db.from('people').select('*');
  if (error) throw error;
  people.clear();
  // holdings-only funds have no price: the front page never shows or counts them
  for (const raw of data || []) if (raw.category !== 'fund') people.set(String(raw.id), clean(raw));
  render();
  showState(people.size ? '' : 'The board is being filled in. It will appear here by itself.');
}

// Realtime: every change to the table arrives here and the page redraws from it.
function listen() {
  if (channel) return;
  channel = db.channel('landing-people')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'people' }, (change) => {
      if (change.eventType === 'DELETE') {
        if (change.old && change.old.id !== undefined) people.delete(String(change.old.id));
      } else if (change.new && change.new.id !== undefined && change.new.category !== 'fund') {
        people.set(String(change.new.id), clean(change.new));
      }
      renderSoon();
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') setLive('Live');
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLive('Reconnecting', false);
    });
}

async function start() {
  showState('');
  if (!(cfg && cfg.url && cfg.key)) {
    for (const ghost of document.querySelectorAll('.ghost')) ghost.remove();
    setLive('Offline', false);
    showState('The live numbers are not connected on this copy of the page.');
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
    console.warn('Receipts could not load the live numbers:', error && error.message ? error.message : error);
    for (const ghost of document.querySelectorAll('.ghost')) ghost.remove();
    setLive('Offline', false);
    if (!people.size) showState('The live numbers could not be reached just now.', true);
  }
}

// ---------- page furniture ----------
// the scalloped edge of the portraits: a circle whose radius ripples twelve times (same shape as the board)
(() => {
  const points = [];
  for (let i = 0; i < 180; i += 1) {
    const angle = (i / 180) * Math.PI * 2;
    const radius = 46.2 + 3.8 * Math.cos(12 * angle);
    points.push((50 + radius * Math.sin(angle)).toFixed(1) + '% ' + (50 - radius * Math.cos(angle)).toFixed(1) + '%');
  }
  document.documentElement.style.setProperty('--scallop', 'polygon(' + points.join(',') + ')');
})();

// the two big counts roll up again the first time they scroll into view
if ('IntersectionObserver' in window) {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      seen.unobserve(entry.target);
      if (still()) continue;
      for (const node of entry.target.querySelectorAll('[data-beat], [data-lost]')) {
        if (typeof node._value !== 'number' || !node._format) continue;
        const to = node._value;
        node._value = 0;
        countTo(node, to, node._format);
      }
    }
  }, { threshold: 0.4 });
  const verdict = $('.bento');
  if (verdict) seen.observe(verdict);
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-retry]')) start();
});

// when the tab comes back to the front, make sure the numbers are current
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && db) refresh().catch(() => {});
});

start();
