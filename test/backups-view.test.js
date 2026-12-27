// The Backups tab with a fake window and server.
import test from 'node:test';
import assert from 'node:assert/strict';

const make = (tag) => ({ tag, kids: [], append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; }, focus() {}, scrollIntoView() {} });
const words = (n) => (typeof n === 'string' ? n : [n.textContent ?? '', ...(n.kids ?? []).map(words)].join(' '));
const all = (n, tag) => (typeof n === 'string' ? [] : [...(n.tag === tag ? [n] : []), ...(n.kids ?? []).flatMap((k) => all(k, tag))]);
globalThis.document = { createElement: make };
let items = [3, 2, 1].map((d) => ({ name: `2026010${d}-120000-7.tar.gz`, size: 5e7, time: Date.UTC(2026, 0, d, 12), reason: '–' }));
const sent = [];
globalThis.fetch = async (path, o) => {
  const body = JSON.parse(o.body);
  if (path === '/api/backup-clean') { sent.push(body); items = items.filter((x) => !body.names.includes(x.name)); return { ok: true, json: async () => ({ text: 'Usunięte.' }) }; }
  return { ok: true, json: async () => ({ keep: 10, free: 5e10, items, auto: { on: false, last: 0, error: '' } }) };
};
const { startBackups } = await import('../public/backups.js');

test('ticked backups: question, warning about the newest, deletion after consent', async () => {
  const head = [make('button'), make('button'), make('button')];
  const parts = Object.fromEntries(['#backupsInfo', '#backupsTable', '#backupsAsk', '#backupsFiles', '#autoBackup', '#autoInfo', '#backupsWhere'].map((k) => [k, make('div')]));
  const tick = () => new Promise((r) => setTimeout(r, 20));
  await startBackups({ view: { querySelector: (s) => parts[s], querySelectorAll: () => head } }).load();
  const drop = head[2];
  const choose = (i, on = true) => { const b = all(parts['#backupsTable'], 'input')[i]; b.checked = on; b.onchange(); };
  const question = () => words(parts['#backupsAsk']);
  assert.equal(drop.disabled, true);
  choose(1);
  assert.equal(drop.disabled, false);
  drop.onclick();
  assert.match(question(), /Liczba: 1, razem 50,0 MB.*nie da się cofnąć/);
  assert.doesNotMatch(question(), /UWAGA/);
  choose(0);
  assert.equal(question().trim(), '');
  drop.onclick();
  assert.match(question(), /najnowsza/);
  choose(2); drop.onclick();
  assert.match(question(), /wszystkie kopie/);
  assert.equal(sent.length, 0);
  choose(0, false); choose(2, false); drop.onclick();
  all(parts['#backupsAsk'], 'button')[0].onclick();
  await tick();
  assert.deepEqual(sent, [{ names: ['20260102-120000-7.tar.gz'], confirmed: true, chosen: true }]);
  assert.equal(all(parts['#backupsTable'], 'input').length, 2);
  assert.equal(drop.disabled, true);
});
