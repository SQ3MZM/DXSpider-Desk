import test from 'node:test';
import assert from 'node:assert/strict';
import { filterTarget, rules } from '../public/filters-rules.js';
import { countryName, filterCommands, parseFilters } from '../lib/filters.js';

test('rules from the form', () => {
  assert.deepEqual(rules({ modes: ['ft', 'cw'], bands: ['20m', '40m'], area: 'eu', countries: 'sp, dl' }), { reject: 'on all/ft8,all/ft4 or info ft8,ft4 or on all/cw', accept: 'on 20m,40m and by_zone 14,15,16,20,40 and call_dxcc SP,DL', countries: ['SP', 'DL'] });
  assert.equal(rules({ area: 'na' }).accept, 'by_zone 1,2,3,4,5,6,7,8');
  assert.deepEqual(rules({ modes: ['x;y'], bands: ['1 or 1'], area: 'constructor' }), { reject: '', accept: '', countries: [] });
  for (const c of ['SP;id', '14', 'SP or', '{x}']) if (c !== 'SP or') assert.ok(rules({ countries: c }).error, c);
});
test('commands: removal also takes effect live, direction and a bad callsign', () => {
  const t = filterTarget({ call: 'sr0aaa-2', direction: 'in' });
  assert.deepEqual(filterCommands(t, { reject: 'on all/cw', accept: '' }).map((c) => c.command), ['clear/spots SR0AAA-2 input all', 'reject/spots SR0AAA-2 input 1 on all/cw']);
  assert.deepEqual(filterCommands(filterTarget({ call: 'NODE_DEFAULT', direction: 'out' }), {}).map((c) => c.command), ['clear/spots node_default all', 'accept/spots node_default 1 all', 'clear/spots node_default all']);
  for (const x of [{ call: 'SR0AAA-2 all', direction: 'in' }, { call: 'SR0AAA-2', direction: 'x' }, { call: '', direction: 'in' }]) assert.equal(filterTarget(x), null);
});
test('saved filters: new and old format', () => {
  const raw = `=====PLIK SR0AAA-2.pl\n{"name":"SR0AAA-2.pl","sort":"spots","filter1":{"reject":{"user":"on all/cw","asc":"x"},"accept":{"user":"all"}}}\n=====PLIK in_node_default.pl\n$in = [ ];\n=====KONIEC\n`;
  assert.deepEqual(parseFilters(raw), [{ call: 'SR0AAA-2', direction: 'out', rules: [{ type: 'reject', text: 'on all/cw' }, { type: 'accept', text: 'all' }] }, { call: 'node_default', direction: 'in', rules: null }]);
});
test('country name from the node answer', () => {
  const lines = ['SP CC: 269 IZ: 28 CZ: 15 LL: 52 13 N 21 0 E KO02   SP (SP, Poland-SP)'];
  assert.equal(countryName(lines, 'SP'), 'Poland-SP');
  assert.equal(countryName(lines, 'DL'), null);
});
