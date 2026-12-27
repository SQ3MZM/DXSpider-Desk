// Connection map. Loads only when the tab is opened.
import { locale, t } from './i18n.js';
import { startAlerts } from './alerts.js';
import { api, el, message } from './api.js';
import { aboutNode } from './search.js';
import { startCheck } from './check.js';
import { profiles, splitHost } from './profiles.js';
import { startOverview } from './overview.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};

export function startMap({ change, card, form, view, getMine, setMine, onConnect }) {
  const f = form.elements;
  const info = form.querySelector('#serverInfo');
  const on = view.querySelector('#mapOn');
  const off = view.querySelector('#mapOff');
  const details = view.querySelector('#mapDetails div');
  const actions = view.querySelector('#mapDetails .actions');
  const guests = view.querySelector('#mapUsers');
  const logs = view.querySelector('#logs');
  const logForm = logs.querySelector('form');
  const logResult = logs.querySelector('#logResult');
  const netResult = logs.querySelector('#netResult');
  const pastResult = logs.querySelector('#pastResult');
  const list = (title, items) => [el('h4', {}, title), el('ul', {}, ...items.map((x) => el('li', {}, x)))];
  const overviewBox = view.querySelector('#overview');
  let trust = null;
  let selected = '';
  let chosenUser = false;
  let actionsKey = '';
  let guestsKey = '';
  let state;
  let timer;

  const saved = profiles(localStorage);
  const NEW = { host: '', port: '22', username: '', viewer: '', auth: 'password', keyPath: '' };
  function fillServer(p) {
    for (const k of Object.keys(NEW)) f[k].value = p?.[k] || NEW[k];
    f.password.value = '';
  }
  function drawProfiles() {
    const list = saved.all();
    form.querySelector('#profileBox').hidden = !list.length;
    f.profile.replaceChildren(...list.map((p) => el('option', { value: p.id }, p.label)), el('option', { value: '' }, t('Nowy serwer…')));
    f.profile.value = saved.last();
    form.querySelector('#profileDrop').hidden = !saved.last();
  }
  function pickProfile(id) {
    saved.choose(id);
    const p = saved.get(id);
    fillServer(p);
    setMine(p ? { ...p, myPort: p.myPort || '7300', root: p.root || '/spider' } : { myNode: '', myHost: '', myPort: '7300', root: '/spider' });
    forget();
    drawProfiles();
    drawAuth();
  }
  f.profile.addEventListener('change', () => pickProfile(f.profile.value));
  form.querySelector('#profileDrop').onclick = () => { saved.remove(saved.last()); pickProfile(''); };
  if (saved.last()) fillServer(saved.get(saved.last()));
  drawProfiles();

  async function drawAuth() {
    const byKey = f.auth.value === 'key';
    form.querySelector('#keyField').hidden = !byKey;
    form.querySelector('#passwordLabel').textContent = byKey ? t('Hasło klucza (jeśli je ma)') : t('Hasło');
    f.password.required = !byKey;
    if (byKey && !f.keyPath.value) try { const [first] = (await api('/api/keys', {})).paths; if (first && !f.keyPath.value) f.keyPath.value = first; } catch { /* can be typed by hand */ }
  }
  f.auth.addEventListener('change', drawAuth);
  drawAuth();

  // The buttons only open a filled-in form. The change itself is made by Run, after a question.
  const NODE = [[t('Zmień adres'), 'address'], [t('Moje hasło u niego'), 'theirPassword'], [t('Jego hasło u mnie'), 'password'], [t('Telnet albo SSH'), 'transport'], [t('Wyłącz link'), 'linkOff'], [t('Włącz link'), 'linkOn'], [t('Usuń całkiem'), 'removeNode']];
  const USER = [[t('Nowe hasło'), 'password'], [t('Usuń hasło'), 'noPassword'], [t('Zablokuj'), 'lock'], [t('Odblokuj'), 'unlock'], [t('Usuń'), 'removeUser']];
  function drawActions(kind, linked) {
    // The map refreshes every few seconds: with no changes we leave the buttons alone, so that they do not vanish under the cursor.
    const key = `${kind} ${selected} ${linked}`;
    if (key === actionsKey) return;
    actionsKey = key;
    const call = selected;
    const button = (text, onclick) => Object.assign(el('button', { type: 'button' }, text), { onclick });
    const list = { node: NODE, user: USER }[kind] ?? [];
    actions.replaceChildren(...(kind ? [button(t('Karta znaku'), () => card(call))] : []), ...(kind === 'node' ? [button(t('Sprawdź połączenie'), () => open(call))] : []),
      ...list.filter(([, a]) => !(a === 'linkOn' && linked)).map(([text, a]) => button(text, () => change(call, a))));
  }

  function choose(call, isUser) {
    selected = call;
    chosenUser = isUser;
    if (!isUser) logForm.elements.call.value = call;
    draw(state);
    view.querySelector(`[data-call="${call}"]`)?.focus();
    view.querySelector('#mapDetails').scrollIntoView({ block: 'nearest' });
  }

  function drawGuests(users) {
    const key = users.map((u) => u.call).join(' ');
    if (key !== guestsKey) {
      guestsKey = key;
      guests.replaceChildren(...users.map((u) => {
        const b = el('button', { type: 'button' }, u.call);
        b.setAttribute('data-call', u.call);
        b.onclick = () => choose(u.call, true);
        return b;
      }));
    }
    for (const b of guests.children) b.setAttribute('aria-pressed', b.dataset.call === selected);
    view.querySelector('#mapUsersTitle').textContent = users.length ? t`Połączeni użytkownicy: ${users.length}` : t('Żaden użytkownik nie jest teraz połączony.');
  }

  function draw(s) {
    state = s;
    const live = s.state === 'on';
    on.hidden = !live;
    logs.hidden = !live;
    overviewBox.hidden = !live;
    view.querySelector('#alerts').hidden = !live;
    view.querySelector('#check').hidden = !live;
    off.hidden = live;
    form.querySelector('#serverFields').hidden = live;
    form.querySelector('#disconnect').hidden = !live;
    if (!live) { off.textContent = s.reason || t('Połącz się z serwerem, żeby zobaczyć mapę.'); return; }
    info.textContent = t`Połączono z ${s.node}. Podgląd jako ${s.viewer}.`;

    const links = new Map(s.links.map((l) => [l.call, l]));
    const calls = [...s.partners].sort();
    const w = 800;
    const h = calls.length > 14 ? 640 : 480;
    const map = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'group', 'aria-label': t`Połączenia noda ${s.node}` });
    const lines = svg('g');
    const nodes = svg('g');
    calls.forEach((call, i) => {
      const link = links.get(call);
      const angle = (i / calls.length) * 2 * Math.PI - Math.PI / 2;
      const ring = calls.length > 14 && i % 2 ? 0.62 : 1;
      const x = w / 2 + Math.cos(angle) * (w / 2 - 80) * ring;
      const y = h / 2 + Math.sin(angle) * (h / 2 - 34) * ring;
      const kind = link ? 'up' : 'down';
      lines.append(svg('line', { x1: w / 2, y1: h / 2, x2: x, y2: y, class: kind }));
      const g = svg('g', { transform: `translate(${x} ${y})`, class: `${kind}${call === selected ? ' selected' : ''}`, tabindex: 0, role: 'button', 'data-call': call,
        'aria-label': `${call}, ${link ? t('połączony') : t('brak połączenia')}` },
      svg('rect', { x: -62, y: -19, width: 124, height: 38, rx: 8 }), svg('text', { y: 5 }, `${link ? '●' : '✕'} ${call}`));
      const pick = () => choose(call, false);
      g.addEventListener('click', pick);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      nodes.append(g);
    });
    const me = svg('g', { transform: `translate(${w / 2} ${h / 2})`, class: 'me' }, svg('rect', { x: -72, y: -25, width: 144, height: 50, rx: 8 }), svg('text', { y: 6 }, s.node));
    map.append(lines, nodes, me);
    const focused = document.activeElement?.dataset?.call;
    view.querySelector('#mapPicture').replaceChildren(map);
    const users = s.users.filter((u) => !calls.includes(u.call)).sort((a, b) => a.call.localeCompare(b.call));
    drawGuests(users);
    if (focused) view.querySelector(`[data-call="${focused}"]`)?.focus();

    const up = calls.filter((c) => links.has(c)).length;
    view.querySelector('#mapSummary').textContent = t`Połączone: ${up}. Bez połączenia: ${calls.length - up}. Stan z ${new Date(s.updated).toLocaleTimeString(locale())}.`;
    const link = links.get(selected);
    const isNode = calls.includes(selected);
    const guest = users.find((u) => u.call === selected);
    drawActions(isNode ? 'node' : selected && chosenUser ? 'user' : '', Boolean(link));
    if (!isNode && selected && chosenUser) details.replaceChildren(el('h3', {}, selected), el('p', {}, guest ? t`Użytkownik, połączony od ${guest.since}` : t('Użytkownik, teraz niepołączony.')));
    else if (!isNode) details.replaceChildren(el('p', { className: 'hint' }, t('Kliknij node na mapie albo użytkownika pod nią, żeby zobaczyć szczegóły i wybrać, co z nim zrobić.')));
    else details.replaceChildren(el('h3', {}, selected), el('p', {}, link
      ? [link.type, t`połączony od ${link.since}${link.uptime ? ` (${link.uptime})` : ''}`, link.rtt === null ? '' : `ping ${link.rtt.toFixed(2)} s`, link.address && t`adres ${link.address}`].filter(Boolean).join(', ')
      : t('Brak połączenia w tej chwili.')));
  }

  async function poll() {
    clearTimeout(timer);
    let live = false;
    try { const s = await api('/api/status'); live = s.state === 'on'; draw(s); alerts(s); }
    catch (e) { const s = { state: 'off', reason: message(e) }; draw(s); alerts(s); }
    if (live) timer = setTimeout(poll, 5000);
  }

  async function connect() {
    const button = form.querySelector('#connect');
    if (button.disabled) return;
    button.disabled = true;
    info.textContent = t('Łączę…');
    const { username, password, viewer, auth, keyPath, ...where } = Object.fromEntries(new FormData(form));
    const { host, port } = splitHost(where.host, where.port);
    f.host.value = host;
    f.port.value = port;
    try {
      const s = await api('/api/connect', { host, port, username, password, viewer, auth, keyPath, root: getMine().root, trust });
      const ask = form.querySelector('#trust');
      ask.hidden = !s.fingerprint;
      if (s.fingerprint) {
        trust = s.fingerprint;
        form.querySelector('#fingerprint').textContent = s.fingerprint;
        info.textContent = '';
        return;
      }
      const mine = getMine();
      // The callsign comes from the server. If it differs from the one typed, the other fields were for another node too.
      if (mine.myNode.trim().toUpperCase() !== s.node) setMine({ myNode: s.node, ...(mine.myNode.trim() && { myHost: '', myPort: '7300' }) });
      const id = saved.put({ host, port, username: username.trim(), viewer, auth, keyPath }, getMine());
      drawProfiles();
      f.password.value = '';
      trust = null;
      poll();
      onConnect();
      checkup.first(id);
    } catch (e) {
      info.textContent = message(e);
    } finally {
      button.disabled = false;
    }
  }

  let checking = 0;
  async function check() {
    const id = ++checking;
    const call = logForm.elements.call.value;
    logResult.replaceChildren(el('p', {}, t('Czytam logi…')));
    const part = (box, path, title, wait) => {
      box.replaceChildren(el('p', {}, wait));
      api(path, { call }).then((r) => list(title, r.findings), (e) => [el('p', {}, message(e))])
        .then((nodes) => { if (id === checking) box.replaceChildren(...nodes); });
    };
    part(netResult, '/api/online', t('Czy node działa?'), t('Sprawdzam, czy node działa…'));
    part(pastResult, '/api/history', t('Historia połączeń'), t('Przeszukuję starsze logi…'));
    try {
      const r = await api('/api/logs', { call });
      if (id !== checking) return;
      logResult.replaceChildren(...list(t('Co widać w najnowszych logach?'), r.findings), el('p', {}, aboutNode(r.call)),
        ...(r.entries.length ? [el('details', {}, el('summary', {}, t`Wpisy z logu (${r.entries.length}), hasła zamazane`), el('pre', {}, r.entries.join('\n')))] : []));
    } catch (e) {
      if (id === checking) logResult.replaceChildren(el('p', {}, message(e)));
    }
  }
  logForm.addEventListener('submit', check);

  const forget = () => { trust = null; form.querySelector('#trust').hidden = true; };
  for (const k of ['host', 'port']) f[k].addEventListener('input', forget);
  form.addEventListener('submit', () => { forget(); connect(); });
  form.querySelector('#trustYes').onclick = connect;
  form.querySelector('#disconnect').onclick = async () => {
    try { await api('/api/disconnect', {}); info.textContent = ''; } catch (e) { info.textContent = message(e); }
    poll();
  };
  const open = (call) => { logForm.elements.call.value = call; logs.scrollIntoView({ block: 'start' }); return check(); };
  const alerts = startAlerts({ box: view.querySelector('#alerts'), open });
  startOverview({ box: overviewBox, open });
  const checkup = startCheck({ box: view.querySelector('#check') });
  poll();
  return { check: open, mineChanged: () => { saved.update(getMine()); drawProfiles(); } };
}
