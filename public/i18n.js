// Język programu. Tekst w kodzie jest po polsku, t`…` zamienia go na angielski, gdy taki wybrano.
import { EN, SCRIPTS } from './en.js';

let lang = 'pl';
// W przeglądarce: zapamiętany wybór, a bez niego język przeglądarki. Na serwerze język przychodzi z zapytaniem.
try { lang = localStorage.getItem('lang') || (/^pl/i.test(navigator.language) ? 'pl' : 'en'); } catch { /* serwer i testy: polski */ }

export const language = () => lang;
export const setLanguage = (l) => { lang = l === 'en' ? 'en' : 'pl'; };
export const locale = () => (lang === 'en' ? 'en-GB' : 'pl-PL');
export const comma = (number) => (lang === 'en' ? String(number) : String(number).replace('.', ','));
export const headers = () => ({ 'Content-Type': 'application/json', 'X-Language': lang });

export function t(text, ...values) {
  const key = typeof text === 'string' ? text : text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  const found = lang === 'en' && Object.hasOwn(EN, key) ? EN[key] : key;
  return typeof text === 'string' ? found : found.replace(/\{(\d+)\}/g, (all, i) => (i < values.length ? String(values[i]) : all));
}
export const said = (answer) => (lang === 'en' ? SCRIPTS.reduce((a, [pl, en]) => a.replaceAll(pl, () => en), answer) : answer);

// Stałe napisy strony.
export function translatePage(root = document) {
  if (lang === 'pl') return;
  document.documentElement.lang = lang;
  const swap = (s) => { const key = s.replace(/\s+/g, ' ').trim(); return key && Object.hasOwn(EN, key) ? s.replace(s.trim(), () => EN[key]) : s; };
  const walk = document.createTreeWalker(root.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const n = walk.currentNode; const s = swap(n.data); if (s !== n.data) n.data = s; }
  for (const e of root.querySelectorAll('[placeholder], [aria-label]')) for (const a of ['placeholder', 'aria-label']) if (e.hasAttribute(a)) e.setAttribute(a, swap(e.getAttribute(a)));
}
