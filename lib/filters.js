// Filtry spotów: odczyt zapisanych plików i kolejność komend.
import { t } from '../public/i18n.js';
export const filtersCommand = (root) => `cd ${root}/filter/spots 2>/dev/null && { for f in *.pl; do if [ -f "$f" ]; then echo "=====PLIK $f"; head -c 20000 "$f"; echo; fi; done; echo '=====KONIEC'; }`;

export function parseFilters(raw) {
  if (!raw.includes('=====KONIEC')) return null;
  return raw.split('=====KONIEC')[0].split('=====PLIK ').slice(1).map((part) => {
    const name = part.split('\n')[0].trim();
    const input = /^in_/i.test(name);
    const file = name.replace(/^in_/i, '').replace(/\.pl$/i, '');
    const call = /_default$/i.test(file) ? file.toLowerCase() : file.toUpperCase();
    let rules = null;
    try {
      const data = JSON.parse(part.slice(part.indexOf('\n')));
      rules = Object.keys(data).filter((k) => /^filter\d$/.test(k)).sort().flatMap((k) => ['reject', 'accept'].flatMap((t) => (data[k][t]?.user ? [{ type: t, text: String(data[k][t].user) }] : [])));
    } catch { /* stary format w Perlu: tylko informacja, że jest */ }
    return { call, direction: input ? 'in' : 'out', rules };
  });
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function filterCommands({ call, input }, { reject, accept }) {
  const updated = new RegExp(`^Filter \\d updated for ${input ? '(in_)?' : ''}${esc(call)}`, 'i');
  const clear = { command: `clear/spots ${call}${input} all`, expect: new RegExp(`Filter all deleted for ${esc(call)}`, 'i') };
  const pass = { command: `accept/spots ${call}${input} 1 all`, expect: updated };
  // Samo clear/spots usuwa plik, ale połączony partner trzyma stary filtr. „accept all” zdejmuje go od razu.
  if (!reject && !accept) return [clear, pass, clear];
  return [clear, ...(reject ? [{ command: `reject/spots ${call}${input} 1 ${reject}`, expect: updated }] : []), ...(accept ? [{ command: `accept/spots ${call}${input} 1 ${accept}`, expect: updated }] : [])];
}

// Z odpowiedzi show/prefix: "SP CC: 269 IZ: 28 CZ: 15 LL: ... (SP, Poland-SP)".
export function countryName(lines, code) {
  const line = lines.find((l) => l.startsWith(`${code} CC: `));
  return line ? (/\([^,]+, ([^)]+)\)?/.exec(line)?.[1].trim() ?? t('nieznany')) : null;
}
