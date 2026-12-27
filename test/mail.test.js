import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { bodyLines, motdCommand, motdScript, parseMail, parseMotd, plain } from '../lib/mail.js';
import { parseHealth } from '../lib/health.js';

const dir = spawnSync('sh', ['-c', 'mktemp -d'], { encoding: 'utf8' });
test('welcome text: saving and reading in a real shell', { skip: dir.status === 0 ? false : 'no sh shell' }, (t) => {
  const root = dir.stdout.trim();
  t.after(() => spawnSync('sh', ['-c', 'rm -rf "${1:?}"', 'x', root]));
  const sh = (x) => spawnSync('sh', ['-s'], { input: `set -e\n${x}\n`, encoding: 'utf8' }).stdout;
  sh(`mkdir ${root}/local_data; echo stare > ${root}/local_data/motd; echo x > ${root}/local_data/motd_pl`);
  const text = "Cześć 'x' $(id) `id` \"y\"\n\n  73!";
  assert.match(sh(motdScript(root, plain(text).text)), /ZAPISANO/);
  assert.deepEqual(parseMotd(sh(motdCommand(root))), { text: "Czesc 'x' $(id) `id` \"y\"\n\n  73!", others: ['motd_pl'] });
  assert.equal(sh(`cat ${root}/local_data/motd.bak`), 'stare\n');
});
test('text: diacritics replaced, control characters and overlong text rejected', () => {
  assert.equal(plain('Zażółć').text, 'Zazolc');
  for (const x of ['a\u0007b', 'a\u001a', '😀', 'x'.repeat(5000), 'a\n'.repeat(50) + 'b']) assert.ok(plain(x).error);
  assert.deepEqual(bodyLines('/shutdown\n\n//links\nzwykły /ex'), [' /shutdown', ' ', ' //links', 'zwykły /ex']);
});
test('mail: without private mail of others and without deleted messages', () => {
  const row = (id, to, from, priv, del = 0) => `=== ${id}^${to}^${from}^1700000000^${priv}^Temat^SR0AAA-2^0^0^${del}^1^0^0`;
  const m = parseMail([row(1, 'SP0AAA', 'SP0ABC', 1), row(2, 'SP0ABC', 'SP0XYZ', 1), row(3, 'ALL', 'SP0XYZ', 0), row(4, 'SP0AAA', 'SP0ABC', 1, 1), 'śmieć', '=====KONIEC'].join('\n'), 'SP0AAA');
  assert.deepEqual(m.map((x) => x.id), [3, 1]);
});
test('server status: numbers, version, merged errors, advice', () => {
  const h = parseHealth(`CZAS 1000000\nSYSTEM 90000.5\nOBCIAZENIE 0.10 0.2 0.3 4\nPAMIEC MemTotal:1000000 MemAvailable:500000 \nDYSK 100000000 60000000\nPROCES  12 3600 80000\nLOGI 2048\nWERSJA version = '1.57'\nBUILD 940\nGALAZ mojo\nMAM aaa 1700000000\nJEST bbb\nZMIENIONE 0\nBLAD 1700000001^(*) error 12 at x\nBLAD 1700000009^(*) error 15 at x\n=====KONIEC`, 1000000000);
  assert.deepEqual([h.processes, h.version.update, h.version.build, h.errors, h.clock], [[{ pid: 12, up: 3600, memory: 81920000 }], true, '940', [{ text: '(*) error 15 at x', count: 2, last: 1700000009 }], 0]);
  assert.equal(h.advice.length, 1);
  assert.equal(parseHealth(''), null);
});
