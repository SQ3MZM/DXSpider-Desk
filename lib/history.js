// Historia połączeń ze wszystkich dzienników DXSpidera (log/rok/miesiąc.dat). Tylko odczyt.
import { locale, t } from '../public/i18n.js';
const STABLE = 60;

const base = (call) => call.replace(/-\d+$/, '');

// call i root muszą być sprawdzone wcześniej: trafiają do polecenia. „KONIEC” potwierdza, że odczyt doszedł do końca.
export function historyCommand(root, call) {
  const files = 'local_data/log/*/*.dat data/log/*/*.dat';
  return `cd ${root} && { ls ${files} 2>/dev/null; echo '=====HISTORIA'; LC_ALL=C nice grep -ahiE '\\^DX(Prot|Command)\\^${base(call)}(-[0-9]+)? +(connected from|disconnected)' ${files} 2>/dev/null | sort -n | uniq | tail -n 20000; echo '=====KONIEC'; }`;
}

const when = (t) => new Date(t * 1000).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = (t) => new Date(t * 1000).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });

export function sessions(text) {
  const all = new Map();
  for (const line of text.split('\n')) {
    const m = /^(\d{9,10})\^DX(?:Prot|Command)\^(\S+) +(?:connected from (\S+)|disconnected)/i.exec(line.trim());
    if (!m) continue;
    const call = m[2].toUpperCase();
    if (!all.has(call)) all.set(call, []);
    const list = all.get(call);
    const time = Number(m[1]);
    if (m[3]) list.push({ from: time, to: null, host: m[3].slice(0, 100) });
    else if (list.length && list.at(-1).to === null) list.at(-1).to = time;
  }
  return all;
}

export function history(raw, call, linked) {
  if (!raw.includes('=====KONIEC')) return null;
  const [names, text] = raw.split('=====HISTORIA');
  const months = names.split('\n').map((n) => /log\/(\d{4})\/(\d{2})\.dat$/.exec(n.trim())).filter(Boolean).map((m) => `${m[2]}.${m[1]}`);
  if (!months.length) return null;
  const order = [...new Set(months)].sort((a, b) => (a.slice(3) + a.slice(0, 2)).localeCompare(b.slice(3) + b.slice(0, 2)));

  const all = sessions(text);
  const mine = all.get(call) ?? [];
  const findings = [];
  if (mine.length) {
    const last = mine.at(-1);
    const stable = mine.filter((s, i) => (s.to === null ? i === mine.length - 1 && linked : s.to - s.from >= STABLE)).at(-1);
    if (linked) findings.push(t`Obecne połączenie: od ${when(last.from)}, z adresu ${last.host}.`);
    else if (stable) findings.push(t`Ostatnie dłuższe połączenie: od ${when(stable.from)} do ${when(stable.to)}, z adresu ${stable.host}.`);
    else findings.push(t('Nie widać żadnego połączenia, które na pewno trwało dłużej niż minutę.'));
    if (!linked && last !== stable) findings.push(t`Ostatnie połączenie w ogóle: ${when(last.from)}, z adresu ${last.host}, ${last.to === null ? t('bez wpisu o zakończeniu') : t`zakończone po ${last.to - last.from} s`}.`);
    findings.push(t`Wszystkich połączeń: ${mine.length}, pierwsze ${day(mine[0].from)}.`);
    const hosts = new Map();
    for (const s of mine) { hosts.delete(s.host); hosts.set(s.host, s.from); }
    if (hosts.size > 1) findings.push(t`Adresy od najnowszego: ${[...hosts].reverse().slice(0, 5).map(([h, t]) => `${h} (${day(t)})`).join(', ')}${hosts.size > 5 ? t` i ${hosts.size - 5} starszych` : ''}.`);
  } else findings.push(t`Nie ma śladu, żeby ${call} kiedykolwiek się połączył.`);

  const others = [...all].filter(([c, s]) => c !== call && s.length).sort((a, b) => b[1].at(-1).from - a[1].at(-1).from);
  if (others.length) findings.push(t`Podobne znaki: ${others.slice(0, 5).map(([c, s]) => t`${c} (ostatnio ${day(s.at(-1).from)}, z adresu ${s.at(-1).host})`).join(', ')}.`);
  findings.push(t`Przejrzane logi: od ${order[0]} do ${order.at(-1)}, plików: ${months.length}.`);
  return { call, findings };
}
