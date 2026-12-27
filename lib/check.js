// Server check: which parts of this program will work on the given server. Read only.
import { t } from '../public/i18n.js';
const WRITE = { connect: 'connect', local_cmd: 'local_cmd', scripts: 'scripts', local_data: 'local_data', filter: 'filter' };
const TOOLS = ['perl', 'tar', 'awk', 'base64', 'sha256sum', 'mktemp', 'git'];

// The build number is worked out from git, as DXSpider does at startup. The one in Version.pm is a constant "46" from 2014.
export const buildCommand = `GIT_OPTIONAL_LOCKS=0 timeout 12 git -c safe.directory='*' describe --long 2>/dev/null | sed -nE 's/^[0-9.]+-([0-9]+)-g[0-9a-f]+$/BUILD \\1/p'`;

export const checkCommand = (root) => `cd ${root} 2>/dev/null && {
echo "LOGIN $(id -un)"; echo "WLASCICIEL $(stat -c %U local_data 2>/dev/null)"
grep -hoE "[$]version = '[^']*'" perl/Version.pm 2>/dev/null | sed "s/^.//; s/ = / /; s/'//g; s/^/WERSJA /"
${buildCommand}
for d in ${Object.keys(WRITE).join(' ')}; do if [ ! -d $d ]; then echo "KATALOG $d brak"; elif [ -w $d ]; then echo "KATALOG $d tak"; else echo "KATALOG $d nie"; fi; done
for f in local_cmd/crontab scripts/startup local_data/motd; do if [ -e $f ] && [ ! -w $f ]; then echo "PLIK $f nie"; fi; done
for t in ${TOOLS.join(' ')}; do if command -v $t >/dev/null; then echo "NARZEDZIE $t tak"; else echo "NARZEDZIE $t nie"; fi; done
if [ -f local_data/dxusers.db ]; then if perl -MDBD::SQLite -e 1 2>/dev/null && [ -r local_data/dxusers.db ]; then echo 'BAZA tak'; else echo 'BAZA nie'; fi; elif [ -f local_data/users.v3j ]; then echo 'BAZA stara'; else echo 'BAZA brak'; fi
if ls local_data/debug/*/*.dat >/dev/null 2>&1; then l="$(ls -t local_data/debug/*/*.dat | head -n 1)"; if [ -r "$l" ]; then echo 'LOGI tak'; else echo 'LOGI nie'; fi; else echo 'LOGI brak'; fi
if [ -w "$HOME" ]; then echo "DOM $(df -Pk "$HOME" | tail -n 1 | awk '{print $4}')"; else echo 'DOM nie'; fi
echo '=====KONIEC'; } 2>/dev/null`;

// Rows: [what, state, explanation], state: ok, uwaga (warning), nie (no).
export function parseCheck(raw, { sysop, supervise }) {
  if (!raw.includes('=====KONIEC')) return null;
  const rows = raw.split('\n').map((l) => l.trim().split(' '));
  const all = (k) => rows.filter((r) => r[0] === k).map((r) => r.slice(1));
  const one = (k) => all(k)[0] ?? [];
  const out = [];
  const add = (what, state, text) => out.push({ what, state, text });

  const version = Object.fromEntries(all('WERSJA'));
  const [major, minor] = (version.version ?? '').split('.').map(Number);
  if (!version.version) add(t('Wersja DXSpidera'), 'uwaga', t('Nie udało się jej odczytać. Program był sprawdzany z wersją 1.57 mojo.'));
  else if (major === 1 && minor < 57) add(t('Wersja DXSpidera'), 'uwaga', t`Masz ${version.version}. Program był sprawdzany z wersją 1.57 mojo, w starszej część funkcji może nie działać.`);
  else add(t('Wersja DXSpidera'), 'ok', `${version.version}${one('BUILD')[0] ? ` build ${one('BUILD')[0]}` : ''}.`);

  const [login] = one('LOGIN');
  const [owner] = one('WLASCICIEL');
  const closed = all('KATALOG').filter(([, s]) => s === 'nie').map(([d]) => d);
  const missing = all('KATALOG').filter(([, s]) => s === 'brak').map(([d]) => d);
  const files = all('PLIK').map(([f]) => f);
  if (closed.length || files.length) add(t('Zapis plików'), 'nie', t`Login ${login} nie może zapisywać w: ${[...closed, ...files].join(', ')}. Pliki DXSpidera należą do ${owner}. Połącz się na to konto, inaczej zadziała tylko podgląd i komendy.`);
  else add(t('Zapis plików'), 'ok', t`Login ${login} może zmieniać pliki DXSpidera.`);
  if (missing.length) add(t('Katalogi'), 'uwaga', t`Brakuje: ${missing.join(', ')}. Mogą powstać dopiero przy pierwszym użyciu.`);

  const lack = all('NARZEDZIE').filter(([, s]) => s === 'nie').map(([t]) => t);
  if (lack.some((t) => t !== 'git')) add(t('Narzędzia na serwerze'), 'nie', t`Brakuje: ${lack.join(', ')}. Bez nich nie zadziałają kopie i zmiany plików.`);
  else if (lack.length) add(t('Narzędzia na serwerze'), 'uwaga', t('Brakuje git, więc program nie zaktualizuje DXSpidera.'));
  else add(t('Narzędzia na serwerze'), 'ok', t('Jest wszystko, czego potrzeba.'));

  const base = { tak: ['ok', t('Program czyta ją na bieżąco.')], nie: ['nie', t('Nie można jej odczytać. Potrzebny jest moduł Perla DBD::SQLite i prawo do odczytu pliku. Bez tego nie zadziała kopia.')],
    stara: ['uwaga', t('Starszy rodzaj bazy. Lista użytkowników będzie z cotygodniowego zapisu, a nie na bieżąco.')], brak: ['nie', t('Nie widzę bazy użytkowników.')] }[one('BAZA')[0]];
  if (base) add(t('Baza użytkowników'), ...base);
  const logs = { tak: ['ok', t('Program może szukać w nich przyczyn problemów.')], nie: ['nie', t('Brak prawa do odczytu. Diagnoza połączeń nie zadziała.')], brak: ['uwaga', t('Nie ma jeszcze logów, z których program czyta przyczyny problemów.')] }[one('LOGI')[0]];
  if (logs) add(t('Logi'), ...logs);
  const free = Number(one('DOM')[0]);
  if (Number.isNaN(free)) add(t('Miejsce na kopie'), 'nie', t('Login nie ma katalogu domowego z prawem zapisu.'));
  else add(t('Miejsce na kopie'), free < 512000 ? 'uwaga' : 'ok', t`Wolne ${Math.round(free / 1024)} MB.`);
  if (sysop) add(t('Znak sysopa'), 'ok', t`${sysop}, tym znakiem program wprowadza zmiany.`);
  else add(t('Znak sysopa'), 'nie', t('W local/DXVars.pm nie ma $myalias, więc program nie wprowadzi żadnych zmian.'));
  if (supervise?.comesBack) add(t('Restart DXSpidera'), 'ok', t('Po wyłączeniu wstanie sam, więc przycisk restartu zadziała.'));
  else add(t('Restart DXSpidera'), 'uwaga', t`${supervise?.why ?? t('Nie udało się sprawdzić.')} Przycisk restartu i aktualizacja odmówią.`);
  return out;
}
