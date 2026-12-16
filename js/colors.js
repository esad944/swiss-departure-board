// Official colors of the lines.
//
// Trains look like the pictograms of SBB (icons.app.sbb.ch), which are the same all over Switzerland.
// S-Bahn lines have the colors of their network map instead, see sbahn.js.
// Trams and buses have the colors of their local operator. The timetable API does not know them, search.ch does.

const SBB_RED = '#eb0000', SBB_YELLOW = '#ffde15', WHITE = '#ffffff', BLACK = '#000000', NEUTRAL = '#3b4351';
const LONG_DISTANCE = ['IC', 'ICE', 'ICN', 'EC', 'IR', 'RJ', 'RJX', 'TGV', 'EN', 'NJ', 'PE', 'VAE', 'EXT'];

function trainColors(line) {
  const category = line.match(/^[A-Z]*/)[0];
  if (LONG_DISTANCE.includes(category)) return { background: SBB_RED, text: WHITE };
  if (category === 'RE') return { background: WHITE, text: SBB_RED, border: SBB_RED };
  if (category === 'SN') return { background: BLACK, text: SBB_YELLOW };
  return { background: WHITE, text: BLACK, border: BLACK };   // other regional trains
}

const sBahnLines = new Map();   // 'S1' -> [{ color, stations }], one for each region
for (const network of Object.values(S_BAHN)) {
  for (const [line, [color, stations]] of Object.entries(network)) {
    const ids = stations.split(' ').map(id => String(8500000 + Number(id)));
    sBahnLines.set(line, [...sBahnLines.get(line) ?? [], { color, stations: new Set(ids) }]);
  }
}

// The maps print white text on nearly all colors. Very light ones get black text here, to be readable from a distance.
function sBahnColors(line, stops) {
  const color = sBahnLines.get(line)?.find(({ stations }) => stops.some(id => stations.has(id)))?.color;
  return color && { background: color, text: brightness(color) > 180 ? BLACK : WHITE };
}

// A color chosen by the user comes first. "row" can also be a direction of findLines().
function lineColors(line, row, stopId) {
  if (row.color) return { background: row.color, text: readableOn(row.color) };
  if (row.rail) return sBahnColors(line, [stopId, ...row.towards]) ?? trainColors(line);
  return localColors[stopId]?.lines[line] ?? { background: /^(N|M\d\d)/.test(line) ? BLACK : NEUTRAL, text: WHITE };
}

function brightness(color) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return r * .299 + g * .587 + b * .114;   // 0 to 255
}

const readableOn = background => brightness(background) > 150 ? BLACK : WHITE;

function paintLine(element, { background, text, border }) {
  element.style.setProperty('--line-background', background);
  element.style.setProperty('--line-text', text);
  if (border) element.style.setProperty('--line-border', border);
  return element;
}

// ---------- Trams and buses: loaded from search.ch once a week per stop and kept in the browser ----------
const COLORS_API = 'https://search.ch/fahrplan/api/stationboard.json';
const COLORS_KEY = 'departure-board-colors';
const COLORS_MAX_AGE = 7 * 24 * HOUR;
const COLORS_DEPARTURES = 300;        // enough to see every line of a busy stop

const localColors = loadLocalColors();   // stop id -> { loadedAt, lines: { '9': { background, text, border } } }
const colorsRequested = {};              // stop id -> time of the last request, so that a failed one is not repeated every minute

function loadLocalColors() {
  try {
    return JSON.parse(localStorage.getItem(COLORS_KEY)) ?? {};
  } catch {
    return {};
  }
}

// Colors look like "fed801~000~1" (background, text, border), and "~~" if there are none
function parseColors(value) {
  const [background, text] = String(value).split('~').map(color =>
    /^[0-9a-f]{3}$/i.test(color) ? '#' + color.replace(/./g, '$&$&') : /^[0-9a-f]{6}$/i.test(color) ? '#' + color : '');
  return background && { background, text: text || readableOn(background), ...(background.toLowerCase() === WHITE && { border: BLACK }) };
}

// Returns true if there are new colors to show
async function loadColors(stopId) {
  const isRecent = (time, maxAge) => Date.now() - (time ?? 0) < maxAge;
  if (isRecent(localColors[stopId]?.loadedAt, COLORS_MAX_AGE) || isRecent(colorsRequested[stopId], HOUR)) return false;
  colorsRequested[stopId] = Date.now();
  try {
    const query = new URLSearchParams({ stop: stopId, limit: COLORS_DEPARTURES, transportation_types: 'tram,bus,ship,cableway' });
    const response = await fetch(`${COLORS_API}?${query}`, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const lines = {};
    for (const departure of (await response.json()).connections ?? []) {
      const colors = parseColors(departure.color);
      if (colors) lines[lineName(departure['*G'] ?? '', departure['*L'] ?? '')] = colors;
    }
    localColors[stopId] = { loadedAt: Date.now(), lines };
  } catch (error) {
    console.warn('Line colors not available', stopId, error);   // the board works without them
    return false;
  }
  try {
    localStorage.setItem(COLORS_KEY, JSON.stringify(localColors));
  } catch { /* loaded again next time */ }
  return true;
}
