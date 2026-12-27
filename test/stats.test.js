import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { firstDay, parseStats, statsCommand } from '../lib/stats.js';
import { nice } from '../public/stats.js';

const dir = spawnSync('sh', ['-c', 'mktemp -d && awk "BEGIN{}"'], { encoding: 'utf8' });
const skip = dir.status === 0 ? false : 'no sh or awk';
const root = (dir.stdout ?? '').trim();
const sh = (x) => { const r = spawnSync('sh', ['-s'], { input: `${x}\n`, encoding: 'utf8' }); return r.stdout; };
test.after(() => { if (!skip) spawnSync('sh', ['-c', 'rm -rf "${1:?}"', 'x', root]); });

test('counts spots, distinct users and disconnects, also across the turn of the year', { skip }, () => {
  const now = Date.UTC(2026, 0, 2, 12);
  const t = (d, h = 1) => Date.UTC(2026, 0, d, h) / 1000;
  const spot = (node) => `14025^SP0ABC^1^x^SP0XYZ^1^1^${node}^1^1^1^1^1^1^`;
  sh(`mkdir -p ${root}/local_data/spots/2025 ${root}/local_data/spots/2026 ${root}/local_data/log/2025 ${root}/local_data/log/2026; cd ${root}/local_data
printf '%s\\n' '${spot('SR0AAA-2')}' '${spot('SR0AAA-2')}' '${spot('SR0BBB-1')}' smieci > spots/2025/365.dat
printf '%s\\n' '${spot('SR0BBB-1')}' > spots/2026/002.dat
printf '%s\\n' '${t(-300)}^DXProt^SR0OLD-1 Disconnected' '${t(0)}^DXProt^SR0BBB-1 Disconnected' > log/2025/12.dat
printf '%s\\n' '${t(2)}^DXCommand^SP0ABC connected from 10.0.0.1 cols 80' '${t(2, 2)}^DXCommand^SP0ABC connected from 10.0.0.1 cols 80' '${t(2)}^DXCommand^SP0XYZ connected from 10.0.0.2' '${t(2)}^DXCommand^SP0AAA-9 connected from 127.0.0.1' '${t(2)}^DXCommand^SP0ABC disconnected' '${t(2)}^DXProt^SR0BBB-1 Disconnected' '${t(2)}^DXProt^SR0BBB-1 connected from 10.0.0.3' > log/2026/01.dat`);
  const r = parseStats(sh(statsCommand(root, firstDay(now) * 86400)), { now, skip: ['SP0AAA-9'] });
  assert.equal(r.days.length, 30);
  assert.deepEqual(r.days.slice(-3).map((d) => [d.spots, d.users, d.drops]), [[3, 0, 1], [null, 0, 0], [1, 2, 1]]);
  assert.deepEqual(r.nodes, [{ call: 'SR0AAA-2', count: 2 }, { call: 'SR0BBB-1', count: 2 }].sort((a, b) => r.nodes.findIndex((n) => n.call === a.call) - r.nodes.findIndex((n) => n.call === b.call)));
  assert.deepEqual(r.partners, [{ call: 'SR0BBB-1', count: 2 }]);
});
test('missing files mean no data, not zeros; a truncated output is an error', { skip }, () => {
  sh(`mkdir -p ${root}/pusty/local_data`);
  const now = Date.now();
  const r = parseStats(sh(statsCommand(`${root}/pusty`, 0)), { now });
  assert.deepEqual([r.days[29].spots, r.days[29].users, r.nodes], [null, null, []]);
  assert.equal(parseStats('S 2026/001 5', { now }), null);
});
test('axis: round numbers', () => assert.deepEqual([0, 3, 9, 10, 11, 130, 7001].map(nice), [2, 4, 10, 10, 20, 200, 8000]));
