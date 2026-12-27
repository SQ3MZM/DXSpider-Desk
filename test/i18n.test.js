// Every Polish text in the program must have an English counterpart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { EN, SCRIPTS } from '../public/en.js';
import { comma, said, setLanguage, t } from '../public/i18n.js';
import { ACTIONS, newChange, newNode, newUser } from '../public/generate.js';

const marks = (s) => (s.match(/\{\d+\}/g) ?? []).sort().join();
const english = (t2) => { setLanguage('en'); t2.after(() => setLanguage('pl')); };

test('translations have the same placeholders, leading space and final full stop', () => {
  for (const [pl, en] of Object.entries(EN)) {
    assert.equal(marks(pl), marks(en), pl);
    assert.equal(/^\s/.test(pl), /^\s/.test(en), pl);
    assert.equal(/[.…:?]$/.test(pl), /[.…:?]$/.test(en), pl);
    assert.doesNotMatch(en, /[ąćęłńóśźż]/i, pl);
  }
});

test('all texts in the code are in the dictionary', (t2) => {
  // The parser is part of Node, but is not officially exposed.
  const r = spawnSync(process.execPath, ['--expose-internals', new URL('../scripts/strings.cjs', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, '').replaceAll('%20', ' ')], { encoding: 'utf8' });
  if (/Cannot find module|No such built-in/.test(r.stderr)) return t2.skip('this Node version has no parser');
  assert.equal(r.status, 0, r.stderr);
  const { wrapped, bare } = JSON.parse(r.stdout);
  assert.ok(wrapped.length > 600);
  assert.deepEqual(wrapped.filter((k) => !Object.hasOwn(EN, k)), []);
  assert.deepEqual(bare, []);
});

test('all Polish texts of the page are in the dictionary', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const texts = [...html.matchAll(/>([^<]+)</g), ...html.matchAll(/(?:placeholder|aria-label)="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
  assert.deepEqual(texts.filter((x) => /[ąćęłńóśźż]/i.test(x) && !Object.hasOwn(EN, x)), []);
});

test('the page has no untranslated text, even without Polish letters', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const same = ['DXSpider Desk', 'Port', 'QTH', 'Login', 'SR0XXX-2', 'dx.example.org', 'SP1ABC', 'KO00AA', 'ssh-ed25519 AAAA…', 'C:\\Users\\ja\\.ssh\\id_ed25519', 'SP, DL, 9A', 'show/node'];
  const texts = [...html.matchAll(/>([^<]+)</g), ...html.matchAll(/(?:placeholder|aria-label|title|alt)="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
  assert.deepEqual(texts.filter((x) => /[a-z]{2}/i.test(x) && !Object.hasOwn(EN, x) && !same.includes(x)), []);
});

test('messages from server scripts are entirely in English', (t2) => {
  english(t2);
  const code = readdirSync(new URL('../lib/', import.meta.url)).map((f) => readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8')).join('\n');
  const echoes = [...code.matchAll(/echo '([^']+)'|echo "((?:[^"$]|\$\w+|\$\((?:[^()]|\([^()]*\))*\))+)"/g)].map((m) => m[1] ?? m[2]).filter((x) => /[ąćęłńóśźż]/i.test(x));
  assert.ok(echoes.length >= 10);
  assert.deepEqual(echoes.map(said).filter((x) => /[ąćęłńóśźż]|\b(plik|nie|jest)\b/i.test(x)), []);
});

test('the script messages exist in the scripts', () => {
  const code = ['backup', 'files', 'restart'].map((f) => readFileSync(new URL(`../lib/${f}.js`, import.meta.url), 'utf8')).join();
  assert.deepEqual(SCRIPTS.filter(([pl]) => !code.includes(pl)), []);
});

test('in English: placeholders, numbers, commands and scripts without Polish words', (t2) => {
  english(t2);
  assert.equal(t`Znak ${'{1}'} jest już zalogowany. Tamta sesja zostaje bez zmian.`, '{1} is already logged in. That session is left alone.');
  assert.equal(comma('1.5'), '1.5');
  assert.equal(said('Tego pliku już nie ma.\n'), 'This file no longer exists.\n');
  const mine = { myNode: 'SR0AAA-2', myHost: 'dx.example.org', myPort: '7300', root: '/spider' };
  const all = [newUser({ ...mine, call: 'SP0ABC', name: 'Jan', pwMode: 'set', password: 'abc12345' }), newNode({ ...mine, call: 'SR0XXX-3', type: 'spider', host: 'a.example.org', port: '7300' }), // made-up password, shipshape:allow-secret
    ...Object.keys(ACTIONS).map((action) => newChange({ ...mine, action, call: 'SR0XXX-3', host: 'a.example.org', port: '7300', password: 'abc12345', theirPassword: 'abc12345', theirKey: `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${'a'.repeat(43)}`, level: '1' }))]; // made-up password, shipshape:allow-secret
  const sh = spawnSync('sh', ['-c', 'true']).status === 0;
  for (const { errors, blocks } of all) {
    assert.deepEqual(errors, {});
    for (const b of blocks) {
      assert.doesNotMatch(`${b.title} ${b.where} ${b.text}`, /[ąćęłńóśźż]/i);
      if (b.run === 'ssh' && sh) assert.equal(spawnSync('sh', ['-n'], { input: b.text, encoding: 'utf8' }).stderr, '', b.title);
    }
  }
});
