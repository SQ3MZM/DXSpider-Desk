import test from 'node:test';
import assert from 'node:assert/strict';
import { hasWord, blockCommand, parseLists, parseSpots } from '../lib/spots.js';

test('spoty: pola, kolejność, uszkodzone wiersze pominięte', () => {
  const row = (t, by, ip) => `14025.0^SP0DX^${t}^CQ up 2^${by}^269^269^SR0AAA-2^28^15^28^15^^^${ip}^0^0`;
  const s = parseSpots(`${row(100, 'SP0ABC', '192.0.2.7')}\nuszkodzony^wiersz\n${row(200, 'SP0XYZ', '')}\n=====KONIEC\n`);
  assert.deepEqual(s.map((x) => [x.by, x.dx, x.node, x.ip, x.freq]), [['SP0XYZ', 'SP0DX', 'SR0AAA-2', '', 14025], ['SP0ABC', 'SP0DX', 'SR0AAA-2', '192.0.2.7', 14025]]);
  assert.equal(parseSpots(''), null);
});
test('blokady: komendy, odpowiedzi i odmowa przy złych danych', () => {
  const ok = (list, value, on = true) => blockCommand({ list, value, on });
  assert.equal(ok('spotter', 'sp0abc-7').command, 'set/badspotter SP0ABC');
  assert.equal(ok('dx', 'SP0ABC/P', false).command, 'unset/baddx SP0ABC/P');
  assert.equal(ok('node', 'SR0AAA-2').command, 'set/badnode SR0AAA-2');
  assert.match('SR0AAA-2 added to badnode', ok('node', 'SR0AAA-2').expect);
  assert.match('SR0AAA-2 removed from badnode', ok('node', 'SR0AAA-2', false).expect);
  assert.doesNotMatch('*** You are not allowed', ok('node', 'SR0AAA-2').expect);
  assert.equal(ok('ip', '192.0.2.0/24').command, 'set/badip 192.0.2.0/24');
  assert.match("set/badip: added 1 entries to badip.local : '192.0.2.7'", ok('ip', '192.0.2.7').expect);
  assert.match("unset/badip: '192.0.2.7' removed from badip.local", ok('ip', '192.0.2.7', false).expect);
  for (const [l, v] of [['ip', '127.0.0.1'], ['ip', '10.0.0.0/8'], ['ip', 'x 1.2.3.4'], ['ip', '1.2.3.4/24/1'], ['spotter', 'SP0ABC SP0XYZ'], ['spotter', '*'], ['node', 'A;B'], ['x', 'SP0ABC'], ['constructor', 'SP0ABC'], ['dx', '']]) assert.equal(ok(l, v), null, `${l} ${v}`);
});
test('listy blokad: oba formaty plików, obce listy IP tylko policzone', () => {
  const r = parseLists(`=====PLIK badnode 4\nbless( {\n  'SR0BAD-1' => 1700000000,\n  SR0BAD => '1700000000',\n  name => 'badnode'\n}, 'DXHash' )\n=====PLIK badspotter.local 2\n# moje\nSP0ZLY SP0GOR # spam\n=====PLIK badip.local 1\n192.0.2.7\n=====PLIK badip.tor 1200\n=====KONIEC\n`);
  assert.deepEqual([r.node.map((x) => x.value), r.spotter.map((x) => x.value), r.ip.map((x) => x.value), r.dx, r.others], [['SR0BAD', 'SR0BAD-1'], ['SP0GOR', 'SP0ZLY'], ['192.0.2.7'], [], [{ file: 'badip.tor', count: 1200 }]]);
});

test('zakazane słowa: komendy, lista i dopasowanie jak w DXSpiderze', () => {
  const add = blockCommand({ list: 'word', value: 'brzydkie', on: true });
  assert.equal(add.command, 'set/badword BRZYDKIE');
  assert.match('BadWord BRZYDKIE added', add.expect);
  assert.match('BadWord BRZYDKIE: BadWords: already defined', add.expect);
  assert.doesNotMatch('BadWord BRZYDKIE: BadWords: invalid word', add.expect);
  assert.match('BadWord BRZYDKIE removed', blockCommand({ list: 'word', value: 'BRZYDKIE', on: false }).expect);
  for (const v of ['ab', 'dwa slowa', 'żółć', 'a-b-c', '123']) assert.equal(blockCommand({ list: 'word', value: v, on: true }), null, v);
  assert.deepEqual(parseLists('=====PLIK badword.new 2\n# x\nZLE\nGORSZE\n=====KONIEC\n').word.map((x) => x.value), ['GORSZE', 'ZLE']);
  assert.ok(hasWord('to jest BRZZYDKIE', 'brzydkie') && hasWord('brzydkiego', 'brzydkie') && hasWord('p0l0', 'POLO') && hasWord('z l e', 'zle'));
  assert.ok(!hasWord('niebrzydkie', 'brzydkie'));
});
test('blokady: wpisy z zestawu DXSpidera odróżnione od reszty', () => {
  const lists = "=====PLIK badspotter 3\nbless( {\n  W3LPL => 1,\n  SP0ZLY => 1700000000\n}, 'DXHash' )\n";
  const kit = "=====ZESTAW badspotter\nbless( {\n  name => 'badspotter',\n  W3LPL => 1,\n  UT4VL => 1\n}, 'DXHash' )\n";
  assert.deepEqual(parseLists(`${lists}${kit}=====KONIEC\n`).spotter, [{ value: 'SP0ZLY', since: 1700000000, kit: false }, { value: 'W3LPL', since: 1, kit: true }]);
  assert.equal(parseLists(`${lists}=====KONIEC\n`).spotter[0].kit, undefined);
});
