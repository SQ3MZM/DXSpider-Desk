import { language, t, translatePage } from './i18n.js';
import { showVersion } from './version.js';
import { setForm } from './exec.js';
import { api, message } from './api.js';
import { ACTIONS, LINKS, NODE_TYPES, makePassword, newChange, newNode, newUser } from './generate.js';

translatePage();
const other = document.querySelector('#language');
other.textContent = language() === 'pl' ? 'English' : 'Polski';
other.lang = language() === 'pl' ? 'en' : 'pl';
other.onclick = () => { localStorage.setItem('lang', other.lang); location.reload(); };

const $ = (s) => document.querySelector(s);
const forms = { user: $('#user'), node: $('#node'), change: $('#change') };
const makers = { user: newUser, node: newNode, change: newChange };
const mine = $('#mine');
const out = $('#out');
const touched = new WeakSet();
let tab = 'user';

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

for (const [value, [label]] of Object.entries(NODE_TYPES)) forms.node.type.append(el('option', { value }, label));

for (const f of [forms.node, forms.change]) for (const [value, label] of Object.entries(LINKS)) f.elements.link.append(el('option', { value }, label));

for (const [value, [label]] of Object.entries(ACTIONS)) forms.change.action.append(el('option', { value }, label));

let saved = {};
try { saved = JSON.parse(localStorage.getItem('mine')) || {}; } catch { /* damaged entry: default values */ }
for (const [k, v] of Object.entries({ myNode: '', myHost: '', myPort: '7300', root: '/spider', ...saved })) {
  if (mine.elements[k]) mine.elements[k].value = v;
}
$('#mineBox').open = !mine.elements.myNode.value;

// Every new callsign gets its own random password; one typed by hand is left alone.
const auto = new WeakMap();
function fresh(form) {
  const field = form.elements.password;
  field.value = makePassword();
  auto.set(form, field.value);
}
for (const form of Object.values(forms)) {
  fresh(form);
  form.elements.call.addEventListener('change', () => {
    if (form.elements.password.value === auto.get(form)) { fresh(form); render(); }
  });
}

function showErrors(form, errors) {
  form.querySelectorAll('.err').forEach((e) => e.remove());
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
  for (const [k, msg] of Object.entries(errors)) {
    const input = form.elements[k];
    if (!input || !touched.has(input)) continue;
    input.setAttribute('aria-invalid', 'true');
    input.closest('label').append(el('span', { className: 'err' }, msg));
  }
}

async function copy(button, text) {
  try { await navigator.clipboard.writeText(text); button.textContent = t('Skopiowano'); }
  catch { button.textContent = t('Zaznacz i skopiuj ręcznie'); }
  setTimeout(() => { button.textContent = t('Kopiuj'); }, 1800);
}

// Nodes ask for the callsign in different ways (login:, call:…), and the connect script has to wait for the right word. The program reads the partner's greeting by itself.
let asking = '';
let asked = '';
const usesPrompt = () => { const f = forms.node.elements; return f.direction.value === 'outgoing' && f.link.value === 'telnet'; };
const forget = () => { asking = asked = ''; forms.node.elements.prompt.value = ''; $('#promptInfo').textContent = ''; };
async function askPrompt() {
  const f = forms.node.elements;
  const [host, port] = [f.host.value.trim(), f.port.value.trim()];
  const target = `${host} ${port}`;
  if (!usesPrompt() || !/^[A-Za-z0-9][A-Za-z0-9.:-]*$/.test(host) || !/^\d{1,5}$/.test(port) || target === asked) return;
  forget();
  asking = asked = target;
  const info = $('#promptInfo');
  info.textContent = t('Sprawdzam, o co pyta node partnera. To potrwa kilka sekund.');
  render();
  let text;
  let prompt = '';
  try {
    const r = await api('/api/node-prompt', { host, port });
    prompt = r.prompt;
    text = prompt ? t`Node odpowiada i pyta „${prompt}”. Skrypt połączenia jest do tego dopasowany.`
      : r.answers ? t('Node odpowiada, ale nie rozpoznaję jego prośby o znak. Skrypt będzie czekał na „login:”, jak u większości nodów.')
        : t('Node teraz nie odpowiada. Sprawdź adres i port. Skrypt będzie czekał na „login:”, jak u większości nodów.');
  } catch (e) { text = message(e); }
  // Someone may have typed a different address in the meantime.
  if (asking !== target) return;
  asking = '';
  // Without a result, leaving the field again will repeat the check.
  if (!prompt) asked = '';
  f.prompt.value = prompt;
  info.textContent = text;
  render();
}

function render() {
  if (!forms[tab]) { setForm(null, false); $('#mineLabel').textContent = mine.elements.myNode.value.toUpperCase() || t('uzupełnij'); return; }
  const settings = Object.fromEntries(new FormData(mine));
  const form = forms[tab];
  const input = { ...Object.fromEntries(new FormData(form)), ...settings };
  const { errors, blocks } = makers[tab](input);
  const wait = tab === 'node' && asking && usesPrompt();
  setForm(blocks.length && !wait ? { kind: tab, input } : null, true, blocks.length && wait ? t('Sprawdzam, o co pyta node partnera. To potrwa kilka sekund.') : '');
  $('#mineLabel').textContent = settings.myNode.toUpperCase() || t('uzupełnij');
  const outgoing = forms.node.elements.direction.value === 'outgoing';
  const node = forms.node.elements;
  const isSpider = node.type.value === 'spider';
  if (!isSpider) node.link.value = 'telnet';
  const link = node.link.value;
  forms.node.querySelector('[data-type]').hidden = !isSpider;
  // e.g. "outgoing ssh": I connect to them, any kind of SSH.
  forms.node.querySelectorAll('[data-when]').forEach((x) => { const [way, kind] = x.dataset.when.split(' '); x.hidden = way !== node.direction.value || !link.startsWith(kind); });
  $('#target').hidden = !outgoing;
  $('#promptInfo').hidden = !usesPrompt();
  $('#theirs').hidden = !outgoing || link === 'sshKey';
  for (const f of [forms.user, forms.node]) f.querySelector('[data-pw]').hidden = f.elements.pwMode.value !== 'set';
  const change = forms.change.elements.action.value;
  forms.change.querySelectorAll('[data-for]').forEach((x) => { x.hidden = !x.dataset.for.split(' ').includes(change); });
  if (change === 'transport') {
    const way = forms.change.elements.link.value;
    forms.change.querySelectorAll('[data-ssh]').forEach((x) => { x.hidden = way === 'telnet'; });
    forms.change.querySelector('[data-for^=theirPassword]').hidden = way === 'sshKey';
  }
  $('#changeHint').textContent = `${forms.change.elements.call.value.trim().toUpperCase() || t('Ten znak')} ${ACTIONS[change][1]}.`;
  showErrors(form, errors);
  showErrors(mine, errors);

  if (!blocks.length) {
    const names = { call: t('znak'), host: t('adres'), port: t('port'), password: t('hasło do ustawienia'), theirPassword: t('hasło od ich operatora'), pwMode: t('rodzaj hasła'), locator: t('lokator'), name: t('imię'), qth: 'QTH', type: t('typ'),
      myNode: t('znak mojego noda'), myHost: t('adres mojego noda'), myPort: t('port mojego noda'), root: t('katalog DXSpidera'), action: t('rodzaj zmiany'), level: t('poziom uprawnień'),
      link: t('rodzaj połączenia'), theirHostKey: t('klucz serwera partnera'), myKey: t('klucz mojego noda'), theirKey: t('klucz SSH'), mySshPort: t('mój port SSH') };
    out.replaceChildren(el('p', { className: 'empty' }, t`Komendy pojawią się tutaj. Uzupełnij lub popraw: ${Object.keys(errors).map((k) => names[k]).join(', ')}.`));
    return;
  }
  out.replaceChildren(...blocks.map((b) => {
    const button = el('button', { type: 'button' }, t('Kopiuj'));
    button.onclick = () => copy(button, b.text);
    return el('article', {}, el('div', {}, el('h3', {}, b.title), button), el('p', { className: 'hint' }, b.where), el('pre', {}, b.text));
  }));
}

document.addEventListener('focusout', (e) => { if (e.target.matches('input') && e.target.value) { touched.add(e.target); render(); } });
document.addEventListener('input', (e) => {
  if (e.target.form === mine) { saveMine(); map?.then((m) => m.mineChanged()); }
  render();
});
forms.node.addEventListener('input', (e) => { if (['host', 'port'].includes(e.target.name)) { forget(); render(); } });
forms.node.addEventListener('change', (e) => { if (['host', 'port', 'direction', 'type', 'link'].includes(e.target.name)) askPrompt(); });
forms.node.addEventListener('reset', forget);
document.addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('reset', (e) => setTimeout(() => { fresh(e.target); render(); }));
document.querySelectorAll('[data-gen]').forEach((b) => { b.onclick = () => { fresh(b.form); render(); }; });
for (const button of document.querySelectorAll('[data-keys]')) {
  button.onclick = async () => {
    const f = button.closest('form').elements;
    const info = button.nextElementSibling;
    const mine = f.link.value === 'sshKey';
    button.disabled = true;
    info.textContent = t('Pytam oba nody o klucze…');
    try {
      const r = await api('/api/node-keys', { host: f.host.value, port: f.port.value, mine });
      const old = f.theirHostKey.value.trim().split(/\s+/).slice(0, 2).join(' ');
      if (old && r.theirs && old !== r.theirs.key) throw new Error(t`UWAGA: serwer partnera ma inny klucz niż wpisany w polu. Jego odcisk: ${r.theirs.fingerprint}. Zapytaj operatora, który jest prawdziwy.`);
      if (r.theirs) f.theirHostKey.value = r.theirs.key;
      if (r.mine && f.myKey) f.myKey.value = r.mine.key;
      info.textContent = [r.theirs && t`Odcisk serwera partnera: ${r.theirs.fingerprint}. Zapytaj jego operatora, np. telefonicznie, czy się zgadza. Dopiero wtedy wykonuj.`,
        r.mine && t`Klucz Twojego noda, partner ma go dodać u siebie: ${r.mine.key}`].filter(Boolean).join(' ');
    } catch (e) { info.textContent = message(e); }
    button.disabled = false;
    render();
  };
}
function showTab(name) {
  tab = name;
  document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.tab === name));
  for (const k in forms) forms[k].hidden = k !== name;
  $('#map').hidden = name !== 'map';
  for (const k in views) $(`#${k}`).hidden = name !== k;
  $('main').classList.toggle('wide', name in views);
  $('#server').hidden = name in forms;
  out.hidden = !(name in forms);
  render();
  if (!(name in forms)) startMapOnce();
  loadView();
}
document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });

function openChange(call, action) {
  const f = forms.change.elements;
  // An address and password typed for another callsign must not carry over to this one.
  if (f.call.value.trim().toUpperCase() !== call) { f.host.value = ''; f.port.value = '7300'; f.theirPassword.value = ''; f.theirHostKey.value = ''; f.theirKey.value = ''; }
  f.call.value = call;
  if (action) f.action.value = action;
  fresh(forms.change);
  showTab('change');
  window.scrollTo(0, 0);
  ({ address: f.host, theirPassword: f.theirPassword }[action] ?? f.action).focus();
}

$('#backup').onclick = async (e) => {
  const info = $('#backupInfo');
  e.target.disabled = true;
  info.textContent = t('Robię kopię…');
  try { info.textContent = t`Gotowe: ${(await api('/api/backup', {})).text}`; } catch (x) { info.textContent = message(x); }
  e.target.disabled = false;
};

const saveMine = () => localStorage.setItem('mine', JSON.stringify(Object.fromEntries(new FormData(mine))));
function setMine(values) {
  for (const k of ['myNode', 'myHost', 'myPort', 'root']) if (values[k] !== undefined) mine.elements[k].value = values[k];
  saveMine();
  render();
}

let map;
function startMapOnce() {
  map ??= import('./map.js').then((m) => m.startMap({ change: openChange, card: openCard, form: $('#server'), view: $('#map'), getMine: () => Object.fromEntries(new FormData(mine)), setMine, onConnect: loadView }));
  return map;
}

// Views load only when their tab is first opened.
const views = {
  users: () => import('./users.js').then((m) => m.startUsers({ view: $('#users'), change: openChange, card: openCard })),
  spots: () => import('./spots.js').then((m) => m.startSpots({ view: $('#spots'), visible: () => tab === 'spots' })),
  filters: () => import('./filters.js').then((m) => m.startFilters({ view: $('#filters') })),
  backups: () => import('./backups.js').then((m) => m.startBackups({ view: $('#backups') })),
  card: () => import('./card.js').then((m) => m.startCard({ view: $('#card'), change: openChange, check: (call) => { showTab('map'); startMapOnce().then((x) => x.check(call)); },
    filter: (call) => openView('filters', (v) => v.pick(call)), write: (call) => openView('mail', (v) => v.write(call)) })),
  files: () => import('./files.js').then((m) => m.startFiles({ view: $('#files') })),
  stats: () => import('./stats.js').then((m) => m.startStats({ view: $('#stats') })),
  command: () => import('./command.js').then((m) => m.startCommand({ view: $('#command') })),
  mail: () => import('./mail.js').then((m) => m.startMail({ view: $('#mail') })),
  health: () => import('./health.js').then((m) => m.startHealth({ view: $('#health') })),
};
const started = {};
function openView(name, then) {
  showTab(name);
  started[name].then(then);
}
const openCard = (call) => openView('card', (v) => v.open(call));
function loadView() {
  if (!Object.hasOwn(views, tab)) return;
  started[tab] ??= views[tab]();
  started[tab].then((v) => v.load());
}

render();
// After a page refresh the links are still watched, even when the map is not open.
api('/api/status').then((s) => { if (s.state === 'on') startMapOnce(); }, () => {});

showVersion({ foot: $('#foot'), help: $('#help') });
