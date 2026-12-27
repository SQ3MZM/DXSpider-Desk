// Messages: the welcome text (motd file), announcements and the sysop's mail.
import { t } from '../public/i18n.js';
import { ascii } from '../public/generate.js';

export const motdCommand = (root) => `cd ${root}/local_data 2>/dev/null && { if [ -f motd ]; then head -c 20000 motd; fi; echo; echo '=====KONIEC'; ls motd_* 2>/dev/null; }`;
export function parseMotd(raw) {
  const at = raw.lastIndexOf('\n=====KONIEC');
  if (at < 0) return null;
  return { text: raw.slice(0, at).replace(/\r/g, '').replace(/\n+$/, ''), others: raw.slice(at + 12).split('\n').map((x) => x.trim()).filter((x) => /^motd_\w+$/.test(x)) };
}

// Telnet from various programs: no diacritics and no control characters.
export function plain(raw, { lines = 40, chars = 4000 } = {}) {
  const text = ascii(String(raw ?? '')).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[ \n]+$/, '');
  if (text.length > chars || text.split('\n').length > lines) return { error: t`Tekst jest za długi. Najwyżej ${lines} wierszy i ${chars} znaków.` };
  const bad = /[^\n\x20-\x7e]/u.exec(text);
  return bad ? { error: t`Tego znaku nie można użyć: ${bad[0]}` } : { text };
}

export const motdScript = (root, text) => `cd ${root}/local_data
if [ -e motd ]; then cp -p motd motd.bak; fi
printf '%s' '${Buffer.from(text ? `${text}\n` : '').toString('base64')}' | base64 -d > motd
chmod a+r motd
echo ZAPISANO`;

export const mailCommand = (root) => `cd ${root}/msg 2>/dev/null && { for f in m[0-9]*; do if [ -f "$f" ]; then head -n 1 "$f" | tr -d '\\r'; fi; done | tail -n 2000; echo '=====KONIEC'; }`;
// Private mail between other users is not shown.
export function parseMail(raw, sysop) {
  if (!raw.includes('=====KONIEC')) return null;
  const own = [sysop, 'SYSOP'];
  return raw.split('\n').flatMap((l) => {
    const f = l.startsWith('=== ') && l.slice(4).split('^');
    if (!f || f.length < 8 || !/^\d+$/.test(f[0])) return [];
    const m = { id: Number(f[0]), to: f[1], from: f[2], time: Number(f[3]), private: f[4] === '1', subject: f[5], read: f[7] === '1', deleted: f[9] === '1' };
    return !m.deleted && (!m.private || own.includes(m.to) || own.includes(m.from)) ? [m] : [];
  }).sort((a, b) => b.id - a.id).slice(0, 300);
}
export const letterCommand = (root, id) => `head -c 50000 ${root}/msg/m${String(id).padStart(6, '0')} 2>/dev/null`;

// DXSpider would run a line starting with "/" as a command, so it gets a leading space.
export const bodyLines = (text) => text.split('\n').map((l) => (/^\s*$/.test(l) ? ' ' : l.replace(/^\//, ' /')));
