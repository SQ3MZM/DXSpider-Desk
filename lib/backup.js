// Backup of the node's settings on the server, in the home directory of the SSH login. It contains passwords, so only the owner can read it.
import { t } from '../public/i18n.js';
const LIVE_COPY = 'use strict; my ($from,$to)=@ARGV; my $d=DBI->connect("dbi:SQLite:dbname=$from","","",{RaiseError=>1,ReadOnly=>1}); $d->sqlite_busy_timeout(5000); $d->sqlite_backup_to_file($to); my $c=DBI->connect("dbi:SQLite:dbname=$to","","",{RaiseError=>1}); my ($ok)=$c->selectrow_array("pragma integrity_check"); die "kopia bazy jest uszkodzona" unless $ok eq "ok"; my ($n)=$c->selectrow_array("select count(*) from users"); die "kopia bazy jest pusta" unless $n;';

// The directory name comes from the program's old name (Cluster Agent) and has to stay: otherwise older backups would vanish from the list.
// Each node on the server has its own backup directory, so a file from another node is never restored. Plain /spider gets no suffix.
export const folderOf = (root) => `cluster-agent-kopie${root === '/spider' ? '' : root.replace(/[^A-Za-z0-9]+/g, '-')}`;

export const backupScript = (root) => `umask 077
d="$HOME/${folderOf(root)}"
mkdir -p "$d"; chmod 700 "$d"
n="$(date +%Y%m%d-%H%M%S)-$$"
t="$(mktemp -d "$d/.robocza.XXXXXX")"
trap 'rm -rf "\${t:?}"' EXIT
cd ${root}
set --
for f in connect local local_cmd filter local_data/user_json; do if [ -e "$f" ]; then set -- "$@" "$f"; fi; done
potrzeba="$(du -skcL "$@" local_data/dxusers.db local_data/users.v3j 2>/dev/null | tail -n 1 | cut -f 1)"
wolne="$(df -Pk "$d" | tail -n 1 | awk '{print $4}')"
if [ "$wolne" -lt $((potrzeba * 2 + 102400)) ]; then echo 'Za mało miejsca na dysku serwera.'; exit 1; fi
baza=brak
if [ -f local_data/dxusers.db ]; then
  perl -MDBI -e '${LIVE_COPY}' local_data/dxusers.db "$t/dxusers.db"
  baza=jest
fi
if [ -f local_data/users.v3j ]; then cp -L local_data/users.v3j "$t/users.v3j"; baza=jest; fi
cat > "$t/JAK-PRZYWROCIC-HOW-TO-RESTORE.txt" <<'KONIEC'
Kopia ustawień DXSpidera zrobiona przez DXSpider Desk. W środku są hasła: nie wysyłaj jej nikomu.

Rozpakuj obok, nie na działający katalog:
  mkdir ~/przywracanie && tar -xzf NAZWA.tar.gz -C ~/przywracanie

Skrypt połączenia lub crontab: skopiuj potrzebny plik z powrotem do
  ${root}/connect/   albo   ${root}/local_cmd/crontab

Cała baza użytkowników (dxusers.db albo users.v3j): najpierw ZATRZYMAJ DXSpidera,
odłóż obecny plik z ${root}/local_data/ na bok razem z dxusers.db-journal, jeśli jest,
skopiuj plik z kopii, przywróć mu właściciela i dopiero uruchom DXSpidera.
Zmiany w bazie zrobione po tej kopii przepadną.

--- English ---
Backup of DXSpider settings made by DXSpider Desk. It contains passwords: do not send it to anyone.

Unpack it next to the working folder, not over it:
  mkdir ~/restore && tar -xzf NAME.tar.gz -C ~/restore

A connect script or the crontab: copy the file you need back to
  ${root}/connect/   or   ${root}/local_cmd/crontab

The whole user database (dxusers.db or users.v3j): first STOP DXSpider,
move the current file out of ${root}/local_data/, together with dxusers.db-journal if it is there,
copy the file from the backup, give it back its owner and only then start DXSpider.
Changes made to the database after this backup will be lost.
KONIEC
tar -czhf "$t/kopia.part" -C ${root} "$@" -C "$t" $(cd "$t" && ls | grep -v '^kopia.part$')
tar -tzf "$t/kopia.part" > /dev/null
mv "$t/kopia.part" "$d/$n.tar.gz"
echo "KOPIA $d/$n.tar.gz"
echo "BAZA $baza"
echo "RAZEM $(ls "$d" | grep -c '[.]tar[.]gz$') $(du -sh "$d" | cut -f 1)"`;

export function parseBackup({ code, out }) {
  const path = /^KOPIA (.+)$/m.exec(out)?.[1];
  if (code !== 0 || !path) return { error: out.slice(-400) || t`błąd ${code ?? t('połączenia')}` };
  const [, count, size] = /^RAZEM (\d+) (\S+)$/m.exec(out) ?? [];
  const base = /^BAZA brak$/m.test(out) ? t(' Uwaga: nie znalazłem pliku bazy użytkowników, kopia zawiera tylko skrypty i ustawienia.') : '';
  return { path, text: `${path}${count ? t` (kopii na serwerze: ${count}, razem ${size})` : ''}.${base}` };
}

export const KEEP = 10;
export const NAME = /^\d{8}-\d{6}-\d+\.tar\.gz$/;
const ONE_FILE = /^(connect\/\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-\d{1,2})?|local_cmd\/crontab)$/i;
export const restorable = (file) => ONE_FILE.test(file);

export const listCommand = (root) => `{ mkdir -p "$HOME/${folderOf(root)}" && cd "$HOME/${folderOf(root)}" && { for f in *.tar.gz; do if [ -f "$f" ]; then stat -c '%n %s %Y' "$f"; fi; done; echo "=====WOLNE $(df -Pk . | tail -n 1 | awk '{print $4}')"; }; } 2>/dev/null`;

// Newest first. null = could not be read.
export function parseList(raw) {
  const free = /^=====WOLNE (\d+)$/m.exec(raw);
  if (!free) return null;
  const items = raw.split('\n').flatMap((l) => {
    const [name, size, time] = l.trim().split(' ');
    return NAME.test(name) ? [{ name, size: Number(size), time: Number(time) * 1000 }] : [];
  });
  return { free: Number(free[1]) * 1024, items: items.sort((a, b) => b.time - a.time || b.name.localeCompare(a.name)) };
}

// Names must already be checked against the NAME pattern.
export const removeScript = (root, names) => `cd "$HOME/${folderOf(root)}"\nrm -- ${names.join(' ')}\necho USUNIETO`;

const unpack = (root, name) => `umask 077
k="$HOME/${folderOf(root)}/${name}"
t="$(mktemp -d "$HOME/${folderOf(root)}/.robocza.XXXXXX")"
trap 'rm -rf "\${t:?}"' EXIT`;

// Compares the scripts and crontab in the backup with the current ones. Never prints their content, because it includes passwords.
export const compareScript = (root, name) => `${unpack(root, name)}
tar -tzf "$k" > "$t/lista"
set --
if grep -q '^connect/' "$t/lista"; then set -- "$@" connect; fi
if grep -qx 'local_cmd/crontab' "$t/lista"; then set -- "$@" local_cmd/crontab; fi
if [ $# -gt 0 ]; then tar -xzf "$k" -C "$t" "$@"; fi
cd "$t"
for f in connect/* local_cmd/crontab; do
  if [ -f "$f" ]; then
    if [ ! -e "${root}/$f" ]; then echo "BRAK $f"; elif cmp -s "$f" "${root}/$f"; then echo "TAKI $f"; else echo "INNY $f"; fi
  fi
done
echo '=====KONIEC'`;

export const parseCompare = (out) => (out.includes('=====KONIEC')
  ? out.split('\n').flatMap((l) => { const m = /^(BRAK|TAKI|INNY) (\S+)$/.exec(l.trim()); return m && restorable(m[2]) ? [{ file: m[2], state: m[1] }] : []; })
  : null);

// Writing through "cat >" keeps the owner and permissions of the existing file.
export const restoreScript = (root, name, file) => `${unpack(root, name)}
tar -xzf "$k" -C "$t" ${file}
[ -s "$t/${file}" ] || { echo 'Ten plik w kopii jest pusty.'; exit 1; }
cel="${root}/${file}"
if [ -e "$cel" ]; then
  cp -p "$cel" "$cel.bak"
  cat "$t/${file}" > "$cel"
else
  cat "$t/${file}" > "$cel"
  chown --reference="$(dirname "$cel")" "$cel" 2>/dev/null || true
  chmod 640 "$cel"
fi
cmp "$t/${file}" "$cel"
echo PRZYWROCONO`;
