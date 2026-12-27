// Karta znaku: wszystko o jednym użytkowniku lub nodzie. Ładuje się dopiero po otwarciu.
import { locale, t } from './i18n.js';
import { api, day, el, message, table } from './api.js';

const USER = [[t('Nowe hasło'), 'password'], [t('Usuń hasło'), 'noPassword'], [t('Zablokuj'), 'lock'], [t('Odblokuj'), 'unlock'], [t('Zarejestruj'), 'register'], [t('Wyrejestruj'), 'unregister'], [t('Uprawnienia'), 'privilege'], [t('Dodaj klucz SSH'), 'sshKey'], [t('Usuń klucz SSH'), 'noSshKey']];
const NODE = [[t('Zmień adres'), 'address'], [t('Moje hasło u niego'), 'theirPassword'], [t('Telnet albo SSH'), 'transport'], [t('Dodaj klucz SSH'), 'sshKey'], [t('Wyłącz link'), 'linkOff'], [t('Włącz link'), 'linkOn']];

export function startCard({ view, change, check, filter, write }) {
  const form = view.querySelector('form');
  const info = view.querySelector('#cardInfo');
  const place = view.querySelector('#cardBody');
  let turn = 0;
  const button = (text, onclick) => Object.assign(el('button', { type: 'button' }, text), { onclick });

  async function show() {
    const id = ++turn;
    const call = form.elements.call.value.trim().toUpperCase();
    if (!call) { info.textContent = t('Wpisz znak.'); place.replaceChildren(); return; }
    info.textContent = t('Czytam…');
    place.replaceChildren();
    try {
      const c = await api('/api/card', { call });
      if (id !== turn) return;
      const u = c.user;
      info.textContent = u ? (c.live ? '' : t`Dane z cotygodniowego zapisu bazy z ${new Date(c.saved).toLocaleString(locale())}, nowszych zmian może tu nie być.`) : t`${call} nie ma w bazie noda.`;
      const rows = [
        [t('Teraz'), c.online ? t`połączony od ${c.online.since}${c.online.address ? t`, adres ${c.online.address}` : ''}` : t('niepołączony')],
        ...(u ? [[t('Rodzaj'), `${u.type}${c.partner ? t(', Twój partner') : ''}`], [t('Imię i QTH'), [u.name, u.qth, u.locator].filter(Boolean).join(', ') || '–'], [t('Node domowy'), u.home || '–'], ['E-mail', u.email || '–'], [t('Ostatnio'), day(u.last)],
          [t('Konto'), [u.locked ? t('ZABLOKOWANE') : t('aktywne'), u.password ? t('ma hasło') : t('bez hasła'), u.registered ? t('zarejestrowane') : t('niezarejestrowane'), t`poziom uprawnień ${u.level}`].join(', ')]] : []),
        [t('Filtry spotów'), c.filters.map((f) => `${f.direction === 'in' ? t('przyjmowane') : t('wysyłane')}: ${f.rules ? f.rules.map((r) => `${r.type === 'reject' ? t('odrzuca') : t('tylko')} ${r.text}`).join('; ') : t('stary format')}`).join(' | ') || t('brak własnych')],
        [t('Blokady spotów'), c.blocks.join(', ') || t('brak')],
        [t('Ostatnie spoty'), c.spots.length ? t`${c.spots.length} z ostatniego tysiąca, najnowszy ${c.spots[0].freq} kHz ${c.spots[0].dx} o ${new Date(c.spots[0].time * 1000).toLocaleTimeString(locale())}` : t('żadnych w ostatnim tysiącu')],
      ];
      const node = c.partner || u?.node;
      place.replaceChildren(el('h4', {}, call), table([t('Co'), t('Stan')], rows.map((r) => el('tr', {}, ...r.map((x) => el('td', {}, x))))),
        el('p', { className: 'actions' }, ...(u ? [...(node ? NODE : []), ...USER, [t('Usuń'), node ? 'removeNode' : 'removeUser']].map(([t, a]) => button(t, () => change(call, a))) : []),
          ...(u ? [button(t('Ustaw filtr'), () => filter(call)), button(t('Napisz wiadomość'), () => write(call))] : []), button(t('Sprawdź połączenie w logach'), () => check(call))),
        ...(u?.visits.length ? [el('h4', {}, t('Ostatnie logowania')), table([t('Od'), t('Do')], u.visits.map((v) => el('tr', {}, el('td', {}, new Date(v.from * 1000).toLocaleString(locale())), el('td', {}, v.to ? new Date(v.to * 1000).toLocaleString(locale()) : '–'))))] : []));
    } catch (e) { if (id === turn) info.textContent = message(e); }
  }
  form.addEventListener('submit', show);
  return { load: () => { if (form.elements.call.value) show(); }, open: (call) => { form.elements.call.value = call; show(); } };
}
