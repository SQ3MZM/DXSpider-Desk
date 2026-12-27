import test from 'node:test';
import assert from 'node:assert/strict';
import { inBand, suspects } from '../lib/suspects.js';

const T = 1700000000;
const make = (n, x, step = 600) => Array.from({ length: n }, (_, i) => ({ freq: 14025, dx: `SP${i % 10}AA${String.fromCharCode(65 + i)}`, by: 'SP0ABC', time: T + i * step, comment: '', node: 'SR0AAA-2', ip: '', ...x }));
const why = (list) => suspects(list).map((x) => [x.call, ...x.reasons]);

test('ordinary spotting and automatic stations are not suspicious', () => {
  assert.deepEqual(why(make(19, {}, 10)), []);
  assert.deepEqual(why(make(2, { dx: 'SP0ABC/P' })), []);
  assert.deepEqual(why(make(24, { by: 'SP0ABC-#' }, 1)), []);
  assert.deepEqual(why(make(20, { dx: 'VP2MAA' }, 3600)), []);
});
test('self-spotting, the same one over and over, flooding and out of band', () => {
  assert.deepEqual(why(make(3, { dx: 'SP0ABC/P', by: 'SP0ABC-1' })), [['SP0ABC', 'spotuje sam siebie: 3 razy']]);
  assert.deepEqual(why(make(5, { dx: 'VP2MAA' }, 300)), [['SP0ABC', 'w kółko VP2MAA: 5 razy w pół godziny']]);
  assert.match(why(make(20, {}, 5))[0][1], /zalewa listę: 20/);
  assert.deepEqual(why(make(2, { freq: 27555 })), [['SP0ABC', 'poza pasmami amatorskimi: 27555 kHz (2 razy)']]);
});
test('bands', () => {
  for (const f of [136, 1840, 5357, 7074, 14350, 50313, 70200, 144300, 432200, 1296200, 10489550, 47088000]) assert.ok(inBand(f), f);
  for (const f of [100, 6999, 14351, 27555, 100000]) assert.ok(!inBand(f), f);
});
