// Editor of two DXSpider files, and the files set aside (.usuniety-, .bak).
import { t } from '../public/i18n.js';
export const EDITABLE = { crontab: 'local_cmd/crontab', startup: 'scripts/startup' };
export const readFileCommand = (root, key) => `cd ${root} 2>/dev/null && { f=${EDITABLE[key]}; if [ -e "$f" ]; then sha256sum "$f" | cut -c1-64; head -c 200000 "$f"; else echo brak; fi; echo; echo '=====KONIEC'; }`;
export function parseFile(raw) {
  const at = raw.lastIndexOf('\n=====KONIEC');
  const nl = raw.indexOf('\n');
  if (at < 0) return null;
  return { mark: raw.slice(0, nl), text: raw.slice(nl + 1, Math.max(at, nl + 1)).replace(/\r/g, '').replace(/\n+$/, '') };
}

// Saves only if nobody has changed the file on the server in the meantime.
export const saveScript = (root, key, mark, text) => `cd ${root}
f=${EDITABLE[key]}
if [ -e "$f" ]; then teraz="$(sha256sum "$f" | cut -c1-64)"; else teraz=brak; fi
[ "$teraz" = '${mark}' ] || { echo 'Ktoś zmienił ten plik na serwerze, odkąd go otwarto. Otwórz go ponownie.'; exit 1; }
nowy="$(mktemp)"; trap 'rm -f "$nowy"' EXIT
printf '%s' '${Buffer.from(text ? `${text}\n` : '').toString('base64')}' | base64 -d > "$nowy"
${key === 'crontab' ? `perl -e 'my $n = 0; while (<STDIN>) { $n++; next if /^\\s*(#|$)/; my ($c) = /^\\s*(?:\\S+\\s+){5}(.+)$/ or next; eval "no strict; sub { $c }"; if ($@) { my $e = $@; $e =~ s/ at \\(eval.*//s; print "Wiersz $n: błąd w poleceniu: $e\\n"; exit 1 } }' < "$nowy"` : ':'}
if [ -e "$f" ]; then cp -p "$f" "$f.bak"; fi
cat "$nowy" > "$f"
cmp "$nowy" "$f"
echo ZAPISANO`;

// The same rules as in DXCron.pm: no "*/5" and no Sunday as 7.
export function checkCrontab(text) {
  const errors = [];
  const notes = [];
  const MONTHS = t('minuta 0-60, godzina 0-23, dzień 1-31, miesiąc 1-12, dzień tygodnia 0-6').split(', ');
  text.split('\n').forEach((l, i) => {
    if (/^\s*(#|$)/.test(l) || /^\s*LOCALE\s*=\s*(UTC|LOCAL)\s*$/i.test(l)) return;
    const f = /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/.exec(l);
    if (!f) { errors.push(t`Wiersz ${i + 1}: potrzeba pięciu pól czasu i polecenia.`); return; }
    [[0, 60], [0, 23], [1, 31], [1, 12], [0, 6]].forEach(([low, high], k) => {
      const v = f[k + 1];
      if (v === '*') return;
      const ok = v.split(',').every((x) => { const m = /^(\d+)(?:-(\d+))?$/.exec(x); return m && +m[1] >= low && +m[1] <= high && (m[2] === undefined || (+m[2] <= high && +m[2] >= +m[1])); });
      if (!ok) errors.push(t`Wiersz ${i + 1}: „${v}” jest złe. Dozwolone: ${MONTHS[k]}, z przecinkami i myślnikami, albo *.${v.includes('/') ? t(' DXSpider nie zna zapisu z „/”, wypisz minuty po przecinku.') : ''}`);
    });
    if (f[4] !== '*') notes.push(t`Wiersz ${i + 1}: DXSpider pomija miesiąc, więc polecenie ruszy w każdym miesiącu.`);
  });
  return { errors, notes };
}

const PARKED = /^(connect\/[A-Za-z0-9_-]+(\.bak)?\.usuniety-\d{14}|connect\/[A-Za-z0-9_-]+\.bak|filter\/[a-z0-9]+\/[A-Za-z0-9_-]+\.pl\.usuniety-\d{14}|local_cmd\/crontab\.bak|scripts\/startup\.bak|local_data\/motd\.bak)$/;
export const isParked = (f) => typeof f === 'string' && PARKED.test(f);
export const parkedCommand = (root) => `cd ${root} 2>/dev/null && { for f in connect/*.usuniety-* connect/*.bak filter/*/*.usuniety-* local_cmd/crontab.bak scripts/startup.bak local_data/motd.bak; do if [ -f "$f" ] || [ -L "$f" ]; then stat -c '%n %s %Y' "$f"; fi; done; echo '=====KONIEC'; }`;
export const parseParked = (raw) => (raw.includes('=====KONIEC') ? raw.split('\n').flatMap((l) => { const [file, size, time] = l.trim().split(' '); return isParked(file) ? [{ file, size: Number(size), time: Number(time) * 1000 }] : []; }).sort((a, b) => b.time - a.time) : null);

export function parkedTarget(file) {
  return file.replace(/\.usuniety-\d{14}$/, '').replace(/\.bak$/, '');
}
// .usuniety- goes back to its place if that is free; .bak swaps places with the current file, so nothing is lost.
export const unparkScript = (root, file) => {
  const to = parkedTarget(file);
  return `cd ${root}
[ -f '${file}' ] || { echo 'Tego pliku już nie ma.'; exit 1; }
${file.endsWith('.bak') ? `if [ -e '${to}' ]; then t="$(mktemp)"; trap 'rm -f "$t"' EXIT; cat '${to}' > "$t"; cat '${file}' > '${to}'; cat "$t" > '${file}'; else mv '${file}' '${to}'; fi` : `[ ! -e '${to}' ] || { echo '${to} już istnieje. Nic nie zostało zmienione.'; exit 1; }
mv '${file}' '${to}'`}
echo PRZYWROCONO`;
};
// A file that has disappeared in the meantime is not treated as an error.
export const dropScript = (root, files) => `cd ${root}\nrm -f -- ${[files].flat().map((f) => `'${f}'`).join(' ')}\necho USUNIETO`;
