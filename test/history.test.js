import test from 'node:test';
import assert from 'node:assert/strict';
import { history, historyCommand } from '../lib/history.js';

const T = Date.UTC(2025, 2, 10, 12) / 1000;
const FILES = 'local_data/log/2026/12.dat\nlocal_data/log/2024/11.dat\nlocal_data/log/2025/03.dat\n';
const raw = (lines) => `${FILES}=====HISTORIA\n${lines.join('\n')}\n=====KONIEC\n`;
const LINES = [
  `${T - 9000}^DXProt^SR0OLD-2 connected from 192.0.2.1`, `${T - 5000}^DXProt^SR0OLD-2 Disconnected`,
  `${T}^DXProt^SR0OLD-2 connected from 192.0.2.7`, `${T + 7200}^DXProt^SR0OLD-2 Disconnected`,
  `${T + 90000}^DXProt^SR0OLD-2 connected from 192.0.2.7`, `${T + 90002}^DXProt^SR0OLD-2 Disconnected`,
  `${T + 200000}^DXCommand^SR0OLD connected from 192.0.2.9 cols 80`,
];

test('last longer connection, failed attempts, addresses and other suffixes', () => {
  const f = history(raw(LINES), 'SR0OLD-2', false).findings;
  assert.match(f[0], /dłuższe.*10\.03\.2025.*192\.0\.2\.7/);
  assert.match(f[1], /11\.03\.2025.*po 2 s/);
  assert.match(f[2], /Wszystkich połączeń: 3/);
  assert.match(f[3], /192\.0\.2\.7 \(11\.03\.2025\), 192\.0\.2\.1/);
  assert.match(f[4], /SR0OLD \(ostatnio 12\.03\.2025, z adresu 192\.0\.2\.9\)/);
  assert.match(f[5], /od 11\.2024 do 12\.2026, plików: 3/);
});
test('a missing end entry does not pass for a long connection, and the current one is called current', () => {
  const one = raw(LINES.slice(2, 3));
  assert.match(history(one, 'SR0OLD-2', false).findings.join(' '), /na pewno trwało.*bez wpisu o zakończeniu/);
  assert.match(history(one, 'SR0OLD-2', true).findings[0], /Obecne połączenie/);
});
test('no trace is not the same as no access or a truncated output', () => {
  assert.match(history(raw([]), 'SR0NIC-1', false).findings[0], /Nie ma śladu/);
  assert.equal(history('=====HISTORIA\n=====KONIEC\n', 'SR0NIC-1', false), null);
  assert.equal(history(`${FILES}=====HISTORIA\n${LINES[0]}`, 'SR0OLD-2', false), null);
  assert.equal(history('', 'SR0NIC-1', false), null);
});
test('the command only reads', () => {
  assert.doesNotMatch(historyCommand('/spider', 'SR0OLD-2').replaceAll('2>/dev/null', ''), />|\brm\b|\bmv\b|sudo/);
});
