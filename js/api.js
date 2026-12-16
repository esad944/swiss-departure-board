// Timetable data from https://transport.opendata.ch

const API = 'https://transport.opendata.ch/v1/';
const MAX_LIMIT = 400;           // the API rejects much larger requests
const NEAR_STOPS = 4;            // number of next stops that identify the direction of a departure

const MINUTE = 60000, HOUR = 60 * MINUTE;
const ZONE = { timeZone: 'Europe/Zurich' };
const formatForApi = t => new Date(t).toLocaleString('sv-SE', { ...ZONE, dateStyle: 'short', timeStyle: 'short' });   // 2026-12-16 21:00

// Requesting only the needed fields makes the response about eight times smaller
const DEPARTURE_FIELDS = ['category', 'number', 'to', 'cancelled', 'stop/departureTimestamp', 'stop/delay', 'stop/platform',
  'stop/prognosis/platform', 'passList/station/id', 'passList/station/name'];

async function callApi(path, query, fields = '') {
  const response = await fetch(`${API}${path}?${new URLSearchParams(query)}${fields}`, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

async function searchStops(query) {
  const { stations } = await callApi('locations', { query, type: 'station' });
  return stations.filter(s => s.id && s.name).map(({ id, name, icon }) => ({ id, name, type: icon }));
}

// Departures of a stop, sorted by planned time
async function fetchDepartures(stopId, from, limit) {
  const { stationboard } = await callApi('stationboard',
    { id: stopId, limit, showCancelled: 1, datetime: formatForApi(from) },
    DEPARTURE_FIELDS.map(field => '&fields[]=stationboard/' + field).join(''));
  if (!Array.isArray(stationboard)) throw new Error('Unexpected response');
  return stationboard.map(entry => parseDeparture(entry, stopId)).sort((a, b) => a.planned - b.planned);
}

const NUMBER_ONLY = ['B', 'BN', 'T', 'CAR', 'TX'];                              // buses and trams: "7" instead of "B7"
const NOT_RAIL = [...NUMBER_ONLY, 'M', 'BAT', 'FAE', 'FUN', 'GB', 'PB', 'LB', 'CC', 'SL', 'ASC'];   // metro, ships, cableways
const VEHICLES = { T: 'tram', M: 'train', BAT: 'ship', FAE: 'ship', FUN: 'cableway', GB: 'cableway', PB: 'cableway', LB: 'cableway',
  CC: 'cableway', SL: 'cableway', ASC: 'cableway' };

const lineName = (category, number) => NUMBER_ONLY.includes(category) && number ? number : category + number;

function parseDeparture({ category, number, to, cancelled, stop, passList }, stopId) {
  // Extra trains have a train number like 018027 instead of a line
  const lineNumber = /^0\d+$/.test(number) ? '' : number ?? '';

  // The pass list starts with the stop itself. Circular lines return to it, only the way there counts.
  const after = (passList || []).slice(1).map(p => p.station).filter(s => s?.id);
  const back = after.findIndex(s => s.id === stopId);
  const calls = (back < 0 ? after : after.slice(0, back)).map(({ id, name }) => ({ id, name }));

  return {
    line: lineName(category, lineNumber),
    rail: !NOT_RAIL.includes(category),
    vehicle: VEHICLES[category] ?? (NOT_RAIL.includes(category) ? 'bus' : 'train'),
    destination: to,
    calls,
    next: calls.slice(0, NEAR_STOPS).map(s => s.id),
    platform: stop.prognosis?.platform || stop.platform || '',
    cancelled: cancelled === true,
    planned: stop.departureTimestamp * 1000,
    delay: stop.delay || 0,
  };
}

const overlaps = (a, b) => a.some(x => b.includes(x));

// ---------- Which lines serve a stop, and in which directions ----------

// Departures of the same line run in the same direction if they share one of their next stops
function findLines(departures) {
  const lines = new Map();
  for (const departure of departures) {
    if (!departure.next.length) continue;
    const { line, rail, next, calls, destination, night } = departure;
    if (!lines.has(line)) lines.set(line, []);
    const directions = lines.get(line);

    const same = directions.filter(d => overlaps(d.towards, next));
    const merged = {
      line, rail,
      towards: [...new Set([...same.flatMap(d => d.towards), ...next])],
      trips: [...same.flatMap(d => d.trips), { calls, destination, night }],
    };
    lines.set(line, [...directions.filter(d => !same.includes(d)), merged]);
  }

  const byName = (a, b) => a.localeCompare(b, 'de', { numeric: true });
  return [...lines.keys()].sort(byName).flatMap(line => lines.get(line)
    .sort((a, b) => b.trips.length - a.trips.length)
    .map(({ trips, ...direction }) => ({
      ...direction,
      destinations: mostFrequent(trips.map(t => t.destination)),
      calls: uniqueStops(trips.map(t => t.calls).sort((a, b) => b.length - a.length).flat()),
      firstStop: mostFrequent(trips.map(t => t.calls[0].name))[0],
      nightOnly: trips.every(t => t.night),
    })));
}

function mostFrequent(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value);
}

const uniqueStops = stops => [...new Map(stops.map(s => [s.id, s])).values()];

// Day and night lines differ, so look at a working day, a Saturday and the night before Sunday
function sampleWindows() {
  const nextDay = (weekdays, hour, minute = 0) => {
    const date = new Date();
    do date.setDate(date.getDate() + 1); while (!weekdays.includes(date.getDay()));
    return date.setHours(hour, minute, 0, 0);
  };
  return [
    { from: nextDay([2, 3, 4], 6, 30), duration: 2 * HOUR },
    { from: nextDay([6], 14), duration: HOUR },
    { from: nextDay([0], 1), duration: 3 * HOUR, night: true },
  ];
}

async function fetchWindow(stopId, { from, duration, night = false }) {
  const departures = [];
  const until = from + duration;
  for (let start = from, pages = 0; start < until && pages < 5; pages++) {
    const page = await fetchDepartures(stopId, start, 150);
    departures.push(...page);
    const last = page.at(-1)?.planned;
    if (!last || last <= start) break;
    start = last;
  }
  return departures.filter(d => d.planned <= until).map(d => ({ ...d, night }));
}

async function fetchLines(stopId) {
  const samples = await Promise.all(sampleWindows().map(w => fetchWindow(stopId, w)));
  const departures = samples.flat();
  // Remote stops may have no service at all during these hours
  return findLines(departures.length ? departures : await fetchDepartures(stopId, Date.now(), 100));
}
