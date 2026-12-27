// Backup scripts run in a real shell, with a substituted home directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { NAME, backupScript, compareScript, folderOf, listCommand, parseBackup, parseCompare, parseList, removeScript, restorable, restoreScript } from '../lib/backup.js';
import { reasons } from '../lib/execute.js';

const probe = spawnSync('sh', ['-c', 'mktemp -d'], { encoding: 'utf8' });
const skip = probe.status === 0 ? false : 'no sh shell';
function world(t) {
  const dir = spawnSync('sh', ['-c', 'mktemp -d'], { encoding: 'utf8' }).stdout.trim();
  const sh = (text) => { const r = spawnSync('sh', ['-s'], { input: `HOME='${dir}/dom'\nset -e\n${text}\n`, encoding: 'utf8' }); return { code: r.status, out: (r.stdout + r.stderr).trim() }; };
  t.after(() => spawnSync('sh', ['-c', 'rm -rf "${1:?}"', 'x', dir]));
  const root = `${dir}/spider`;
  assert.equal(sh(`mkdir -p ${dir}/dom ${root}/connect ${root}/local ${root}/local_cmd ${root}/local_data; echo stary > ${root}/connect/sr0aaa-1; echo staly > ${root}/connect/sr0bbb-1; echo cron1 > ${root}/local_cmd/crontab; echo baza > ${root}/local_data/users.v3j`).code, 0);
  return { sh, root, dir };
}

test('backup, comparison and restoring a single file', { skip }, (t) => {
  const { sh, root } = world(t);
  const made = parseBackup(sh(backupScript(root)));
  assert.ok(made.path, JSON.stringify(made));
  const name = made.path.split('/').at(-1);
  assert.match(name, NAME);
  sh(`echo nowy > ${root}/connect/sr0aaa-1; rm ${root}/local_cmd/crontab`);
  assert.deepEqual(parseCompare(sh(compareScript(root, name)).out), [{ file: 'connect/sr0aaa-1', state: 'INNY' }, { file: 'connect/sr0bbb-1', state: 'TAKI' }, { file: 'local_cmd/crontab', state: 'BRAK' }]);
  for (const f of ['connect/sr0aaa-1', 'local_cmd/crontab']) assert.match(sh(restoreScript(root, name, f)).out, /PRZYWROCONO/);
  assert.equal(sh(`cat ${root}/connect/sr0aaa-1 ${root}/connect/sr0aaa-1.bak ${root}/local_cmd/crontab`).out, 'stary\nnowy\ncron1');
  const missing = sh(restoreScript(root, name, 'connect/sr0nic-1'));
  assert.notEqual(missing.code, 0);
  assert.notEqual(sh(`ls ${root}/connect/sr0nic-1`).code, 0);
  assert.equal(sh(`ls -A "$HOME/${folderOf(root)}"`).out, name);
});
test('list from the newest, and only the chosen ones are deleted', { skip }, (t) => {
  const { sh, root } = world(t);
  assert.deepEqual(parseList(sh(listCommand(root)).out).items, []);
  sh(`cd "$HOME/${folderOf(root)}"`+'; for i in 1 2 3; do echo x > 2026010$i-120000-7.tar.gz; touch -d "2026-01-0$i 12:00" 2026010$i-120000-7.tar.gz; done; echo moje > notatki.txt; echo moje > inne.tar.gz');
  const { items, free } = parseList(sh(listCommand(root)).out);
  assert.deepEqual(items.map((x) => x.name.slice(0, 8)), ['20260103', '20260102', '20260101']);
  assert.ok(free > 0);
  assert.match(sh(removeScript(root, [items[2].name])).out, /USUNIETO/);
  assert.equal(sh(`ls "$HOME/${folderOf(root)}"`).out, '20260102-120000-7.tar.gz\n20260103-120000-7.tar.gz\ninne.tar.gz\nnotatki.txt');
});
test('only allowed files and names', () => {
  for (const f of ['../etc/passwd', 'connect/../x', 'connect/sr0aaa-1.bak', 'local/DXVars.pm', 'connect/a;id', 'local_cmd/crontab x']) assert.equal(restorable(f), false, f);
  for (const n of ['../x.tar.gz', '20260101-120000-7.tar.gz;id', '-rf']) assert.equal(NAME.test(n), false, n);
  assert.equal(parseList('Permission denied'), null);
  assert.equal(parseCompare('TAKI connect/sr0aaa-1'), null);
});
test('backup description from the action log', () => {
  const m = reasons(`2026-12-25T18:02:05.911Z KOPIA /home/x/cluster-agent-kopie/a.tar.gz
2026-12-25T18:13:18.760Z START change lock SP0ABC-15 na SR0AAA-3, kopia: /home/x/cluster-agent-kopie/b.tar.gz
2026-12-25T18:13:18.760Z START user SP0ABC na SR0AAA-3, kopia: brak, za zgodą
2026-12-25T18:04:16.756Z START user SP0ABC na SR0AAA-3, kopia: /home/x/cluster-agent-kopie/c.tar.gz`);
  assert.deepEqual([...m], [['a.tar.gz', 'nic, zrobiona na życzenie'], ['b.tar.gz', 'Zablokuj: SP0ABC-15'], ['c.tar.gz', 'dodanie użytkownika: SP0ABC']]);
});
test('every node on the server has its own backup directory', () => {
  assert.equal(folderOf('/spider'), 'cluster-agent-kopie');
  assert.equal(folderOf('/home/sysop/spider2'), 'cluster-agent-kopie-home-sysop-spider2');
});
