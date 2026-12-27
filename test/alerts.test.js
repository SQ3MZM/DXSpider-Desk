// Notification logic with a fake window and browser.
import test from 'node:test';
import assert from 'node:assert/strict';

const shown = [];
const node = () => ({ append() {}, replaceChildren(...k) { this.kids = k; } });
const { setItem, getItem } = (() => { const m = { alerts: 'on' }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; })();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem, setItem }, configurable: true });
globalThis.document = { createElement: node };
globalThis.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor(title) { shown.push(title); } };
const { startAlerts } = await import('../public/alerts.js');

test('one notification after a delay, then one on return; a short drop and a requested disconnect stay silent', () => {
  const parts = { button: node(), '#alertsInfo': node(), '#alertsList': node(), '#alertsWaiting': node() };
  const tick = startAlerts({ box: { querySelector: (s) => parts[s] }, open() {}, delay: 1000 });
  const now = Date.now();
  const s = (lost, up = []) => ({ state: 'on', lost, links: up.map((call) => ({ call })) });
  tick(s([{ call: 'A', since: now }]));
  assert.deepEqual(shown, []);
  tick(s([{ call: 'A', since: now - 5000 }]));
  tick(s([{ call: 'A', since: now - 5000 }]));
  assert.deepEqual(shown, ['Link padł: A']);
  assert.equal(parts['#alertsList'].kids.length, 1);
  tick(s([], ['A']));
  assert.equal(shown.at(-1), 'Link wrócił: A');
  tick(s([{ call: 'B', since: now - 5000 }]));
  tick(s([]));
  assert.deepEqual(shown.slice(2), ['Link padł: B']);
  tick({ state: 'off', reason: 'Połączenie SSH zostało przerwane.' });
  tick({ state: 'off', reason: 'Połączenie SSH zostało przerwane.' });
  assert.equal(shown.at(-1), 'Utracono połączenie z serwerem');
  assert.equal(shown.length, 4);
});

test('after a restart it waits first, then says who has not come back', () => {
  const parts = { button: node(), '#alertsInfo': node(), '#alertsList': node(), '#alertsWaiting': node() };
  const tick = startAlerts({ box: { querySelector: (s) => parts[s] }, open() {}, comeback: 10000 });
  const from = shown.length;
  const old = Date.now() - 11000;
  const s = (returning, up = []) => ({ state: 'on', lost: [], returning, links: up.map((call) => ({ call })) });
  tick(s([{ call: 'R', since: Date.now() }]));
  assert.match(parts['#alertsWaiting'].textContent, /czekam jeszcze na: R\./);
  assert.equal(shown.length, from);
  tick(s([{ call: 'R', since: old }]));
  tick(s([{ call: 'R', since: old }]));
  assert.equal(shown.length, from + 1);
  assert.equal(shown.at(-1), 'Nie wrócił po restarcie: R');
  assert.equal(parts['#alertsWaiting'].textContent, '');
  assert.equal(parts['#alertsList'].kids.length, 1);
  tick(s([], ['R']));
  assert.equal(shown.at(-1), 'Link wrócił: R');
});
