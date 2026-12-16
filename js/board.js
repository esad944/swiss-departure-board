// Loading the departures of a board and drawing it

// ---------- Settings ----------
const NIGHT_START = 21, NIGHT_END = 6;   // hours during which the color style is dark
const MAX_COUNTDOWN = 60;        // minutes; later departures show the time instead of a countdown
const MIN_DELAY_SHOWN = 3;       // minutes; smaller delays are only included in the countdown
const STALE_AFTER = 3;           // minutes without fresh data before a warning is shown
const LOOKBACK = 15 * MINUTE;    // also request past departures, so delayed ones stay on the board
const LIVE_AHEAD = HOUR;         // every minute, request at least the departures of the next hour
const DELAYS_AHEAD = 3 * HOUR;   // late in the evening the API attaches today's delays to tomorrow's trains
const PLAN_AHEAD = 14 * HOUR;    // how far to look for the next departures of rarely served rows
const PLAN_MAX_AGE = HOUR;
const FRESH = MINUTE / 2;         // do not request a stop again within this time
const FIRST_LIMIT = 60;          // departures per request, raised for busy stops
const DISPLAY_WIDTH = 800, DISPLAY_HEIGHT = 480;

// ---------- Time ----------
const params = new URLSearchParams(location.search);
const timeParam = new Date(params.get('time') || NaN);   // ?time=2026-12-16T21:00 shows the board at another point in time
const timeOffset = isNaN(timeParam) ? 0 : timeParam - Date.now();
const now = () => Date.now() + timeOffset;
const toMinutes = t => Math.floor(t / MINUTE);
const minutesUntil = t => toMinutes(t) - toMinutes(now());
const formatTime = t => new Date(t).toLocaleTimeString(LOCALE, { ...ZONE, hour: '2-digit', minute: '2-digit' });
const formatDate = t => new Date(t).toLocaleDateString(LOCALE, { ...ZONE, weekday: 'long', day: 'numeric', month: 'long' });

// ---------- Data ----------
let config = emptyConfig();
const live = {};   // stop id -> { departures, until, limit, loadedAt }: near departures with delays, loaded every minute
const plan = {};   // stop id -> { departures, until, loadedAt }: later departures, loaded once an hour if a row needs them

const usedStops = () => config.stops.filter(stop => stop.rows.length);

async function loadStop(stop) {
  await loadLive(stop.id);
  if (isRowMissing(stop, live[stop.id].departures)) await loadPlan(stop);
}

async function loadLive(stopId) {
  if (live[stopId] && now() - live[stopId].loadedAt < FRESH) return;
  let limit = live[stopId]?.limit ?? FIRST_LIMIT;
  for (;;) {
    const departures = await fetchDepartures(stopId, now() - LOOKBACK, limit);
    const until = departures.at(-1)?.planned ?? now();
    if (until < now() + LIVE_AHEAD && departures.length >= limit && limit < MAX_LIMIT) {
      limit = Math.min(limit * 2, MAX_LIMIT);
      continue;
    }
    live[stopId] = { departures, until, limit, loadedAt: now() };
    return;
  }
}

async function loadPlan(stop) {
  const { until } = live[stop.id];
  if (!plan[stop.id] || now() - plan[stop.id].loadedAt > PLAN_MAX_AGE) {
    plan[stop.id] = { departures: [], until, loadedAt: now() };
  }
  const later = plan[stop.id];
  while (later.until < now() + PLAN_AHEAD && isRowMissing(stop, departuresAt(stop.id))) {
    const page = await fetchDepartures(stop.id, later.until, 300);
    later.departures.push(...page);
    const last = page.at(-1)?.planned ?? 0;
    later.until = last > later.until ? last : Infinity;   // Infinity: there is nothing later
  }
}

// Every row shows two departures that really run
const isRowMissing = (stop, departures) =>
  stop.rows.some(row => upcoming(row, departures).filter(d => !d.cancelled).length < 2);

function departuresAt(stopId) {
  const near = live[stopId];
  if (!near) return [];
  const later = (plan[stopId]?.departures || []).filter(d => d.planned >= near.until);
  // Consecutive requests overlap by a minute. The first of two equal entries wins, so live data comes first.
  const known = new Map();
  for (const d of [...near.departures, ...later]) {
    const key = [d.planned, d.line, d.destination, d.next[0]].join('|');
    if (!known.has(key)) known.set(key, d);
  }
  return [...known.values()];
}

// The next departures of a row. The classic board shows planned times and sorts by them, the others by expected times.
function upcoming(row, departures, disruption) {
  const matching = departures.filter(d => row.lines.includes(d.line) && overlaps(row.towards, d.next));
  // A disruption affects the first departure that has not left yet
  const affected = disruption && matching.find(d => minutesUntil(d.planned + (disruption.delay ?? 0) * MINUTE) >= 0);
  return matching
    .map(d => {
      const real = d === affected ? { ...d, ...disruption } : d;
      const delay = !real.cancelled && d.planned - now() < DELAYS_AHEAD ? real.delay : 0;
      return { ...real, delay, expected: d.planned + delay * MINUTE };
    })
    .filter(d => minutesUntil(d.expected) >= 0)
    .sort((a, b) => config.style === 'classic' ? a.planned - b.planned : a.expected - b.expected);
}

// ?simulate: made-up disruptions, repeated every four rows
const SIMULATED_DISRUPTIONS = [{ delay: 4 }, { cancelled: true }, null, { delay: 12 }];
let simulationActive = false;

// The content of the board. "next" may be cancelled and is then shown as such, "following" always really runs.
function boardContent() {
  let rowIndex = 0;
  return usedStops().map(stop => {
    const departures = departuresAt(stop.id);
    return {
      stop,
      entries: stop.rows.map(row => {
        const disruption = simulationActive && SIMULATED_DISRUPTIONS[rowIndex++ % SIMULATED_DISRUPTIONS.length];
        const [next, ...others] = upcoming(row, departures, disruption);
        return { row, next, following: others.find(d => !d.cancelled) };
      }),
    };
  });
}

// ---------- Texts of a row ----------
const lineText = ({ row, next }) => next?.line ?? row.lines[0];

const plainName = name => name.replace(', ', ' ');   // "Bern, Zytglogge" becomes "Bern Zytglogge"

// "Winterthur, Töss" becomes "Töss" next to another name in Winterthur, and "Winterthur Töss" elsewhere
function shortName(name, otherName) {
  const town = otherName.split(',')[0];
  return plainName(name.startsWith(town + ', ') ? name.slice(town.length + 2) : name);
}

const destinationText = ({ row, next }, stop) => shortName(next?.destination ?? row.label, stop.name);

// Only stops the next departure really calls at
function viaText({ row, next }, stop) {
  const stops = row.via.filter(v => v.name !== next?.destination && next?.calls.some(c => c.id === v.id));
  const names = stops.map(v => v.name.split(',')[0] === next.destination.split(',')[0] ? shortName(v.name, next.destination) : shortName(v.name, stop.name));
  return names.length ? TEXT.via(names) : '';
}

const WHITE = '#ffffff', BLACK = '#000000';
function lineColor({ row, next }) {
  if (row.color) return row.color;
  const line = lineText({ row, next });
  if (/^(N|SN|M\d\d)/.test(line)) return BLACK;                 // night lines
  if (/^S\d*$/.test(line)) return '#003399';
  return row.rail ? '#c8102e' : '#3b4351';
}

function readableOn(background) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  return r * .299 + g * .587 + b * .114 > 150 ? BLACK : WHITE;
}

// ---------- Rendering: e-ink and color ----------
function el(className, text) {
  const element = document.createElement('span');
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderTime(className, departure) {
  const cell = el(className);
  if (!departure) {
    cell.textContent = '–';
  } else if (departure.cancelled) {
    cell.append(el('struck', formatTime(departure.planned)), el('cancelled', TEXT.cancelledLabel));
  } else {
    const minutes = minutesUntil(departure.expected);
    const countdown = minutes <= MAX_COUNTDOWN;
    if (departure.delay >= MIN_DELAY_SHOWN) cell.append(el(countdown ? 'delay' : 'delay clock-delay', '+' + departure.delay));
    cell.append(countdown ? minutes + "'" : formatTime(departure.expected));
  }
  return cell;
}

function renderRow(entry, stop) {
  const line = el('line', lineText(entry));
  const color = lineColor(entry);
  line.style.setProperty('--line-background', color);
  line.style.setProperty('--line-text', readableOn(color));

  const destination = el('destination');
  destination.append(el('name', destinationText(entry, stop)));
  const via = viaText(entry, stop);
  if (via) destination.append(el('via', via));

  const element = el('row');
  element.append(line, destination, renderTime('time-next', entry.next), renderTime('time-following', entry.following));
  return element;
}

function renderModern() {
  document.getElementById('clock').textContent = formatTime(now());
  document.getElementById('board').replaceChildren(...boardContent().flatMap(({ stop, entries }) => {
    const heading = document.createElement('h2');
    heading.textContent = stop.title || stop.name;
    return [heading, ...entries.map(entry => renderRow(entry, stop))];
  }));
}

// ---------- Rendering: classic split-flap board ----------
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// The content of a flap is a list of text parts: [[className, text], ...]
const plain = text => text === '' ? [] : [['', String(text)]];

function createLeaf(className, parts) {
  const leaf = el('leaf ' + className);
  leaf.append(...parts.map(([partClass, text]) => el(partClass, text)));
  return leaf;
}

function createFlap(className = '') {
  const flap = el('flap ' + className);
  flap.parts = [];
  flap.append(createLeaf('', []));
  return flap;
}

// Flips a flap to new content, but only if the content has changed
function setFlap(flap, parts, wait = 0) {
  const previous = flap.parts;
  if (JSON.stringify(previous) === JSON.stringify(parts)) return;
  flap.parts = parts;
  if (reducedMotion.matches) { flap.replaceChildren(createLeaf('', parts)); return; }
  const landing = createLeaf('landing', parts);
  flap.style.setProperty('--wait', wait + 'ms');
  flap.replaceChildren(createLeaf('upper', parts), createLeaf('lower', previous), createLeaf('falling', previous), landing);
  landing.addEventListener('animationend', () => { if (flap.parts === parts) flap.replaceChildren(createLeaf('', parts)); });
}

// Hours and minutes are two separate flaps
function createTimePair(className = '') {
  const pair = el('time-pair ' + className);
  pair.append(createFlap(), el('colon', ':'), createFlap());
  return pair;
}

function setTimePair(pair, t, wait) {
  const [hours, minutes] = t ? formatTime(t).split(':') : ['', ''];
  const [hourFlap, colon, minuteFlap] = pair.children;
  setFlap(hourFlap, plain(hours), wait);
  setFlap(minuteFlap, plain(minutes), wait + 40);
  colon.style.visibility = t ? '' : 'hidden';
}

let classicSlots = null, classicClock;   // flaps stay in place and only change their content
function buildClassic() {
  const columns = el('columns');
  columns.append(...TEXT.columns.map(label => el('', label)));

  classicSlots = [];
  const elements = usedStops().flatMap(stop => {
    const hasPlatforms = stop.rows.some(row => row.rail);
    const heading = document.createElement('h2');
    heading.append(el('name', stop.title || stop.name));
    if (hasPlatforms) heading.append(el('platform', TEXT.platform));

    const slots = stop.rows.map(() => ({
      next: createTimePair(),
      following: createTimePair('secondary'),
      line: createFlap('number'),
      target: createFlap('target'),
      ...(hasPlatforms && { platform: createFlap() }),
    }));
    classicSlots.push(slots);

    return [heading, ...slots.map(slot => {
      const element = el(hasPlatforms ? 'row' : 'row wide');
      element.append(...Object.values(slot));
      return element;
    })];
  });
  document.getElementById('board').replaceChildren(...(elements.length ? [columns, ...elements] : []));
  classicClock = createTimePair();
  document.getElementById('clock').replaceChildren(classicClock);
}

// Like at the station: planned times plus a notice such as "ca. 4 Min. später"
function renderClassic() {
  if (!classicSlots) buildClassic();
  setTimePair(classicClock, now(), 0);

  // Below each heading rows are sorted by planned departure, rows without any departure come last
  const plannedOrLast = ({ next }) => next?.planned ?? Number.MAX_VALUE;
  let position = 0;
  boardContent().forEach(({ stop, entries }, i) => {
    entries.sort((a, b) => plannedOrLast(a) - plannedOrLast(b)).forEach((entry, j) => {
      const { next, following } = entry;
      const slot = classicSlots[i][j];
      const wait = position++ * 45;   // ms, so the board flips from top to bottom
      const notice = delayNotice(next);
      const via = notice || next?.cancelled ? '' : viaText(entry, stop);
      const target = [['', destinationText(entry, stop)]];
      if (via) target.push(['route', via]);
      if (notice) target.push(['notice', notice]);
      if (next?.cancelled) target.push(['cancelled', TEXT.cancelledNotice]);

      setTimePair(slot.next, next?.planned, wait);
      setTimePair(slot.following, following?.planned, wait);
      setFlap(slot.line, plain(lineText(entry)), wait);
      setFlap(slot.target, target, wait);
      if (slot.platform) setFlap(slot.platform, platformParts(next), wait);
    });
  });
}

// Platforms can include sectors, such as "12A-C"
function platformParts(departure) {
  if (!departure?.rail || departure.cancelled) return [];
  return departure.platform.length > 3 ? [['sector', departure.platform]] : plain(departure.platform);
}

// Small delays are only mentioned once the planned time has passed, otherwise the row would look outdated
function delayNotice(departure) {
  if (!departure || departure.cancelled) return '';
  const overdue = departure.delay > 0 && minutesUntil(departure.planned) < 0;
  return departure.delay >= MIN_DELAY_SHOWN || overdue ? TEXT.delayNotice(departure.delay) : '';
}

// ---------- Rendering: common ----------
function statusText() {
  const stops = usedStops();
  if (!stops.length) return '';
  const loaded = stops.map(stop => live[stop.id]?.loadedAt ?? 0);
  if (loading && (waking || loaded.includes(0))) return TEXT.loading;
  const oldest = Math.min(...loaded);
  if (-minutesUntil(oldest) >= STALE_AFTER) return oldest ? TEXT.offlineSince(formatTime(oldest)) : TEXT.offline;
  return simulationActive ? TEXT.simulation : '';
}

// The e-ink layout has a fixed size. Few rows are drawn larger, too many make the board taller than the display.
const HEADING_HEIGHT = 20, ROW_HEIGHT = 32, LARGE_HEADING_HEIGHT = 30, LARGE_ROW_HEIGHT = 56, BOARD_HEIGHT = 432;
function layoutOf(stops) {
  const rows = stops.reduce((sum, stop) => sum + stop.rows.length, 0);
  if (stops.length * LARGE_HEADING_HEIGHT + rows * LARGE_ROW_HEIGHT <= BOARD_HEIGHT) return 'large';
  return stops.length * HEADING_HEIGHT + rows * ROW_HEIGHT <= BOARD_HEIGHT ? 'compact' : 'tall';
}

function render() {
  const { style } = config;
  const hour = parseInt(formatTime(now()), 10);
  const display = document.getElementById('display');
  display.className = [style, hour >= NIGHT_START || hour < NIGHT_END ? 'night' : '', layoutOf(usedStops())].join(' ');
  document.body.dataset.style = style === 'color' && display.classList.contains('night') ? 'color-night' : style;
  document.getElementById('title').textContent = style === 'classic' ? TEXT.title : '';
  document.getElementById('date').textContent = formatDate(now());
  document.getElementById('status').textContent = statusText();
  document.getElementById('empty').hidden = usedStops().length > 0;

  if (style === 'classic') renderClassic(); else renderModern();
  fitDisplay();
}

// Call after every change of the configuration
function showConfig(newConfig) {
  config = newConfig;
  classicSlots = null;
  if (config.style !== 'classic') document.getElementById('clock').replaceChildren();
  refresh();
}

// ---------- Refresh: once a minute, right when the minute changes ----------
let loading = false, waking = false;
let timer, round = 0;
async function refresh() {
  clearTimeout(timer);
  if (document.hidden) return;   // no requests while covered, the visibilitychange event continues
  const thisRound = ++round;
  loading = true;
  render();
  timer = setTimeout(refresh, MINUTE - now() % MINUTE + 50);

  await Promise.all(usedStops().map(stop => loadStop(stop)
    .catch(error => console.warn('Request failed', stop.name, error))
    .then(() => thisRound === round && render())));
  if (thisRound !== round) return;
  loading = waking = false;
  render();
  // Show the real times first, so the simulated disruptions can be seen coming in
  if (params.has('simulate') && !simulationActive) setTimeout(() => { simulationActive = true; render(); }, 2500);
}

// Reloads right away after a break: the window was covered or the computer asleep
document.addEventListener('visibilitychange', () => { waking = true; refresh(); });

// ---------- Size ----------
// The board is always laid out 800 pixels wide and then scaled to the available space
function fitDisplay() {
  const display = document.getElementById('display'), stage = document.getElementById('stage'), frame = document.getElementById('frame');
  const isBoard = document.body.dataset.view === 'board';
  const scale = isBoard
    ? Math.min(stage.clientWidth / DISPLAY_WIDTH, params.has('widget') ? Infinity : stage.clientHeight / display.offsetHeight)
    : Math.min(1, stage.clientWidth / DISPLAY_WIDTH);
  display.style.transform = `scale(${scale})`;
  frame.style.width = DISPLAY_WIDTH * scale + 'px';
  frame.style.height = display.offsetHeight * scale + 'px';
}
addEventListener('resize', fitDisplay);
