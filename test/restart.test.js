import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { checkScript, parseCheck, parseSupervise, revertScript, updateScript } from '../lib/restart.js';

test('restart only when something will bring DXSpider back up', () => {
  const t = (s) => parseSupervise(`${s}\n=====KONIEC`);
  assert.equal(parseSupervise('PID 5'), null);
  assert.deepEqual([t('PID 5\nUSLUGA dxspider.service always ').comesBack, t('PID 5\nUSLUGA dxspider.service always ').user], [true, false]);
  assert.equal(t('PID 5\nUSLUGA dxs.service always --user').user, true);
  assert.equal(t('PID 5\nINITTAB').comesBack, true);
  for (const s of ['PID 5', 'PID 5\nUSLUGA dxspider.service on-failure ', 'PID 5\nUSLUGA dxspider.service no ', 'PID 5\nUSLUGA ssh.service  ']) { assert.equal(t(s).comesBack, false, s); assert.ok(t(s).why, s); }
  assert.match(t('').why, /Nie widzę/);
});

const dir = spawnSync('sh', ['-c', 'mktemp -d && git --version && perl -v'], { encoding: 'utf8' });
const skip = dir.status === 0 ? false : 'no sh, git or perl';
const top = (dir.stdout ?? '').split('\n')[0].trim();
const sh = (x) => { const r = spawnSync('sh', ['-s'], { input: `set -e\n${x}\n`, encoding: 'utf8' }); return { code: r.status, out: (r.stdout + r.stderr).trim() }; };
test.after(() => { if (!skip) spawnSync('sh', ['-c', 'rm -rf "${1:?}"', 'x', top]); });

test('update: list of changes, syntax error rolled back, manual changes stop it', { skip }, () => {
  const root = `${top}/spider`;
  const push = (body, msg) => assert.equal(sh(`cd ${top}/praca; printf '%s\\n' '${body}' > perl/A.pm; git commit -qam '${msg}'; git push -q origin HEAD`).code, 0);
  const made = sh(`cd ${top}; git init -q praca; cd praca; git config user.email t@example.org; git config user.name t; git config core.autocrlf false; mkdir perl local connect; echo x > connect/gb7tlh; echo 'package A; 1;' > perl/A.pm; echo 1 > perl/cluster.pl; git add .; git commit -qm start; cd ..; git clone -q --bare praca zrodlo.git; git -C praca remote add origin ${top}/zrodlo.git; git -c core.autocrlf=false clone -q zrodlo.git spider; git -C spider config core.autocrlf false`);
  assert.equal(made.code, 0, made.out);
  const check = () => sh(checkScript(root));
  assert.equal(parseCheck(check().out).count, 0);
  push('package A; 2;', 'Dobra');
  const good = parseCheck(check().out);
  assert.deepEqual([good.count, good.changes], [1, ['Dobra']]);
  assert.match(sh(updateScript(root, good)).out, /ZMIENIONO/);
  assert.match(sh(revertScript(root, good)).out, /COFNIETO/);
  assert.match(sh(`cat ${root}/perl/A.pm`).out, /1;/);
  assert.match(sh(updateScript(root, good)).out, /ZMIENIONO/);
  push('package A; sub x {', 'Zła');
  const bad = parseCheck(check().out);
  const r = sh(updateScript(root, bad));
  assert.equal(r.code, 1);
  assert.match(r.out, /Nowa wersja ma błąd w perl\/A\.pm/);
  assert.match(sh(`cat ${root}/perl/A.pm`).out, /2;/);
  sh(`rm ${root}/connect/gb7tlh`);
  assert.ok(parseCheck(check().out), 'a removed sample script does not block the update');
  sh(`echo x >> ${root}/perl/cluster.pl`);
  assert.match(check().out, /ręcznie zmienione.*perl\/cluster\.pl/);
});
