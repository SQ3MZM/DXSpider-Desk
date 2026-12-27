// Sprawdzenie serwera: samo przy pierwszym połączeniu z danym serwerem, potem na przycisk.
import { t } from './i18n.js';
import { api, el, message, table } from './api.js';

const MARK = { ok: [t('✓ działa'), 'good'], uwaga: [t('! uwaga'), ''], nie: [t('✕ nie działa'), 'bad'] };
const read = () => { try { return JSON.parse(localStorage.getItem('checked')) || []; } catch { return []; } };

export function startCheck({ box }) {
  const button = box.querySelector('button');
  const info = box.querySelector('#checkInfo');
  const place = box.querySelector('#checkTable');
  async function run(id) {
    button.disabled = true;
    info.textContent = t('Sprawdzam serwer…');
    place.replaceChildren();
    try {
      const { rows } = await api('/api/check', {});
      const bad = rows.filter((r) => r.state !== 'ok').length;
      info.textContent = bad ? t`Do przejrzenia: ${bad}.` : t('Wszystko gotowe, program zadziała tu w całości.');
      place.replaceChildren(table([t('Co'), t('Stan'), t('Wyjaśnienie')], rows.map((r) => el('tr', {}, el('td', {}, r.what), el('td', { className: MARK[r.state][1] }, MARK[r.state][0]), el('td', {}, r.text)))));
      if (id) localStorage.setItem('checked', JSON.stringify([...new Set([...read(), id])].slice(-50)));
    } catch (e) { info.textContent = message(e); }
    button.disabled = false;
  }
  button.onclick = () => run();
  return { first: (id) => { place.replaceChildren(); info.textContent = ''; if (!read().includes(id)) run(id); } };
}
