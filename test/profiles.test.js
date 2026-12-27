import test from 'node:test';
import assert from 'node:assert/strict';
import { profiles, splitHost } from '../public/profiles.js';

const store = (m = {}) => ({ getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, m });
const mine = { myNode: 'SR0AAA-2', myHost: 'dx.example.org', myPort: '7300', root: '/spider' };

test('carries over the server from an older version of the program', () => {
  const s = store({ server: JSON.stringify({ host: 'a.example.org', port: '2222', username: 'sysop', viewer: '' }), mine: JSON.stringify(mine) });
  const p = profiles(s);
  assert.deepEqual(p.all().map((x) => x.label), ['SR0AAA-2 (a.example.org:2222)']);
  assert.equal(p.get(p.last()).port, '2222');
  assert.equal(profiles(s).all().length, 1);
  assert.deepEqual(profiles(store()).all(), []);
});
test('the same address with another port or directory is a separate server; no password is saved', () => {
  const s = store();
  const p = profiles(s);
  const server = { host: 'a.example.org', port: '22', username: 'sysop', password: 'tajne123' }; // made-up password, shipshape:allow-secret
  p.put(server, mine);
  p.put({ ...server, port: '2222' }, { ...mine, myNode: 'SR0BBB-2' });
  p.put(server, { ...mine, root: '/spider2' });
  p.put(server, { ...mine, root: '/spider2', myHost: 'x' });
  assert.equal(profiles(s).all().length, 3);
  assert.ok(!JSON.stringify(s.m).includes('tajne123'));
  p.update({ ...mine, root: '/spider3' });
  assert.equal(p.all().length, 3);
  assert.equal(p.get(p.last()).root, '/spider3');
  p.remove(p.last());
  assert.deepEqual([p.all().length, p.last()], [2, '']);
  p.update(mine);
  assert.equal(p.all().length, 2);
});
test('port typed into the address', () => {
  assert.deepEqual(splitHost('dx.example.org:2222', '22'), { host: 'dx.example.org', port: '2222' });
  assert.deepEqual(splitHost(' dx.example.org ', '2200'), { host: 'dx.example.org', port: '2200' });
  assert.deepEqual(splitHost('2001:db8::1', ''), { host: '2001:db8::1', port: '22' });
});
