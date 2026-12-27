import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { checkCrontab, dropScript, isParked, parkedCommand, parseFile, parseParked, readFileCommand, saveScript, unparkScript } from '../lib/files.js';
import { review } from '../public/crontab.js';
import { cardCommand, parseCard } from '../lib/card.js';

const dir = spawnSync('sh', ['-c', 'mktemp -d'], { encoding: 'utf8' });
const skip = dir.status === 0 ? false : 'no sh shell';
const root = (dir.stdout ?? '').trim();
const sh = (x) => { const r = spawnSync('sh', ['-s'], { input: `set -e\n${x}\n`, encoding: 'utf8' }); return { code: r.status, out: (r.stdout + r.stderr).trim() }; };
test.after(() => { if (!skip) spawnSync('sh', ['-c', 'rm -rf "${1:?}"', 'x', root]); });

test('editor: saving, backup, detecting a foreign change and an error in the command', { skip }, () => {
  sh(`mkdir -p ${root}/local_cmd ${root}/scripts; echo '# stare' > ${root}/local_cmd/crontab`);
  const read = (k) => parseFile(sh(readFileCommand(root, k)).out);
  const one = read('crontab');
  assert.equal(one.text, '# stare');
  const text = "0,10 * * * * start_connect('SR0AAA-1') unless connected('SR0AAA-1')\n5 1 * * * run_cmd(\"export_users\")";
  const saved = sh(saveScript(root, 'crontab', one.mark, text));
  assert.match(saved.out, /ZAPISANO/);
  assert.equal(read('crontab').text, text);
  assert.equal(sh(`cat ${root}/local_cmd/crontab.bak`).out, '# stare');
  assert.match(sh(saveScript(root, 'crontab', one.mark, 'x')).out, /Ktoś zmienił/);
  const bad = sh(saveScript(root, 'crontab', read('crontab').mark, "0 * * * * run_cmd('links'"));
  assert.notEqual(bad.code, 0);
  assert.match(bad.out, /Wiersz 1: błąd w poleceniu/);
  assert.equal(read('crontab').text, text);
  assert.equal(read('startup').mark, 'brak');
  assert.match(sh(saveScript(root, 'startup', 'brak', 'set/var $x = 1')).out, /ZAPISANO/);
  assert.equal(read('startup').text, 'set/var $x = 1');
});
test('crontab: a split job and an update without a backup are pointed out and corrected', () => {
  const text = "# x\n0 2 * * * run_cmd('check_build')\n20 4 * * 1,2 spawn('cd /a; wget -qN \nhttps://example.org/a.pl\n-O /a/a.pl')\n22 4 * * * run_cmd('load/cmd')\n\n0 1 * * * run_cmd('check_build N 3')";
  const { notes, fixed } = review(text);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /Wiersz 2:.*bez robienia kopii/);
  assert.match(notes[1], /Wiersz 3 jest rozbity na kilka \(razem 3\)/);
  assert.equal(fixed, "# x\n0 2 * * * run_cmd('check_build Y 10')\n20 4 * * 1,2 spawn('cd /a; wget -qN https://example.org/a.pl -O /a/a.pl')\n22 4 * * * run_cmd('load/cmd')\n\n0 1 * * * run_cmd('check_build N 3')");
  assert.deepEqual(review(fixed), { notes: [], fixed });
  assert.deepEqual(checkCrontab(fixed).errors, []);
});
test('crontab: DXSpider rules', () => {
  assert.deepEqual(checkCrontab('# x\nLOCALE = UTC\n0,10-20 * 1 * 0-6 run_cmd("x")\n'), { errors: [], notes: [] });
  for (const l of ['*/5 * * * * x', '0 24 * * * x', '0 * * * 7 x', '0 * * * x', '0 5-2 * * * x']) assert.equal(checkCrontab(l).errors.length, 1, l);
  assert.equal(checkCrontab('0 1 1 1 * x').notes.length, 1);
});
test('files set aside: list, restoring without overwriting, swapping with .bak, deleting', { skip }, () => {
  sh(`mkdir -p ${root}/connect ${root}/filter/spots; cd ${root}; echo s > connect/sr0aaa-1.usuniety-20260101120000; echo nowy > connect/sr0bbb-1; echo stary > connect/sr0bbb-1.bak; echo f > filter/spots/in_SR0AAA-1.pl.usuniety-20260101120000; echo r > connect/README`);
  const list = parseParked(sh(parkedCommand(root)).out).map((x) => x.file).sort();
  assert.deepEqual(list, ['connect/sr0aaa-1.usuniety-20260101120000', 'connect/sr0bbb-1.bak', 'filter/spots/in_SR0AAA-1.pl.usuniety-20260101120000', 'local_cmd/crontab.bak']);
  assert.match(sh(unparkScript(root, list[0])).out, /PRZYWROCONO/);
  assert.equal(sh(`cat ${root}/connect/sr0aaa-1`).out, 's');
  sh(`echo x > ${root}/${list[0]}`);
  assert.match(sh(unparkScript(root, list[0])).out, /już istnieje/);
  sh(unparkScript(root, list[1]));
  assert.equal(sh(`cat ${root}/connect/sr0bbb-1 ${root}/connect/sr0bbb-1.bak`).out, 'stary\nnowy');
  assert.match(sh(dropScript(root, list[2])).out, /USUNIETO/);
  const rest = parseParked(sh(parkedCommand(root)).out).map((x) => x.file);
  assert.equal(rest.length, 3);
  assert.match(sh(dropScript(root, [...rest, 'connect/juz-nie-ma.bak'])).out, /USUNIETO/);
  assert.deepEqual(parseParked(sh(parkedCommand(root)).out), []);
  assert.equal(sh(`cd ${root}; ls connect local_cmd`).out.replace(/\s+/g, ' '), 'connect: README sr0aaa-1 sr0bbb-1 local_cmd: crontab');
  for (const f of ['connect/README', 'connect/../x.bak', "connect/a'b.bak", 'local/DXVars.pm', 'connect/sr0bbb-1']) assert.equal(isParked(f), false, f);
});
test('card: fields from the database, no password', { skip }, () => {
  sh(`mkdir -p ${root}/local_data; printf 'SP0ABCD\\t{"name":"Zły"}\\nSP0ABC\\t{"call":"SP0ABC","sort":"U","name":"Jan","passwd":"tajne\\\\"x","priv":5,"lastin":1700000000,"connlist":[[1,2],[1700000000,1700000100,"x"]]}\\n' > ${root}/local_data/user_json`); // made-up password, shipshape:allow-secret
  const { out } = sh(cardCommand(root, 'SP0ABC'));
  assert.ok(!out.includes('tajne'));
  const c = parseCard(out);
  assert.deepEqual([c.live, c.user.name, c.user.password, c.user.level, c.user.node, c.user.visits[0]], [false, 'Jan', true, 5, false, { from: 1700000000, to: 1700000100 }]);
  assert.equal(parseCard(sh(cardCommand(root, 'SP0NIC')).out).user, null);
});
