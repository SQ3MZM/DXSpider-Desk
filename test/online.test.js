import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { askPrompt, greeting, isPublic, listen, parseTarget, promptOf } from '../lib/online.js';
import { newNode } from '../public/generate.js';

test('addresses: valid and rejected', () => {
  assert.deepEqual(parseTarget('dx.example.org 7300'), { host: 'dx.example.org', port: 7300 });
  assert.deepEqual(parseTarget('dx.example.org:8000'), { host: 'dx.example.org', port: 8000 });
  assert.deepEqual(parseTarget('dx.example.org'), { host: 'dx.example.org', port: 23 });
  assert.deepEqual(parseTarget('ssh dx.example.org 7322'), { host: 'dx.example.org', port: 7322, ssh: true });
  assert.deepEqual(parseTarget('ssh dx.example.org'), { host: 'dx.example.org', port: 22, ssh: true });
  for (const bad of ['', 'a;id 23', 'dx.example.org 99999', '$(id) 1']) assert.equal(parseTarget(bad), null, bad);
});
test('an address from the directory does not lead into the local network', async () => {
  for (const h of ['127.0.0.1', '192.168.1.1', '10.1.2.3', 'localhost', '::1']) assert.equal(await isPublic(h), false, h);
  assert.equal(await isPublic('1.1.1.1'), true);
});
test('refused forwarding does not mean "the node is down"', async () => {
  assert.equal(await listen((d) => d(Object.assign(new Error(), { reason: 1 }))), 'unknown');
  assert.equal(await listen((d) => d(Object.assign(new Error(), { reason: 2 }))), 'closed');
  assert.equal(await listen(() => {}, 50), 'closed');
});

test('login prompt: various programs, foreign text does not get into the script', () => {
  assert.equal(promptOf('AR User program now at ver. 2.447\r\nPlease enter your call: \r\n\r\nlogin: '), 'login:');
  assert.equal(promptOf('At the login prompt please enter your amateur radio callsign.\r\nPlease enter your call:'), 'call:');
  assert.equal(promptOf('\xff\xfb\x01Your callsign: '), 'callsign:'); // CLX
  assert.equal(promptOf('SR0XXX-11 DxNet. TELNET access\r\n\r\nCallsign : '), 'callsign :');
  for (const x of ['', 'Welcome', 'login: ok\r\nWitaj', "x' '$(id)':", 'evil:']) assert.equal(promptOf(x), '', x);
});
test('greeting in pieces: the last prompt counts, and the program sends nothing', async () => {
  let got = 0;
  const server = net.createServer((s) => { s.on('data', (d) => { got += d.length; }); s.on('error', () => {}); s.write('Please enter your call: \r\n'); setTimeout(() => s.write('\r\nlogin: '), 60); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const { port } = server.address();
  const open = (done) => { const s = net.connect(port, '127.0.0.1', () => done(null, s)); };
  assert.deepEqual(await greeting(open, 3000, 300), { state: 'login', prompt: 'login:' });
  // The server forbids forwarding: the answer seen from this computer is enough.
  const refusing = { forwardOut: (...a) => a.at(-1)(Object.assign(new Error(), { reason: 1 })) };
  assert.deepEqual(await askPrompt(refusing, { host: '127.0.0.1', port }), { prompt: 'login:', answers: true });
  assert.equal(got, 0);
  server.close();
});
test('the connect script waits for what the partner asks', () => {
  const node = { type: 'arcluster', call: 'SR0XXX-3', direction: 'outgoing', host: 'a.example.org', port: '7300', pwMode: 'none', myNode: 'SR0AAA-2', myHost: 'dx.example.org', myPort: '7300', root: '/spider' };
  const text = (more) => newNode({ ...node, ...more }).blocks.map((b) => b.text).join('\n');
  assert.match(text({ prompt: 'call:' }), /^'call:' 'SR0AAA-2'$/m);
  assert.match(text({ type: 'dxnet', prompt: 'callsign :' }), /^'callsign :' 'SR0AAA-2'$/m);
  assert.match(text({}), /^'login:' 'SR0AAA-2'$/m);
  assert.match(text({ prompt: "x' 'y" }), /^'login:' 'SR0AAA-2'$/m);
  assert.match(text({ type: 'spider', link: 'sshPassword', theirPassword: 'abc12345', prompt: 'call:' }), /^'login:' 'SR0AAA-2'$/m); // made-up password, shipshape:allow-secret
  assert.match(text({ type: 'clx' }), /^set\/clx SR0XXX-3$/m);
  assert.match(text({ type: 'dxnet' }), /^set\/dxnet SR0XXX-3$/m);
});
