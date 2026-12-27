// Version number at the bottom of the page and the right help page.
import { api } from './api.js';
import { language } from './i18n.js';

export async function showVersion({ foot, help }) {
  help.href = language() === 'pl' ? 'pomoc.html' : 'help.html';
  try { foot.textContent = `DXSpider Desk ${(await api('/api/version', {})).version}`; } catch { /* the program works the same without the version number */ }
}
