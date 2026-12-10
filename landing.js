// Receipts landing page.
// Every figure on the page is worked out here from public.people in Supabase. Nothing is typed in by hand:
// if the table cannot be reached the page says so instead of showing numbers.

const $ = (selector, root = document) => root.querySelector(selector);
const cfg = window.RECEIPTS;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = 'cubic-bezier(.38, 1.21, .22, 1)';

const people = new Map(); // id -> row from the table
const threeRows = new Map(); // id -> <li> in the top three
const cheerButtons = new Map(); // id -> <button>
const lastTap = new Map(); // id -> when this screen last cheered that row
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
function money(value, currency) {
  if (value === null) return 'n/a';
  const places = Math.abs(value) < 1 ? 4 : 2;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', minimumFractionDigits: 2, maximumFractionDigits: places }).format(value);
  } catch (error) {
    return value.toFixed(places) + ' ' + (currency || '');
  }
}
const whole = (value) => String(Math.round(value || 0));
const owned = (name) => name + (/s$/i.test(name) ? '’' : '’s');
function clean(raw) {
  return { ...raw, id: String(raw.id), week_pct: num(raw.week_pct), cagr_pct: num(raw.cagr_pct), market_cagr_pct: num(raw.market_cagr_pct),
    start_price: num(raw.start_price), last_price: num(raw.last_price), cheers: num(raw.cheers) || 0 };
}
function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }

// A number that counts to its new value instead of jumping.
function countTo(node, to, format, length = 800) {
  if (!node) return;
  cancelAnimationFrame(node._frame);
  const from = typeof node._value === 'number' ? node._value : 0;
  node._value = to;
  node._format = format;
  clearTimeout(node._settle);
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
function faces(box, group) {
  if (!box) return;
  const signature = group.map((person) => person.id + (person.photo_url || '')).join('|');
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature;
  box.textContent = '';
  for (const person of group) {
    const face = document.createElement('span');
    face.className = 'face';
    face.title = person.name;
    face.setAttribute('role', 'img');
    face.setAttribute('aria-label', person.name);
    portrait(face, person);
    box.append(face);
  }
}

// ---------- 1. the top three ----------
function makeRow() {
  const li = document.createElement('li');
  li.className = 'row';
  li.innerHTML = '<span class="rk" data-b="rank"></span><span class="ph"></span>'
    + '<span class="nm"><b data-b="name"></b><span data-b="role"></span></span>'
    + '<span class="wkbox"><small>1 week</small><span class="wk" data-b="week"></span></span>'
    + '<span class="cgbox"><small>a year, all-time</small><b class="cg" data-b="cagr"></b></span>'
    + '<span class="du"><span class="track"><i class="fill"></i><i class="mk"></i></span>'
    + '<span class="vs"><i></i><span>S&amp;P 500, same years</span><b data-b="market"></b></span></span>';
  return li;
}

function paintThree(ranked, howMany) {
  const list = $('[data-three]');
  const top = ranked.slice(0, 3);
  const before = new Map([...list.children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
  for (const ghost of list.querySelectorAll('.ghost')) ghost.remove();
  for (const [id, li] of threeRows) if (!top.some((person) => person.id === id)) { li.remove(); threeRows.delete(id); }

  // one scale for all three bars, so the bars and the market ticks can be compared across the cards
  const scale = Math.max(1, ...top.map((person) => Math.max(person.cagr_pct || 0, person.market_cagr_pct || 0)));
  const share = (value) => Math.max(0, Math.min(100, ((value || 0) / scale) * 100)).toFixed(1) + '%';

  const wanted = top.map((person, index) => {
    let li = threeRows.get(person.id);
    const fresh = !li;
    if (fresh) { li = makeRow(); li.dataset.id = person.id; threeRows.set(person.id, li); }
    setText($('[data-b="rank"]', li), String(index + 1));
    setText($('[data-b="name"]', li), person.name || '');
    setText($('[data-b="role"]', li), person.role || '');
    portrait($('.ph', li), person);
    const week = $('[data-b="week"]', li);
    week.dataset.dir = dir(person.week_pct);
    countTo(week, person.week_pct, (value) => pct(value));
    countTo($('[data-b="cagr"]', li), person.cagr_pct, (value) => pct(value));
    countTo($('[data-b="market"]', li), person.market_cagr_pct, (value) => pct(value));
    const duel = $('.du', li);
    duel.hidden = person.market_cagr_pct === null;
    const setBars = () => { duel.style.setProperty('--me', share(person.cagr_pct)); duel.style.setProperty('--mk', share(person.market_cagr_pct)); };
    if (fresh && !still()) setTimeout(setBars, 260 + index * 90); else setBars();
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
  const edge = (person) => person.cagr_pct - person.market_cagr_pct;
  const beat = judged.filter((person) => edge(person) > 0).sort((a, b) => edge(b) - edge(a));
  const lost = judged.filter((person) => edge(person) < 0).sort((a, b) => edge(a) - edge(b));
  countTo($('[data-beat]'), beat.length, whole);
  countTo($('[data-lost]'), lost.length, whole);
  setText($('[data-total]'), String(judged.length));
  faces($('[data-beat-faces]'), beat);
  faces($('[data-lost-faces]'), lost);

  const moved = persons.filter((person) => person.week_pct !== null).sort((a, b) => b.week_pct - a.week_pct);
  const riser = moved[0] || null;
  const faller = moved[moved.length - 1] || null;
  mover($('[data-riser]'), riser, riser && riser.week_pct > 0 ? 'This week’s biggest riser' : 'Held up best this week');
  mover($('[data-faller]'), faller, faller && faller.week_pct < 0 ? 'This week’s biggest faller' : 'This week’s smallest gain');
}
function mover(tile, person, label) {
  if (!tile) return;
  tile.hidden = !person;
  if (!person) return;
  setText($('[data-mover-label]', tile), label);
  setText($('[data-mover-name]', tile), person.name || '');
  setText($('[data-mover-role]', tile), person.role || '');
  portrait($('[data-mover-face]', tile), person);
  const chip = $('[data-mover-pct]', tile);
  chip.dataset.dir = dir(person.week_pct);
  countTo(chip, person.week_pct, (value) => pct(value));
}

// ---------- 3. how to read it, with the leader's real row ----------
function paintGuide(person) {
  if (!person || !$('[data-ex-week]')) return;
  const what = person.role || person.name;
  const whose = person.role ? owned(person.name) + ' ' + person.role : person.name;

  const week = $('[data-ex-week]');
  week.dataset.dir = dir(person.week_pct);
  countTo(week, person.week_pct, (value) => pct(value));
  if (person.week_pct !== null && person.last_price !== null) {
    const size = Math.abs(person.week_pct).toFixed(1) + '%';
    const moved = person.week_pct > 0 ? 'up ' + size + ' on' : person.week_pct < 0 ? 'down ' + size + ' on' : 'level with';
    setText($('[data-ex-week-text]'), whose + ' closed at ' + money(person.last_price, person.currency) + ' on ' + day(person.price_date) + ', ' + moved + ' five trading days earlier.');
  }

  countTo($('[data-ex-cagr]'), person.cagr_pct, (value) => pct(value));
  if (person.start_price !== null && person.last_price !== null) {
    setText($('[data-ex-cagr-text]'), what + ' went from ' + money(person.start_price, person.currency) + ' to ' + money(person.last_price, person.currency)
      + (person.since_label ? ' ' + person.since_label : '') + '. Spread evenly, that is ' + pct(person.cagr_pct) + ' a year.');
  }

  countTo($('[data-ex-market]'), person.market_cagr_pct, (value) => pct(value));
  if (person.market_cagr_pct !== null && person.cagr_pct !== null) {
    const gap = person.cagr_pct - person.market_cagr_pct;
    const side = gap > 0 ? ' sits above the line: the market was beaten.' : gap < 0 ? ' sits below the line: an index fund did better.' : ' sits exactly on the line.';
    setText($('[data-ex-market-text]'), 'Over ' + owned(person.name) + ' same years the S&P 500 grew ' + pct(person.market_cagr_pct) + ' a year. ' + person.name + side);
  }
}

// ---------- 4. cheers ----------
function paintCheers(order) {
  const box = $('[data-names]');
  if (!box) return;
  const total = order.reduce((sum, person) => sum + person.cheers, 0);
  const most = order.reduce((max, person) => Math.max(max, person.cheers), 0);
  const leaders = most > 0 ? order.filter((person) => person.cheers === most) : [];

  for (const [id, button] of cheerButtons) if (!people.has(id)) { button.remove(); cheerButtons.delete(id); }
  const wanted = order.map((person) => {
    let button = cheerButtons.get(person.id);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.dataset.cheer = person.id;
      button.innerHTML = '<span class="face"></span><span class="nm"></span><span class="ct"></span>';
      cheerButtons.set(person.id, button);
    }
    portrait($('.face', button), person);
    setText($('.nm', button), person.name || '');
    const count = $('.ct', button);
    const was = count.textContent;
    setText(count, String(person.cheers));
    if (was !== '' && was !== count.textContent && !still()) {
      count.animate([{ transform: 'scale(1.5)' }, { transform: 'none' }], { duration: 420, easing: SPRING });
    }
    button.dataset.top = String(leaders.includes(person));
    button.setAttribute('aria-label', 'Cheer for ' + person.name + '. ' + person.cheers + (person.cheers === 1 ? ' cheer' : ' cheers') + ' so far.');
    return button;
  });
  const current = [...box.children];
  if (wanted.length !== current.length || wanted.some((button, index) => button !== current[index])) box.append(...wanted);

  countTo($('[data-cheers]'), total, whole, 420);
  const chip = $('[data-cheers-chip]');
  const chipText = total + (total === 1 ? ' cheer' : ' cheers');
  if (chip && chip.textContent !== chipText) {
    const had = chip.textContent !== '';
    chip.textContent = chipText;
    chip.hidden = false;
    if (had && !still()) chip.animate([{ transform: 'scale(1.2)' }, { transform: 'none' }], { duration: 420, easing: SPRING });
  }
  setText($('[data-cheers-word]'), total === 1 ? 'cheer so far' : 'cheers so far');

  const pick = $('[data-pick]');
  const key = leaders.map((person) => person.id).join('|');
  const changed = pick.dataset.key !== undefined && pick.dataset.key !== key;
  pick.dataset.key = key;
  const tally = most + (most === 1 ? ' cheer' : ' cheers');
  // one clear pick gets the big portrait; a tie shows everyone who is level
  $('[data-pick-face]').hidden = leaders.length > 1;
  $('[data-pick-faces]').hidden = leaders.length < 2;
  faces($('[data-pick-faces]'), leaders.length > 1 ? leaders.slice(0, 4) : []);
  if (!leaders.length) {
    portrait($('[data-pick-face]'), null);
    setText($('[data-pick-name]'), 'Nobody yet');
    setText($('[data-pick-sub]'), 'Be the first to cheer.');
  } else if (leaders.length === 1) {
    portrait($('[data-pick-face]'), leaders[0]);
    setText($('[data-pick-name]'), leaders[0].name);
    setText($('[data-pick-sub]'), (leaders[0].role ? leaders[0].role + ', ' : '') + tally);
  } else {
    setText($('[data-pick-name]'), leaders.length === 2 ? leaders[0].name + ' and ' + leaders[1].name : 'A ' + leaders.length + '-way tie');
    setText($('[data-pick-sub]'), 'Tied on ' + tally + ' each');
  }
  if (changed && !still()) pick.animate([{ transform: 'scale(.94)' }, { transform: 'none' }], { duration: 520, easing: SPRING });
}

async function cheer(id, button) {
  if (!db || !people.has(id)) return;
  lastTap.set(id, Date.now());
  if (!still()) {
    const plus = document.createElement('span');
    plus.className = 'plus';
    plus.textContent = '+1';
    plus.setAttribute('aria-hidden', 'true');
    button.append(plus);
    plus.animate([{ opacity: 1, transform: 'translateY(0) scale(.8)' }, { opacity: 0, transform: 'translateY(-34px) scale(1.3)' }], { duration: 700, easing: 'cubic-bezier(.2, .8, .2, 1)' })
      .finished.then(() => plus.remove(), () => plus.remove());
  }
  try {
    const { data, error } = await db.rpc('cheer', { person_id: id });
    if (error) throw error;
    const person = people.get(id);
    if (person && typeof data === 'number') { person.cheers = Math.max(person.cheers, data); renderSoon(); }
  } catch (error) {
    console.warn('Receipts could not count that cheer:', error && error.message ? error.message : error);
  }
}

// ---------- 6. small print ----------
function paintFine(all) {
  const dates = all.map((person) => person.price_date).filter(Boolean).sort();
  const latest = dates.length ? day(dates[dates.length - 1]) : '';
  setText($('[data-asof]'), latest ? 'Prices to ' + latest : '');
  setText($('[data-fine-date]'), latest ? ', to ' + latest : '');
  const credited = all.filter((person) => person.photo_url && person.credit);
  const credits = $('[data-credits]');
  if (!credits) return;
  credits.hidden = !credited.length;
  setText(credits, 'Photos: ' + credited.map((person) => person.name + ' (' + person.credit + ')').join('; ') + '.');
}

// ---------- drawing everything from the rows ----------
function render() {
  const all = [...people.values()];
  const persons = all.filter((person) => person.kind !== 'benchmark');
  const byGrowth = (a, b) => {
    if (a.cagr_pct === null && b.cagr_pct === null) return a.name.localeCompare(b.name);
    if (a.cagr_pct === null) return 1;
    if (b.cagr_pct === null) return -1;
    return b.cagr_pct - a.cagr_pct || a.name.localeCompare(b.name);
  };
  const ranked = [...persons].sort(byGrowth);
  paintThree(ranked.filter((person) => person.cagr_pct !== null), persons.length);
  paintVerdict(persons);
  paintGuide(ranked[0] && ranked[0].cagr_pct !== null ? ranked[0] : null);
  paintCheers([...ranked, ...all.filter((person) => person.kind === 'benchmark')]);
  paintFine(all);
}
function renderSoon() {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(render);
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
  for (const raw of data || []) people.set(String(raw.id), clean(raw));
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
      } else if (change.new && change.new.id !== undefined) {
        const next = clean(change.new);
        const had = people.get(next.id);
        // changes can arrive out of order while this screen is cheering; a count never goes backwards mid-tap
        if (had && Date.now() - (lastTap.get(next.id) || 0) < 4000) next.cheers = Math.max(had.cheers, next.cheers);
        people.set(next.id, next);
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
// the scalloped edge of the leader's portrait: a circle whose radius ripples twelve times (same shape as the board)
(() => {
  const points = [];
  for (let i = 0; i < 180; i += 1) {
    const angle = (i / 180) * Math.PI * 2;
    const radius = 46.2 + 3.8 * Math.cos(12 * angle);
    points.push((50 + radius * Math.sin(angle)).toFixed(1) + '% ' + (50 - radius * Math.cos(angle)).toFixed(1) + '%');
  }
  document.documentElement.style.setProperty('--scallop', 'polygon(' + points.join(',') + ')');
})();

// figures further down the page count up again the first time they scroll into view
if ('IntersectionObserver' in window) {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      seen.unobserve(entry.target);
      if (still()) continue;
      for (const node of entry.target.querySelectorAll('[data-beat], [data-lost], [data-cheers], [data-mover-pct], [data-ex-week], [data-ex-cagr], [data-ex-market]')) {
        if (typeof node._value !== 'number' || !node._format) continue;
        const to = node._value;
        node._value = 0;
        countTo(node, to, node._format);
      }
    }
  }, { threshold: 0.3 });
  for (const section of document.querySelectorAll('.sec')) seen.observe(section);
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-cheer]');
  if (button) cheer(button.dataset.cheer, button);
  if (event.target.closest('[data-retry]')) start();
});

// when the tab comes back to the front, make sure the numbers are current
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && db) refresh().catch(() => {});
});

start();
