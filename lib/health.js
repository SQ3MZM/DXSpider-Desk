// Server status. Read only.
import { t } from '../public/i18n.js';
import { buildCommand } from './check.js';
import { parseState, sayState, sshState } from './nodekeys.js';
export const healthCommand = (root) => `cd ${root} 2>/dev/null && {
echo "CZAS $(date +%s)"
echo "SYSTEM $(cut -d' ' -f1 /proc/uptime)"
echo "OBCIAZENIE $(cut -d' ' -f1-3 /proc/loadavg) $(getconf _NPROCESSORS_ONLN)"
awk '/^MemTotal|^MemAvailable/ {printf "%s%s ", $1, $2} END {print ""}' /proc/meminfo | sed 's/^/PAMIEC /'
df -Pk ${root}/local_data | tail -n 1 | awk '{print "DYSK " $2 " " $4}'
for p in $(pgrep -f 'cluster[.]pl'); do if [ "$(readlink /proc/$p/exe | grep -c perl)" = 1 ]; then echo "PROCES $(ps -o pid=,etimes=,rss= -p "$p")"; fi; done
echo "LOGI $(du -sk local_data/debug local_data/log 2>/dev/null | awk '{s += $1} END {print s + 0}')"
grep -hoE "[$]version = '[^']*'" perl/Version.pm | sed "s/^./WERSJA /"
${buildCommand}
g() { GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0 timeout 12 git -c safe.directory='*' "$@" 2>/dev/null; }
if [ -d .git ] && command -v git >/dev/null; then
b="$(g rev-parse --abbrev-ref HEAD)"; echo "GALAZ $b"; echo "MAM $(g rev-parse HEAD) $(g log -1 --format=%ct)"
echo "JEST $(g ls-remote origin "refs/heads/$b" | cut -f1)"
echo "ZMIENIONE $(g status --porcelain --untracked-files=no | wc -l)"
fi
${sshState}
f="$(ls -d local_data/debug/[0-9]*/[0-9]*.dat 2>/dev/null | sort | tail -n 1)"
if [ -n "$f" ]; then tail -c 20000000 "$f" | grep -aiE "error|can.t |cannot|syntax|uncaught|out of memory|not a (hash|array|code) ref|permission denied|uninitiali[sz]ed" | grep -aivE "RING: |passw|CMD:|PC[0-9]+\\^|DX de |<[-=]|[-=]>" | tail -n 2000 | sed 's/^/BLAD /'; fi
echo '=====KONIEC'; }`;

export function parseHealth(raw, now = Date.now()) {
  if (!raw.includes('=====KONIEC')) return null;
  const rows = raw.split('\n').map((l) => /^([A-Z]+) (.*)$/.exec(l)).filter(Boolean);
  const all = (k) => rows.filter((r) => r[1] === k).map((r) => r[2].trim());
  const nums = (k) => (all(k)[0] ?? '').split(/\s+/).map(Number);
  const memory = Object.fromEntries((all('PAMIEC')[0] ?? '').split(' ').filter(Boolean).map((x) => x.split(':')).map(([k, v]) => [k, Number(v) * 1024]));
  const version = Object.fromEntries(all('WERSJA').map((x) => /^(\w+) = '(.*)'$/.exec(x)).filter(Boolean).map((m) => [m[1], m[2]]));
  const [mine, mineTime] = (all('MAM')[0] ?? '').split(' ');
  const newest = all('JEST')[0] ?? '';
  // The same error with different numbers is one entry with a counter.
  const errors = new Map();
  for (const line of all('BLAD')) {
    const m = /^(\d+)\^(.*)$/.exec(line);
    const text = (m ? m[2] : line).slice(0, 300);
    const key = text.replace(/\d+/g, '#');
    const old = errors.get(key);
    errors.set(key, { text, count: (old?.count ?? 0) + 1, last: m ? Number(m[1]) : old?.last ?? null });
  }
  const [load1, , , cores] = nums('OBCIAZENIE');
  const [total, free] = nums('DYSK');
  const out = {
    processes: all('PROCES').map((x) => x.split(/\s+/).map(Number)).map(([pid, up, rss]) => ({ pid, up, memory: rss * 1024 })),
    uptime: nums('SYSTEM')[0], load: load1, cores, memory: { total: memory.MemTotal, free: memory.MemAvailable },
    disk: { total: total * 1024, free: free * 1024 }, logs: nums('LOGI')[0] * 1024, clock: Math.round(nums('CZAS')[0] - now / 1000),
    version: { version: version.version, build: all('BUILD')[0], branch: all('GALAZ')[0] ?? '', date: Number(mineTime) || null, update: mine && newest ? mine !== newest : null, changed: nums('ZMIENIONE')[0] || 0 },
    ssh: sayState(parseState(all)),
    errors: [...errors.values()].sort((a, b) => (b.last ?? 0) - (a.last ?? 0)).slice(0, 30),
  };
  return { ...out, advice: advise(out) };
}

function advise(h) {
  const out = [];
  if (!h.processes.length) out.push(t('Nie widzę procesu DXSpidera (cluster.pl).'));
  if (h.processes.length > 1) out.push(t`Działa kilka procesów cluster.pl (${h.processes.length}). To normalne tylko wtedy, gdy masz na serwerze więcej niż jeden node.`);
  if (h.disk.free < 1e9 || h.disk.free / h.disk.total < 0.05) out.push(t('Kończy się miejsce na dysku.'));
  if (h.memory.free / h.memory.total < 0.1) out.push(t('Zostało mało wolnej pamięci.'));
  if (h.load > h.cores * 1.5) out.push(t('Serwer jest mocno obciążony.'));
  if (Math.abs(h.clock) > 60) out.push(t`Zegar serwera różni się od tego komputera o ${Math.abs(h.clock)} s. Spoty mogą mieć zły czas.`);
  if (h.version.update) out.push(t('W repozytorium DXSpidera jest nowsza wersja.'));
  return out;
}
