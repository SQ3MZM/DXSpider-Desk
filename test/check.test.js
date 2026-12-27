import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { checkCommand, parseCheck } from '../lib/check.js';
import { healthCommand } from '../lib/health.js';

const good = `LOGIN sysop
WLASCICIEL sysop
WERSJA version 1.57
BUILD 940
KATALOG connect tak
NARZEDZIE git tak
BAZA tak
LOGI tak
DOM 57000000
=====KONIEC`;
const states = (raw, more) => Object.fromEntries(parseCheck(raw, { sysop: 'SP0AAA', supervise: { comesBack: true }, ...more }).map((r) => [r.what, r.state]));

test('good server: everything works', () => assert.deepEqual([...new Set(Object.values(states(good)))], ['ok']));
test('what is missing is named', () => {
  const s = states(good.replace('1.57', '1.55').replace('connect tak', 'connect nie').replace('git tak', 'base64 nie').replace('BAZA tak', 'BAZA stara').replace('LOGI tak', 'LOGI nie').replace('DOM 57000000', 'DOM nie'), { sysop: undefined, supervise: { comesBack: false, why: 'x' } });
  assert.deepEqual(s, { 'Wersja DXSpidera': 'uwaga', 'Zapis plików': 'nie', 'Narzędzia na serwerze': 'nie', 'Baza użytkowników': 'uwaga', Logi: 'nie', 'Miejsce na kopie': 'nie', 'Znak sysopa': 'nie', 'Restart DXSpidera': 'uwaga' });
  assert.equal(parseCheck('LOGIN x', {}), null);
});
test('the command works in a real shell', { skip: spawnSync('sh', ['-c', 'mktemp -d']).status !== 0 }, () => {
  const r = spawnSync('sh', ['-s'], { input: `d="$(mktemp -d)"; mkdir -p "$d/connect" "$d/local_data" "$d/perl"; echo "our \\$version = '1.57'; our \\$build = '46'; our \\$gitversion = '855513b[i]';" > "$d/perl/Version.pm"\ng() { git -C "$d" -c user.name=x -c user.email=x@example.org "$@" >/dev/null 2>&1; }; g init; g commit --allow-empty -m a; g tag -a 1.57 -m a; g commit --allow-empty -m b; g commit --allow-empty -m c\n(${checkCommand('$d')})\n(${healthCommand('$d')})\nrm -rf "\${d:?}"\n`, encoding: 'utf8' });
  assert.match(r.stdout, /WERSJA version 1\.57\nBUILD 2\nKATALOG/);
  assert.match(parseCheck(good, { sysop: 'SP0AAA', supervise: { comesBack: true } })[0].text, /^1\.57 build 940\.$/);
  assert.deepEqual(r.stdout.match(/^WERSJA version = .*$/gm), ["WERSJA version = '1.57'"]); // server status, without gitversion
  assert.match(r.stdout, /KATALOG connect tak\nKATALOG local_cmd brak/);
  assert.match(r.stdout, /BAZA brak\nLOGI brak\nDOM \d+\n=====KONIEC/);
});
