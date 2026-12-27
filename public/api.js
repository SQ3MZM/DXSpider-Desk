// Small helpers shared by the views that talk to the program.
import { locale, comma, headers, t } from './i18n.js';
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
export const api = async (path, body) => {
  const res = await fetch(path, !body ? { headers: headers() } : { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
};
export const message = (e) => (e instanceof TypeError ? t('Program został zamknięty. Uruchom go ponownie.') : e.message);
export const day = (seconds) => (seconds ? new Date(seconds * 1000).toLocaleDateString(locale()) : '–');
export const table = (heads, rows) => el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...rows)));
// A question with Yes/Cancel buttons at the given place on the page.
export function ask(place, question, yes) {
  const ok = el('button', { type: 'button', className: 'main' }, t('Tak'));
  const no = el('button', { type: 'button' }, t('Anuluj'));
  no.onclick = () => place.replaceChildren();
  ok.onclick = () => { place.replaceChildren(); yes(); };
  place.replaceChildren(el('p', {}, question), ok, ' ', no);
  ok.focus();
}
export const size = (b) => comma(b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} kB`);
