// DXSpider restart and update. A restart is the ordinary shutdown command; a supervisor (systemd or inittab) starts it again.
// Without a supervisor we refuse, because DXSpider would stay switched off.
import { t } from '../public/i18n.js';
export const superviseCommand = (root) => `cd ${root} 2>/dev/null && {
p="$(tr -dc 0-9 < local_data/cluster.lck 2>/dev/null)"
if [ -n "$p" ] && [ -d "/proc/$p" ]; then echo "PID $p"
c="$(sed -n 's/^[0-9]*:[^:]*://p' "/proc/$p/cgroup" | grep '[.]service' | head -n 1)"
u="$(echo "$c" | tr / '\\n' | grep '[.]service$' | grep -v '^user@' | tail -n 1)"
if [ -n "$u" ]; then s=""; case "$c" in */user@*) s="--user";; esac
export XDG_RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
echo "USLUGA $u $(systemctl $s show -p Restart "$u" 2>/dev/null | cut -d= -f2) $s"; fi
fi
if grep -qsE '^[^#]*:respawn:.*cluster[.]pl' /etc/inittab; then echo 'INITTAB'; fi
echo '=====KONIEC'; }`;

export function parseSupervise(raw) {
  if (!raw.includes('=====KONIEC')) return null;
  const pid = Number(/^PID (\d+)$/m.exec(raw)?.[1]) || null;
  const [, unit, mode, user] = /^USLUGA (\S+) (\S*) ?(--user)?$/m.exec(raw) ?? [];
  const inittab = /^INITTAB$/m.test(raw);
  // shutdown ends the program without an error, so on-failure would not bring it back.
  const comesBack = inittab || ['always', 'on-success'].includes(mode);
  const why = !pid ? t('Nie widzę działającego DXSpidera w tym katalogu.') : comesBack ? '' : unit ? t`Usługa ${unit} ma ustawione Restart=${mode || '?'}, więc po wyłączeniu DXSpider sam by nie wstał.` : t('DXSpider nie działa jako usługa systemowa, więc po wyłączeniu sam by nie wstał.');
  return { pid, unit: unit ?? null, user: Boolean(user), comesBack, why };
}

const git = `g() { GIT_TERMINAL_PROMPT=0 timeout 60 git "$@"; }`;
// Checks for changes and downloads them. Does not touch the program files yet.
export const checkScript = (root) => `cd ${root}
${git}
[ -d .git ] || { echo 'DXSpider nie był zainstalowany przez git. Zaktualizuj go ręcznie.'; exit 1; }
[ -O .git ] && [ -w .git/objects ] && [ -w perl/cluster.pl ] || { echo "Pliki DXSpidera należą do innego użytkownika ($(stat -c %U .git)). Połącz się przez SSH na jego konto."; exit 1; }
b="$(g rev-parse --abbrev-ref HEAD)"
[ "$b" != HEAD ] || { echo 'Repozytorium nie jest na żadnej gałęzi. Zaktualizuj ręcznie.'; exit 1; }
# A removed sample connect script does not get in the way of an update.
z="$(g status --porcelain --untracked-files=no | grep -v '^ D connect/' | cut -c4- | head -n 10)"
[ -z "$z" ] || { echo "Na serwerze są ręcznie zmienione pliki programu, więc aktualizacja mogłaby je popsuć: $(echo "$z" | tr '\\n' ' ')"; exit 1; }
g fetch -q origin "$b" || { echo 'Nie udało się pobrać zmian z internetu.'; exit 1; }
g merge-base --is-ancestor HEAD FETCH_HEAD || { echo 'Twoja wersja ma własne zmiany w historii. Zaktualizuj ręcznie.'; exit 1; }
echo "MAM $(g rev-parse HEAD)"
echo "NOWA $(g rev-parse FETCH_HEAD)"
echo "ILE $(g rev-list --count HEAD..FETCH_HEAD)"
g log --format='ZMIANA %s' -n 12 HEAD..FETCH_HEAD`;
export function parseCheck(out) {
  const [, from] = /^MAM ([0-9a-f]{40})$/m.exec(out) ?? [];
  const [, to] = /^NOWA ([0-9a-f]{40})$/m.exec(out) ?? [];
  const count = Number(/^ILE (\d+)$/m.exec(out)?.[1] ?? NaN);
  return from && to && !Number.isNaN(count) ? { from, to, count, changes: [...out.matchAll(/^ZMIANA (.+)$/gm)].map((m) => m[1].slice(0, 120)) } : null;
}
export const updateScript = (root, { from, to }) => `cd ${root}
${git}
[ "$(g rev-parse HEAD)" = ${from} ] || { echo 'Wersja na serwerze zmieniła się w międzyczasie.'; exit 1; }
# Modules that compiled before the change must still compile after it. DXSpider keeps running.
pliki="$(g diff --name-only ${from} ${to} -- 'perl/*.pm')"
dobre() { for f in $pliki; do if [ -f "$f" ] && timeout 20 perl -Ilocal -Iperl -c "$f" >/dev/null 2>&1; then echo "$f"; fi; done; }
przed="$(dobre)"
g merge -q --ff-only ${to}
po="$(dobre)"
for f in $przed; do
  if [ -f "$f" ] && ! echo "$po" | grep -qxF "$f"; then
    echo "Nowa wersja ma błąd w $f: $(perl -Ilocal -Iperl -c "$f" 2>&1 | head -n 2 | tr '\n' ' ')"
    g reset -q --keep ${from}; exit 1
  fi
done
echo ZMIENIONO`;
// --keep leaves manually changed files alone: it refuses if there is a conflict.
export const revertScript = (root, { from }) => `cd ${root}\n${git}\ng reset -q --keep ${from}\necho COFNIETO`;

// A watchdog for the duration of the update: systemd gives up after a few quick crashes, so the version has to be rolled back right after the second failed start.
// Ends once the new process has survived 12 seconds.
export const guardScript = (root, { from }, { unit, user }) => `cd ${root}
${git}
export XDG_RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
ile() { systemctl ${user ? '--user ' : ''}show -p NRestarts '${unit}' 2>/dev/null | cut -d= -f2; }
trap '' HUP PIPE
n0="$(ile)"; [ -n "$n0" ] || { echo BEZ_STRAZNIKA; exit 0; }
i=0; spokoj=0
while [ $i -lt 400 ]; do
  i=$((i+1)); sleep 0.2; n="$(ile)"; r=$(( \${n:-$n0} - n0 ))
  if [ $r -ge 2 ]; then g reset -q --keep ${from}; echo COFNIETO; exit 0; fi
  if [ $r -eq 1 ]; then spokoj=$((spokoj+1)); [ $spokoj -lt 60 ] || break; fi
done
echo SPOKOJ`;
