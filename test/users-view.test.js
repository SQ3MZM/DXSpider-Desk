// User search with a fake window and server.
import test from 'node:test';
import assert from 'node:assert/strict';

const make = () => ({ kids: [], on: {}, append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; }, addEventListener(n, f) { this.on[n] = f; } });
const words = (n) => (typeof n === 'string' ? n : (n.kids ?? []).map(words).join(' '));
globalThis.document = { createElement: make };
const asked = [];
globalThis.fetch = async (path, o) => {
  const body = JSON.parse(o.body);
  if (path === '/api/user') asked.push(body.call);
  const data = path === '/api/users' ? { live: false, saved: 1, users: [{ call: 'SP0OLD', name: 'Ola', qth: '', last: 1700000000, known: true }] }
    : { user: body.call === 'SP0NEW-15' ? { call: 'SP0NEW-15', name: 'tom', qth: '' } : null };
  return { ok: true, json: async () => data };
};
const { startUsers } = await import('../public/users.js');

test('searches outside the selected group and checks an unknown callsign on the node', async () => {
  const q = { value: '' };
  const show = Object.assign(make(), { value: 'online' });
  const form = Object.assign(make(), { elements: { q, show } });
  const parts = { form, '#usersInfo': make(), '#usersTable': make() };
  const view = startUsers({ view: { querySelector: (s) => parts[s] }, change() {} });
  const seen = () => words(parts['#usersTable']);
  await view.load();
  assert.match(seen(), /Nikogo takiego/);
  q.value = 'sp0old'; form.on.input();
  assert.match(seen(), /Pokazuję ze wszystkich.*SP0OLD/);
  q.value = 'sp0new-15'; form.on.input();
  await new Promise((r) => setTimeout(r, 800));
  assert.match(seen(), /SP0NEW-15.*tom.*wprost z noda/);
  assert.deepEqual(asked, ['SP0NEW-15']);
});
