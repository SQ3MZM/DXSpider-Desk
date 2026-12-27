// Numer wersji na dole strony i właściwa strona pomocy.
import { api } from './api.js';
import { language } from './i18n.js';

export async function showVersion({ foot, help }) {
  help.href = language() === 'pl' ? 'pomoc.html' : 'help.html';
  try { foot.textContent = `DXSpider Desk ${(await api('/api/version', {})).version}`; } catch { /* bez numeru wersji program działa tak samo */ }
}
