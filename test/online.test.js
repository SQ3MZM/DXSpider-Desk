import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublic, listen, parseTarget } from '../lib/online.js';

test('adresy: poprawne i odrzucone', () => {
  assert.deepEqual(parseTarget('dx.example.org 7300'), { host: 'dx.example.org', port: 7300 });
  assert.deepEqual(parseTarget('dx.example.org:8000'), { host: 'dx.example.org', port: 8000 });
  assert.deepEqual(parseTarget('dx.example.org'), { host: 'dx.example.org', port: 23 });
  assert.deepEqual(parseTarget('ssh dx.example.org 7322'), { host: 'dx.example.org', port: 7322, ssh: true });
  assert.deepEqual(parseTarget('ssh dx.example.org'), { host: 'dx.example.org', port: 22, ssh: true });
  for (const bad of ['', 'a;id 23', 'dx.example.org 99999', '$(id) 1']) assert.equal(parseTarget(bad), null, bad);
});
test('adres z katalogu nie prowadzi do sieci lokalnej', async () => {
  for (const h of ['127.0.0.1', '192.168.1.1', '10.1.2.3', 'localhost', '::1']) assert.equal(await isPublic(h), false, h);
  assert.equal(await isPublic('1.1.1.1'), true);
});
test('odmowa przekierowania to nie „node nie działa”', async () => {
  assert.equal(await listen((d) => d(Object.assign(new Error(), { reason: 1 }))), 'unknown');
  assert.equal(await listen((d) => d(Object.assign(new Error(), { reason: 2 }))), 'closed');
  assert.equal(await listen(() => {}, 50), 'closed');
});
