// Lista użytkowników. Ładuje się dopiero po otwarciu zakładki.
import { locale, t } from './i18n.js';
import { api, day, el, message, table } from './api.js';

const LIMIT = 200;
const CALL = /^\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-[1-9]\d?)?$/;
const YEAR = 365 * 24 * 3600;
const FILTERS = {
  online: [t('Teraz połączeni'), (u) => u.online],
  all: [t('Wszyscy'), () => true],
  old: [t('Bez logowania od roku'), (u, now) => !u.online && u.last && now - u.last > YEAR],
  locked: [t('Zablokowani'), (u) => u.locked],
  password: [t('Z hasłem'), (u) => u.password],
  open: [t('Bez hasła'), (u) => u.known && !u.password],
};

export function startUsers({ view, change, card }) {
  const form = view.querySelector('form');
  const info = view.querySelector('#usersInfo');
  const place = view.querySelector('#usersTable');
  const { q, show } = form.elements;
  let users = [];
  let asked = 0;
  let timer;
  for (const [value, [label]] of Object.entries(FILTERS)) show.append(el('option', { value }, label));

  function draw() {
    const text = q.value.trim().toUpperCase();
    const now = Date.now() / 1000;
    clearTimeout(timer);
    asked++;
    const found = users.filter((u) => !text || `${u.call} ${u.name} ${u.qth}`.toUpperCase().includes(text));
    let hits = found.filter((u) => FILTERS[show.value][1](u, now));
    // Szukany znak pokazujemy także wtedy, gdy nie pasuje do wybranej grupy.
    const wider = Boolean(text) && !hits.length && found.length > 0;
    if (wider) hits = found;
    if (CALL.test(text) && !users.some((u) => u.call === text)) timer = setTimeout(() => ask(text), 600);
    const rows = hits.slice(0, LIMIT).map((u) => {
      const edit = el('button', { type: 'button', ariaLabel: t`Zmień ${u.call}` }, t('Zmień'));
      edit.onclick = () => change(u.call);
      const marks = [u.fresh && t('odczytany wprost z noda'), u.node && 'node', u.locked && t('zablokowany'), u.password && t('hasło'), u.registered && t('zarejestrowany')].filter(Boolean).join(', ');
      const name = el('button', { type: 'button', className: 'link', title: t('Karta znaku') }, u.call);
      name.onclick = () => card(u.call);
      return el('tr', {}, el('td', {}, name), el('td', {}, u.name), el('td', {}, u.qth), el('td', { className: u.online ? 'good' : '' }, u.online ? t`od ${u.online}` : day(u.last)), el('td', {}, u.address || ''), el('td', {}, marks), el('td', {}, edit));
    });
    place.replaceChildren(...(wider ? [el('p', { className: 'hint' }, t`W grupie „${FILTERS[show.value][0]}” nikogo takiego nie ma. Pokazuję ze wszystkich.`)] : []), rows.length ? table([t('Znak'), t('Imię'), 'QTH', t('Ostatnio'), t('Adres IP'), t('Uwagi'), ''], rows) : el('p', {}, t('Nikogo takiego nie ma.')), ...(hits.length > LIMIT ? [el('p', { className: 'hint' }, t`Pokazuję ${LIMIT} z ${hits.length}. Zawęź wyszukiwanie.`)] : []));
  }

  async function ask(call) {
    const id = asked;
    let user = null;
    try { ({ user } = await api('/api/user', { call })); } catch { return; }
    if (!user || users.some((u) => u.call === call)) return;
    users.push({ last: null, fresh: true, ...user });
    if (id === asked) draw();
  }

  async function load() {
    info.textContent = t('Czytam listę z serwera…');
    try {
      const r = await api('/api/users', {});
      users = r.users;
      if (r.live) info.textContent = t('Stan na teraz, prosto z bazy noda.');
      else if (r.saved) info.textContent = t`Połączeni: stan na teraz. Reszta: z zapisu bazy z ${new Date(r.saved).toLocaleString(locale())}. DXSpider robi go zwykle raz w tygodniu, więc nowszych zmian może tu nie być.`;
      else info.textContent = t('Widać tylko połączonych. Nie udało się odczytać bazy użytkowników na serwerze.');
      draw();
    } catch (e) { info.textContent = message(e); place.replaceChildren(); }
  }
  form.addEventListener('input', () => { if (users.length) draw(); });
  form.addEventListener('submit', load);
  return { load };
}
