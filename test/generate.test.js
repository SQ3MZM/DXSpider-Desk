import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makePassword, newNode, newUser } from '../public/generate.js';

const mine = { myNode: 'sr0aaa-2', myHost: 'dx.example.org', myPort: '7300', root: '/spider/' };
const out = { ...mine, call: 'sr0xxx-3', host: 'node.example.net', port: '7300', type: 'spider', direction: 'outgoing' };

test('user: full set of commands', () => {
  const { blocks } = newUser({ ...mine, call: 'sp0abc', name: 'Michał', qth: 'Łódź', locator: 'ko00aa', pwMode: 'set', password: 'Tajne123', register: 'on' }); // made-up password, shipshape:allow-secret
  assert.deepEqual(blocks[0].text.split('\n'), ['create/user SP0ABC', 'spoof SP0ABC set/name Michal', 'spoof SP0ABC set/qth Lodz',
    'spoof SP0ABC set/qra KO00AA', 'set/register SP0ABC', 'set/password SP0ABC Tajne123', 'show/station SP0ABC']);
  assert.match(blocks[1].text, /^Cześć Michał!/);
  assert.match(blocks[1].text, /Login: SP0ABC\nHasło: Tajne123/);
});
test('user: empty fields produce no commands', () => {
  assert.equal(newUser({ ...mine, call: 'SP0ABC' }).blocks[0].text, 'create/user SP0ABC\nshow/station SP0ABC');
});
test('rejects bad input and injections', () => {
  const bad = [['call', 'SP0ABC; rm'], ['call', 'SP0ABC-0'], ['call', '12345'], ['host', 'a.b$(id)'], ['host', 'http://a.b'], ['port', '70000'], ['theirPassword', "a'bcdefg"], ['root', '/spider;id']];
  for (const [k, v] of bad) {
    const r = newNode({ ...out, [k]: v });
    assert.ok(r.errors[k], `${k}=${v}`);
    assert.equal(r.blocks.length, 0);
  }
  assert.ok(newUser({ ...mine, call: 'SP0ABC', name: 'Jan\nshutdown' }).errors.name);
  assert.ok(newNode({ ...out, call: 'SR0AAA-2' }).errors.call);
  assert.ok(newNode({ ...out, type: 'constructor' }).errors.type);
});
test('incoming node: password on our side, no script and no cron', () => {
  const { blocks } = newNode({ ...out, direction: 'incoming', host: '', pwMode: 'set', password: 'Tajne123' }); // made-up password, shipshape:allow-secret
  assert.equal(blocks.length, 2);
  assert.match(blocks[0].text, /^set\/spider SR0XXX-3\nset\/password SR0XXX-3 Tajne123/);
  assert.match(blocks[1].text, /'login:' 'SR0XXX-3'\n'password:' 'Tajne123'/);
});
test('outgoing node: their password only in the script, mine only in the console and the e-mail', () => {
  const { blocks } = newNode({ ...out, theirPassword: 'OdNich123', pwMode: 'set', password: 'OdeMnie123' }); // made-up password, shipshape:allow-secret
  const where = (p) => blocks.flatMap((b, i) => (b.text.includes(p) ? [i] : []));
  assert.deepEqual(where('OdNich123'), [1]);
  assert.deepEqual(where('OdeMnie123'), [0, 4]);
  assert.match(blocks[0].text, /set\/password SR0XXX-3 OdeMnie123/);
});
test('the SSH commands really create the files, and repeating them does not duplicate the cron entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dxs-'));
  try {
    mkdirSync(join(dir, 'connect')); mkdirSync(join(dir, 'local_cmd'));
    writeFileSync(join(dir, 'local_cmd/crontab'), '# stary wpis');
    const b = newNode({ ...out, root: '/ROOT', theirPassword: 'Tajne123' }).blocks; // made-up password, shipshape:allow-secret
    const script = `${b[1].text}\n${b[2].text}\n`.replaceAll('/ROOT', '.');
    const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
    for (let i = 0; i < 2; i++) execFileSync(bash, ['-s'], { cwd: dir, input: script });
    assert.equal(readFileSync(join(dir, 'connect/sr0xxx-3'), 'utf8'),
      "timeout 60\nconnect telnet node.example.net 7300\n'login:' 'SR0AAA-2'\n'password:' 'Tajne123'\n");
    assert.equal(readFileSync(join(dir, 'local_cmd/crontab'), 'utf8'),
      "# stary wpis\n0,10,20,30,40,50 * * * * start_connect('SR0XXX-3') unless connected('SR0XXX-3')\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a random password passes validation', () => {
  assert.match(makePassword(), /^[A-Za-z2-9]{8}$/);
  assert.equal(newUser({ ...mine, call: 'SP0ABC', pwMode: 'set', password: makePassword() }).blocks.length, 2);
});
test('a password set by another operator is not overwritten', () => {
  const x = { pwMode: 'existing', password: 'StareWpisane1' }; // made-up password, shipshape:allow-secret
  for (const { blocks } of [newUser({ ...mine, call: 'SP0ABC', ...x }), newNode({ ...out, ...x }), newNode({ ...out, direction: 'incoming', ...x })]) {
    const all = blocks.map((b) => b.text).join('\n');
    assert.ok(blocks.length && !/^set\/password/m.test(all) && !all.includes('StareWpisane1'));
    assert.match(all, /już masz|already have/);
  }
});
test('choosing to set a password requires typing it', () => {
  assert.ok(newUser({ ...mine, call: 'SP0ABC', pwMode: 'set' }).errors.password);
});
