import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import ssh2 from 'ssh2';
import { hostKey, parseKey, parseState } from '../lib/nodekeys.js';

test('partner server key: learned without logging in, silence means no key', async (t) => {
  const pair = ssh2.utils.generateKeyPairSync('ed25519');
  let logins = 0;
  const server = new ssh2.Server({ hostKeys: [pair.private] }, (c) => { c.on('error', () => {}); c.on('authentication', (a) => { logins++; a.reject(); }); });
  const other = net.createServer((s) => { s.on('error', () => {}); s.end('login: '); });
  t.after(() => { server.close(); other.close(); });
  for (const s of [server, other]) { s.listen(0, '127.0.0.1'); await once(s, 'listening'); }
  const seen = await hostKey(net.connect(server.address().port, '127.0.0.1'));
  assert.deepEqual(seen, parseKey(`Public key  : ${pair.public.trim()} opis`));
  assert.match(seen.fingerprint, /^SHA256:[A-Za-z0-9+/]{43}$/);
  assert.equal(logins, 0);
  assert.equal(await hostKey(net.connect(other.address().port, '127.0.0.1')), null);
});
test('SSH status on the node', () => {
  const say = (rows) => parseState((k) => rows.filter((r) => r[0] === k).map((r) => r[1]));
  const ok = ['SSH', 'libssh 0.10.6/openssl; Perl v5.36.0'];
  assert.equal(say([]).state, 'old');
  assert.equal(say([['SSH', "Can't locate FFI/Platypus.pm"]]).state, 'missing');
  assert.equal(say([ok]).state, 'off');
  assert.equal(say([ok, ['SSHPORT', '7322 0']]).state, 'silent');
  assert.deepEqual(say([ok, ['SSHPORT', '7322 1'], ['SSHKLUCZ', '']]), { state: 'on', port: 7322, fingerprint: '' });
});
