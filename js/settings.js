// The settings page. Every change is saved and shown on the board right away.

// Creates an element: h('button', { className: 'primary', onclick: save }, 'Text', otherElement)
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name in element && !name.startsWith('aria')) element[name] = value;
    else if (value !== undefined) element.setAttribute(name, value);
  }
  element.append(...children.flat().filter(child => child || child === 0));
  return element;
}

const ICONS = { up: 'M8 13V3M3.5 7.5 8 3l4.5 4.5', down: 'M8 3v10M3.5 8.5 8 13l4.5-4.5', remove: 'm4 4 8 8M12 4l-8 8' };
function iconButton(icon, label, key, onclick, disabled = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[icon]);
  svg.append(path);
  return h('button', { type: 'button', className: 'icon-button', title: label, 'aria-label': label, 'data-key': key, onclick, disabled }, svg);
}

const badge = (line, row, stop) => paintLine(h('span', { className: 'badge' }, line), lineColors(line, row, stop.id));
const towardsText = destinations => TEXT.towards(destinations.slice(0, 2).map(plainName));
const rowName = row => `${row.lines.join(', ')} ${towardsText([row.label])}`;

// ---------- State ----------
let openStop = null;       // stop whose lines are being chosen
let openRow = null;        // row whose options are open
let canSave = true;
const linesByStop = {};    // stop id -> 'loading' | 'failed' | lines with their directions, see findLines()

function changed() {
  canSave = saveConfig(config);
  showConfig(config);
  renderSettings();
}

async function loadLines(stopId) {
  if (linesByStop[stopId] && linesByStop[stopId] !== 'failed') return;
  linesByStop[stopId] = 'loading';
  renderStops();
  try {
    linesByStop[stopId] = await fetchLines(stopId);
    if (linesByStop[stopId].some(direction => !direction.rail)) showColors(stopId);
  } catch (error) {
    console.warn('Request failed', stopId, error);
    linesByStop[stopId] = 'failed';
  }
  renderStops();
}

// ---------- Changing the board ----------
function addStop({ id, name }) {
  let stop = config.stops.find(s => s.id === id);
  if (!stop) {
    if (config.stops.length >= MAX_STOPS) return;
    stop = { id, name, title: name, rows: [] };
    config.stops.push(stop);
  }
  openStop = stop;
  openRow = null;
  changed();
  loadLines(id);
  document.querySelector(`[data-stop="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}

const rowOf = (stop, direction) =>
  stop.rows.find(row => row.lines.includes(direction.line) && overlaps(row.towards, direction.towards));

function toggleDirection(stop, direction, selected) {
  const row = rowOf(stop, direction);
  if (selected && !row) {
    stop.rows.push({ lines: [direction.line], towards: direction.towards, label: direction.destinations[0], rail: direction.rail, via: [] });
  } else if (!selected && row) {
    row.lines = row.lines.filter(line => line !== direction.line);
    if (!row.lines.length) stop.rows.splice(stop.rows.indexOf(row), 1);
  }
  changed();
}

// The line leaves its own row, if it has one
function mergeInto(stop, row, direction) {
  if (rowOf(stop, direction)) toggleDirection(stop, direction, false);
  row.lines.push(direction.line);
  row.towards = [...new Set([...row.towards, ...direction.towards])];
  changed();
}

function move(list, item, distance) {
  const index = list.indexOf(item);
  list.splice(index, 1);
  list.splice(index + distance, 0, item);
  changed();
}

function removeFrom(list, item) {
  list.splice(list.indexOf(item), 1);
  changed();
}

// ---------- Search ----------
let searchTimer, searchRound = 0;
function onSearchInput(event) {
  clearTimeout(searchTimer);
  const query = event.target.value.trim();
  const round = ++searchRound;   // answers to older queries are ignored
  if (query.length < 2) { showResults([]); return; }
  searchTimer = setTimeout(async () => {
    setSearchStatus(TEXT.searching);
    try {
      const stops = await searchStops(query);
      if (round !== searchRound) return;
      showResults(stops.slice(0, 8));
      if (!stops.length) setSearchStatus(TEXT.nothingFound);
    } catch (error) {
      if (round !== searchRound) return;
      showResults([]);
      setSearchStatus(TEXT.searchFailed, true);
    }
  }, 250);
}

function setSearchStatus(text, isError = false) {
  const status = document.getElementById('search-status');
  status.textContent = text;
  status.className = isError ? 'error' : 'hint';
}

function showResults(stops) {
  setSearchStatus('');
  document.getElementById('results').replaceChildren(...stops.map(stop =>
    h('li', {}, h('button', { type: 'button', onclick: () => chooseResult(stop) },
      stop.name, h('span', { className: 'hint' }, TEXT.stopTypes[stop.type])))));
}

function chooseResult(stop) {
  searchRound++;
  document.getElementById('search').value = '';
  showResults([]);
  addStop(stop);
}

// ---------- Stops ----------
function renderStops() {
  const list = document.getElementById('stops');
  if (!list) return;
  // Everything is drawn anew, so remember what the user was looking at
  const focused = document.activeElement?.dataset?.key;
  const scrolled = list.querySelector('.lines')?.scrollTop;

  list.replaceChildren(...config.stops.map(renderStop));
  if (!config.stops.length) {
    list.append(h('div', { className: 'stop', id: 'no-stops' }, h('p', {}, TEXT.noStops),
      h('button', { type: 'button', onclick: () => { config.stops = cleanConfig(EXAMPLE).stops; changed(); } }, TEXT.loadExample)));
  }

  if (scrolled) list.querySelector('.lines')?.scrollTo(0, scrolled);
  if (focused) list.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function renderStop(stop) {
  const { stops } = config, index = stops.indexOf(stop), key = 'stop-' + stop.id;
  const isOpen = openStop === stop;
  const title = h('input', { type: 'text', id: key, value: stop.title, maxLength: 60, 'data-key': key });
  title.oninput = () => { stop.title = title.value; canSave = saveConfig(config); render(); };
  title.onchange = () => { stop.title = title.value.trim() || stop.name; changed(); };
  if (config.style === 'classic') title.oninput = () => { stop.title = title.value; canSave = saveConfig(config); };

  return h('div', { className: 'stop', 'data-stop': stop.id },
    h('div', { className: 'stop-head' },
      h('div', {}, h('label', { htmlFor: key }, TEXT.stopTitle), title),
      iconButton('up', TEXT.moveUp(stop.title), key + '-up', () => move(stops, stop, -1), index === 0),
      iconButton('down', TEXT.moveDown(stop.title), key + '-down', () => move(stops, stop, 1), index === stops.length - 1),
      iconButton('remove', TEXT.remove(stop.title), key + '-remove', () => removeFrom(stops, stop))),
    h('ul', { className: 'rows' }, stop.rows.map(row => renderStopRow(stop, row))),
    h('button', {
      type: 'button', 'data-key': key + '-lines', 'aria-expanded': String(isOpen),
      onclick: () => { openStop = isOpen ? null : stop; renderStops(); if (!isOpen) loadLines(stop.id); },
    }, isOpen ? TEXT.closeLines : TEXT.chooseLines),
    isOpen && renderLines(stop));
}

function renderStopRow(stop, row) {
  const { rows } = stop, index = rows.indexOf(row), key = `row-${stop.id}-${index}`, name = rowName(row);
  const isOpen = openRow === row;
  return h('li', {},
    h('div', { className: 'row-head' },
      h('span', { className: 'badges' }, row.lines.map(line => badge(line, row, stop))),
      h('span', { className: 'row-text' }, towardsText([row.label]),
        row.via.length > 0 && h('span', { className: 'hint' }, viaStops(row.via.map(v => plainName(v.name))))),
      h('button', {
        type: 'button', 'data-key': key + '-adjust', 'aria-expanded': String(isOpen), 'aria-label': `${name}: ${TEXT.adjust}`,
        onclick: () => { openRow = isOpen ? null : row; renderStops(); if (!isOpen) loadLines(stop.id); },
      }, TEXT.adjust),
      iconButton('up', TEXT.moveUp(name), key + '-up', () => move(rows, row, -1), index === 0),
      iconButton('down', TEXT.moveDown(name), key + '-down', () => move(rows, row, 1), index === rows.length - 1),
      iconButton('remove', TEXT.remove(name), key + '-remove', () => removeFrom(rows, row))),
    isOpen && renderRowOptions(stop, row, key));
}

// Shown instead of the lines until they have been loaded
function renderLinesStatus(stop) {
  const lines = linesByStop[stop.id];
  if (lines === 'failed') {
    return h('div', { className: 'loading-lines' }, h('p', { className: 'error' }, TEXT.linesFailed),
      h('button', { type: 'button', onclick: () => loadLines(stop.id) }, TEXT.retry));
  }
  return !Array.isArray(lines) && h('p', { className: 'loading-lines hint', role: 'status' }, TEXT.linesLoading);
}

function renderLines(stop) {
  const status = renderLinesStatus(stop);
  if (status) return status;
  const lines = linesByStop[stop.id];
  if (!lines.length) return h('p', { className: 'loading-lines' }, TEXT.noLines);

  return h('fieldset', { className: 'lines' }, h('legend', {}, TEXT.linesOf(stop.name)), lines.map((direction, i) => {
    // Circular lines have the same destination in both directions
    const ambiguous = lines.some(d => d !== direction && d.line === direction.line && d.destinations[0] === direction.destinations[0]);
    const notes = [ambiguous && viaStops([plainName(direction.firstStop)]), direction.nightOnly && TEXT.nightOnly].filter(Boolean);
    const checkbox = h('input', { type: 'checkbox', checked: Boolean(rowOf(stop, direction)), 'data-key': `line-${stop.id}-${i}` });
    checkbox.onchange = () => toggleDirection(stop, direction, checkbox.checked);
    return h('label', {}, checkbox, badge(direction.line, direction, stop),
      h('span', { className: 'direction' }, towardsText(direction.destinations)),
      notes.length > 0 && h('span', { className: 'hint' }, notes.join(', ')));
  }));
}

function renderRowOptions(stop, row, key) {
  const status = renderLinesStatus(stop);
  if (status) return h('div', { className: 'row-options' }, status);

  const sameWay = linesByStop[stop.id].filter(d => overlaps(d.towards, row.towards));
  const calls = uniqueStops(sameWay.filter(d => row.lines.includes(d.line)).flatMap(d => d.calls));
  const others = sameWay.filter(d => !row.lines.includes(d.line));
  const select = (id, placeholder, options, onSelect) => h('select', {
    id, 'data-key': id, onchange: event => event.target.value && onSelect(options[event.target.value].value),
  }, h('option', { value: '' }, placeholder), options.map(({ label }, i) => h('option', { value: String(i) }, label)));

  const via = h('div', {}, h('label', { htmlFor: key + '-via' }, TEXT.viaLabel),
    row.via.length > 0 && h('div', { className: 'chips' }, row.via.map(v =>
      h('button', { type: 'button', title: TEXT.remove(v.name), 'aria-label': TEXT.remove(v.name), onclick: () => removeFrom(row.via, v) }, v.name, h('span', { 'aria-hidden': 'true' }, '×')))),
    select(key + '-via', TEXT.viaChoose,
      calls.filter(c => !row.via.some(v => v.id === c.id)).map(c => ({ label: c.name, value: c })),
      stopOnTheWay => {
        // Keep the order in which the line calls at them
        const order = calls.map(c => c.id);
        row.via = [...row.via, stopOnTheWay].slice(0, 5).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        changed();
      }));

  const merge = h('div', {}, others.length
    ? [h('label', { htmlFor: key + '-merge' }, TEXT.mergeLabel),
      select(key + '-merge', TEXT.mergeChoose,
        others.map(d => ({ label: `${d.line} ${towardsText(d.destinations)}${d.nightOnly ? `, ${TEXT.nightOnly}` : ''}`, value: d })),
        direction => mergeInto(stop, row, direction)),
      h('p', { className: 'hint' }, TEXT.mergeHint)]
    : [h('span', { className: 'label' }, TEXT.mergeLabel), h('p', { className: 'hint' }, TEXT.mergeNone)]);

  const colorInput = h('input', { type: 'color', id: key + '-color', value: lineColors(row.lines[0], row, stop.id).background, onchange: event => { row.color = event.target.value; changed(); } });
  const color = config.style !== 'eink' && h('div', {}, h('label', { htmlFor: key + '-color' }, TEXT.colorLabel),
    h('div', { className: 'color-choice' }, colorInput,
      row.color && h('button', { type: 'button', onclick: () => { delete row.color; changed(); } }, TEXT.colorReset)));

  return h('div', { className: 'row-options' }, via, merge, color);
}

// ---------- Page ----------
function chooseLanguage(language) {
  config.language = language;
  changed();
  document.querySelector('[name="language"]:checked').focus();   // the page has been built anew
}

function buildSettings() {
  const languages = LANGUAGES.map(code => h('label', { title: TEXTS[code].language },
    h('input', { type: 'radio', name: 'language', value: code, checked: TEXT === TEXTS[code], lang: code, 'aria-label': TEXTS[code].language,
      onchange: () => chooseLanguage(code) }),
    h('span', {}, code.toUpperCase())));

  const styles = STYLES.map(style => {
    const [name, description] = TEXT.styles[style];
    return h('label', {}, h('input', { type: 'radio', name: 'style', value: style, onchange: () => { config.style = style; changed(); } }),
      name, h('span', { className: 'hint' }, description));
  });

  document.getElementById('settings').replaceChildren(
    h('div', { className: 'languages', role: 'radiogroup', 'aria-label': TEXT.languageLabel }, languages),
    h('header', {}, h('h1', {}, TEXT.settingsTitle), h('a', { className: 'button primary', href: '#' }, TEXT.showBoard)),
    h('div', { className: 'section' },
      h('h2', {}, TEXT.stopsTitle),
      h('label', { htmlFor: 'search' }, TEXT.searchLabel),
      h('input', { type: 'search', id: 'search', placeholder: TEXT.searchPlaceholder, autocomplete: 'off', oninput: onSearchInput,
        onkeydown: event => { if (event.key === 'Enter') document.querySelector('#results button')?.click(); } }),
      h('p', { id: 'search-status', className: 'hint', role: 'status' }),
      h('ul', { id: 'results' }),
      h('div', { id: 'stops' })),
    h('div', { className: 'section' },
      h('h2', { id: 'style-title' }, TEXT.styleTitle),
      h('div', { className: 'styles', role: 'radiogroup', 'aria-labelledby': 'style-title' }, styles)),
    h('div', { className: 'section' },
      h('h2', {}, TEXT.shareTitle),
      h('p', {}, location.protocol === 'file:' ? TEXT.shareLocal : TEXT.shareText),
      h('div', { className: 'share' },
        h('input', { type: 'text', id: 'share-link', readOnly: true, 'aria-label': TEXT.shareLabel, onfocus: event => event.target.select() }),
        h('button', { type: 'button', id: 'copy-link', onclick: copyLink }, TEXT.copyLink))),
    h('p', { id: 'save-note' }),
    h('p', { className: 'hint' }, TEXT.dataSource, ' ', h('a', { href: 'https://opentransportdata.swiss' }, 'opentransportdata.swiss'),
      ` ${TEXT.dataVia} `, h('a', { href: 'https://transport.opendata.ch' }, 'transport.opendata.ch')),
  );
}

async function copyLink() {
  const button = document.getElementById('copy-link'), input = document.getElementById('share-link');
  try {
    await navigator.clipboard.writeText(input.value);
    button.textContent = TEXT.linkCopied;
    setTimeout(() => { button.textContent = TEXT.copyLink; }, 2000);
  } catch {
    input.select();   // copying is only allowed on https pages, so at least select the link
  }
}

function renderSettings() {
  if (document.body.dataset.view !== 'settings') return;
  renderStops();
  for (const radio of document.querySelectorAll('[name="style"]')) radio.checked = radio.value === config.style;
  document.getElementById('share-link').value = usedStops().length ? shareLink(config) : '';
  document.getElementById('copy-link').disabled = !usedStops().length;

  const saveNote = document.getElementById('save-note');
  saveNote.textContent = canSave ? TEXT.savedHere : TEXT.saveFailed;
  saveNote.className = canSave ? 'hint' : 'error';

  const note = document.getElementById('size-note');
  note.hidden = config.style !== 'eink' || !usedStops().length;
  note.textContent = layoutOf(usedStops()) === 'tall' ? TEXT.tooTall : TEXT.fits;
}
