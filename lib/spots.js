// Spots and blocks. We read DXSpider's files, because only they show the node and the spotter's address; changes go through commands.
import { t } from '../public/i18n.js';
import { isIP } from 'node:net';

export const spotsCommand = (root) => `cd ${root}/local_data/spots 2>/dev/null && { ls -d [0-9]*/[0-9]*.dat 2>/dev/null | sort | tail -n 2 | while read -r f; do tail -n 1000 "$f"; done; echo '=====KONIEC'; }`;

// Line fields: frequency^callsign^time^comment^spotter^country^spotter's country^node^(6 fields)^IP address
export function parseSpots(raw) {
  if (!raw.includes('=====KONIEC')) return null;
  return raw.split('\n').flatMap((l) => {
    const f = l.split('^');
    if (f.length < 8 || !/^\d+(\.\d+)?$/.test(f[0]) || !/^\d+$/.test(f[2])) return [];
    return [{ freq: Number(f[0]), dx: f[1], time: Number(f[2]), comment: f[3].trim(), by: f[4], node: f[7], ip: isIP(f[14] ?? '') ? f[14] : '' }];
  }).sort((a, b) => b.time - a.time).slice(0, 1000);
}

export const LISTS = {
  get spotter() { return { file: 'badspotter', who: t('nadawca'), effect: t('spoty i ogłoszenia od niego przestaną przechodzić przez Twój node. Dotyczy to też jego końcówek, np. -1') }; },
  get dx() { return { file: 'baddx', who: t('znak DX'), effect: t('spoty z tym znakiem przestaną przechodzić przez Twój node') }; },
  get node() { return { file: 'badnode', who: 'node', effect: t('spoty nadane na nim przestaną przechodzić przez Twój node. Dotyczy to wszystkich jego końcówek') }; },
  get word() { return { file: 'badword', who: t('słowo'), effect: t('spoty, ogłoszenia i rozmowy z tym słowem od użytkowników Twojego noda będą odrzucane. DXSpider łapie też dłuższe słowa, które się tak zaczynają, i zapis z powtórzonymi literami') }; },
  get ip() { return { file: 'badip', who: t('adres IP'), effect: t('nikt z tego adresu nie zaloguje się do Twojego noda, a spoty z tego adresu nie przejdą') }; },
};
export const base = (call) => /^(?:\w+\/)?\w+/.exec(call)?.[0] ?? call;

function goodIp(v) {
  const [address, bits, more] = v.split('/');
  const family = isIP(address);
  if (!family || more !== undefined || /^(127\.|0\.|::1?$)/.test(address)) return false;
  return bits === undefined || (/^\d{1,3}$/.test(bits) && (family === 4 ? +bits >= 16 && +bits <= 32 : +bits >= 32 && +bits <= 128));
}

// Returns a command with its expected answer, or null for bad input.
export function blockCommand({ list, value, on }) {
  if (!Object.hasOwn(LISTS, list)) return null;
  const { file } = LISTS[list];
  const verb = on ? 'set' : 'unset';
  let v = String(value ?? '').trim();
  if (list === 'ip') {
    v = v.toLowerCase();
    if (!goodIp(v)) return null;
    return { value: v, command: `${verb}/badip ${v}`, expect: on ? /^set\/badip: added \d+ entries|exists, not added$/ : /^unset\/badip: '.*' (removed from|not found in) / };
  }
  v = v.toUpperCase();
  // A shorter word would hit ordinary abbreviations and callsigns.
  if (list === 'word') return /^(?=.*[A-Z])[A-Z0-9]{3,30}$/.test(v) ? { value: v, command: `${verb}/badword ${v}`, expect: on ? new RegExp(`^BadWord ${v}(:.*already defined| added)`) : new RegExp(`^BadWord ${v}(:.*not defined| removed)`) } : null;
  // DXSpider strips the suffix here by itself; it does not for nodes.
  if (list !== 'node') v = v.replace(/[/-]\d+$/, '');
  if (!/^(?=.*[A-Z])[A-Z0-9][A-Z0-9/-]{1,18}[A-Z0-9]$/.test(v)) return null;
  return { value: v, command: `${verb}/${file} ${v}`, expect: on ? new RegExp(`^${v} (already exists in|added to) ${file}`) : new RegExp(`^${v} (removed from|not in) ${file}`) };
}

// Same as DXSpider: from the start of a word, with repeated letters and gaps between them. It treats O and 0, and I and 1, as the same.
export function hasWord(text, word) {
  const letters = [...word.toUpperCase().replaceAll('0', 'O').replaceAll('1', 'I')].filter((c, i, a) => c !== a[i - 1]);
  return new RegExp(`\\b${letters.map((c) => ({ O: '[O0]', I: '[I1]' })[c] ?? c).join('+[\\s\\W]*')}`).test(text.toUpperCase());
}

export const listsCommand = (root) => `cd ${root}/local_data 2>/dev/null && { for f in badspotter badspotter.* baddx baddx.* badnode badnode.* badip badip.* badword badword.*; do
if [ -f "$f" ]; then case "$f" in *.bak*|*.backup*|*.old*|*.disabled*|*.orig*|*.save*|*~) ;; *) echo "=====PLIK $f $(grep -c . "$f")"; case "$f" in badip.local|bad[dnsw]*) head -c 300000 "$f"; echo;; esac;; esac; fi; done; for f in badspotter baddx badnode badword; do if [ -f "${root}/initial_data/$f" ]; then echo "=====ZESTAW $f"; head -c 300000 "${root}/initial_data/$f"; echo; fi; done; echo '=====KONIEC'; }`;

const hashItems = (body) => [...body.matchAll(/^\s*['"]?([\w/-]+)['"]?\s*=>\s*['"]?(\d+)['"]?/gm)].filter((m) => m[1] !== 'name').map((m) => ({ value: m[1], since: Number(m[2]) }));

// kit: whether the entry is in the set that ships with DXSpider; undefined when unknown.
export function parseLists(raw) {
  if (!raw.includes('=====KONIEC')) return null;
  const out = { spotter: [], dx: [], node: [], ip: [], word: [], others: [] };
  const [mine, ...bundled] = raw.split('=====ZESTAW ');
  for (const part of mine.split('=====PLIK ').slice(1)) {
    const [head, ...rest] = part.split('=====KONIEC')[0].split('\n');
    const [file, count] = head.split(' ');
    const list = Object.keys(LISTS).find((k) => LISTS[k].file === file.split('.')[0]);
    const body = rest.join('\n');
    // External address lists can be huge and nothing can be removed from them with a command, so we only count them.
    if (list === 'ip' && file !== 'badip.local') { out.others.push({ file, count: Number(count) }); continue; }
    if (body.includes('=>')) {
      out[list].push(...hashItems(body));
    } else for (const line of rest) for (const v of line.replace(/(^|\s)#.*$/, '').split(/\s+/).filter(Boolean)) out[list].push({ value: v, since: null });
  }
  for (const k of Object.keys(LISTS)) out[k] = [...new Map(out[k].map((x) => [x.value, x])).values()].sort((a, b) => a.value.localeCompare(b.value));
  for (const part of bundled) {
    const list = Object.keys(LISTS).find((k) => LISTS[k].file === part.split('\n')[0].trim());
    const kit = new Set(hashItems(part).map((x) => x.value));
    if (list && kit.size) for (const x of out[list]) x.kit = kit.has(x.value);
  }
  return out;
}
