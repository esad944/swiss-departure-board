// The board a user has put together. It is plain JSON, stored in the browser and contained in shared links:
//
//   {
//     version: 1,
//     style: 'eink' | 'color' | 'classic',
//     language: 'de' | 'fr' | 'it' | 'en',
//     stops: [{
//       id: '8507000',                  stop id of transport.opendata.ch
//       name: 'Bern',                   official name
//       title: 'Bahnhof Bern',          heading on the board
//       rows: [{
//         lines: ['S1', 'SN1'],         a night line can share the row with its day line
//         towards: ['8507007', ...],    a departure belongs to the row if it calls at one of these stops next
//         label: 'Thun',                destination shown until data has been loaded
//         rail: true,                   trains show their platform
//         via: [{ id, name }],          optional, stops on the way to mention
//         color: '#003399',             optional, replaces the official color of the line
//       }],
//     }],
//   }

const STORAGE_KEY = 'departure-board';
const STYLES = ['eink', 'color', 'classic'];
const MAX_STOPS = 12, MAX_ROWS = 30;

const emptyConfig = () => ({ version: 1, style: 'eink', language: browserLanguage(), stops: [] });

// Returns a clean copy that contains only known and valid values, or null. Links can come from anyone.
function cleanConfig(raw) {
  if (raw?.version !== 1 || !Array.isArray(raw.stops)) return null;
  const list = (value, max) => Array.isArray(value) ? value.slice(0, max) : [];
  const text = (value, max = 80) => typeof value === 'string' ? value.slice(0, max) : '';
  const isId = value => typeof value === 'string' && /^\d{1,12}$/.test(value);

  const cleanRow = row => ({
    lines: list(row?.lines, 10).map(l => text(l, 12)).filter(Boolean),
    towards: list(row?.towards, 60).filter(isId),
    label: text(row?.label),
    rail: row?.rail === true,
    via: list(row?.via, 5).filter(v => isId(v?.id)).map(v => ({ id: v.id, name: text(v.name) })),
    ...(/^#[0-9a-f]{6}$/i.test(row?.color) && { color: row.color }),
  });
  const cleanStop = stop => ({
    id: stop.id,
    name: text(stop.name),
    title: text(stop.title),
    rows: list(stop.rows, MAX_ROWS).map(cleanRow).filter(r => r.lines.length && r.towards.length),
  });

  return {
    version: 1,
    style: STYLES.includes(raw.style) ? raw.style : STYLES[0],
    language: LANGUAGES.includes(raw.language) ? raw.language : 'de',   // the first boards were German only
    stops: list(raw.stops, MAX_STOPS).filter(s => isId(s?.id)).map(cleanStop),
  };
}

function loadConfig() {
  try {
    return cleanConfig(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    return null;
  }
}

// Returns false if the browser does not allow storing data
function saveConfig(config) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

// ---------- Shared links: index.html#board=<base64url of the JSON> ----------

function encodeConfig(config) {
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  return btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function decodeConfig(encoded) {
  try {
    const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    return cleanConfig(JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)))));
  } catch {
    return null;
  }
}

const shareLink = config => location.href.split('#')[0] + '#board=' + encodeConfig(config);
