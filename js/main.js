// Starts the app and switches between board and settings

function showView() {
  const isSettings = location.hash === '#settings';
  document.body.dataset.view = isSettings ? 'settings' : 'board';
  document.getElementById('settings').hidden = !isSettings;
  renderSettings();
  render();
  if (isSettings) scrollTo(0, 0);
}

function showSharedNotice(text, ...buttons) {
  const notice = document.getElementById('shared');
  notice.replaceChildren(text, ...buttons.map(([label, action]) =>
    h('button', { type: 'button', onclick: () => { notice.hidden = true; document.getElementById('open-settings').hidden = false; action(); fitDisplay(); } }, label)));
  notice.hidden = false;
  document.getElementById('open-settings').hidden = buttons.length > 1;   // first decide which board to keep
}

// A link can contain a whole board. It never replaces the user's own board without asking.
function openSharedBoard(encoded) {
  history.replaceState(null, '', location.pathname + location.search);
  const shared = decodeConfig(encoded), own = loadConfig();
  if (!shared?.stops.length) {
    showSharedNotice(TEXT.brokenLink, [TEXT.close, () => {}]);
    return own;
  }
  if (!own?.stops.length || JSON.stringify(own) === JSON.stringify(shared)) {
    saveConfig(shared);
    return shared;
  }
  showSharedNotice(TEXT.sharedBoard,
    [TEXT.keepShared, () => saveConfig(config)],
    [TEXT.discardShared, () => { showConfig(own); renderSettings(); }]);
  return shared;
}

function start() {
  const shared = location.hash.match(/^#board=(.+)/)?.[1];
  const initial = (shared ? openSharedBoard(shared) : loadConfig()) ?? emptyConfig();
  if (!initial.stops.length && !location.hash) history.replaceState(null, '', '#settings');
  showConfig(initial);
  showView();
}

document.title = TEXT.pageTitle;
document.getElementById('empty').textContent = TEXT.emptyBoard;
document.getElementById('open-settings').textContent = TEXT.openSettings;
document.body.classList.toggle('widget', params.has('widget'));
buildSettings();
start();
addEventListener('hashchange', () => location.hash.startsWith('#board=') ? start() : showView());
