// Change scripts run in a real shell, on sample files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { newChange } from '../public/generate.js';

const has = spawnSync('sh', ['-c', 'mktemp -d'], { encoding: 'utf8' });
const skip = has.status === 0 ? false : 'no sh shell';
const sh = (text, ...args) => spawnSync('sh', ['-s', ...args], { input: text, encoding: 'utf8' });
const CRON = `# przykład: start_connect('SR0INN-1')
0,10 * * * * start_connect('SR0AAA-1') unless connected('SR0AAA-1')
0,10 * * * * start_connect("SR0AAA-11") unless connected("SR0AAA-11")
0,10 * * * * start_connect('SR0BBB-1') unless connected('SR0BBB-1')
`;
const LINK = `timeout 60
connect telnet stary.example.org 7300
'login:' 'SR0ME-1'
'password:' 'stare123'
`; // made-up password, shipshape:allow-secret
function world(t, { cron = CRON, link = LINK } = {}) {
  const root = spawnSync('sh', ['-c', 'mktemp -d'], { encoding: 'utf8' }).stdout.trim();
  t.after(() => sh(`rm -rf "\${1:?}"`, root));
  const put = (f, x) => assert.equal(sh(`mkdir -p ${root}/connect ${root}/local_cmd; cat > ${root}/${f} <<'KON'\n${x}KON\n`).status, 0);
  put('local_cmd/crontab', cron);
  put('connect/sr0aaa-1', link);
  return {
    root,
    read: (f) => sh(`cat ${root}/${f}`).stdout,
    ls: () => sh(`ls ${root}/connect`).stdout,
    run: (action, more = {}) => {
      const { errors, blocks } = newChange({ myNode: 'SR0ME-1', root, call: 'SR0AAA-1', action, ...more });
      assert.deepEqual(errors, {});
      return sh(`set -e\n${blocks.find((b) => b.run === 'ssh').text}\n`);
    },
  };
}

test('a new address changes only one line and leaves a backup', { skip }, (t) => {
  const w = world(t);
  assert.equal(w.run('address', { host: '192.0.2.5', port: '8000' }).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), LINK.replace('stary.example.org 7300', '192.0.2.5 8000'));
  assert.equal(w.read('connect/sr0aaa-1.bak'), LINK);
});
test('password at the partner: change, addition and refusal for an unusual script', { skip }, (t) => {
  const pw = { theirPassword: 'nowe5678' }; // made-up password, shipshape:allow-secret
  // the password must not be passed as an argument of an external command, because it shows up in the process list
  const { text } = newChange({ myNode: 'SR0ME-1', root: '/spider', call: 'SR0AAA-1', action: 'theirPassword', ...pw }).blocks[0];
  assert.ok(text.split('\n').every((l) => !l.includes(pw.theirPassword) || !/\bsed\b/.test(l)));
  let w = world(t);
  assert.equal(w.run('theirPassword', pw).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), LINK.replace('stare123', 'nowe5678'));
  w = world(t, { link: LINK.split('\n').slice(0, 3).join('\n') + '\n' });
  assert.equal(w.run('theirPassword', pw).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), LINK.replace('stare123', 'nowe5678'));
  const odd = `${LINK}'password again:' 'stare123'\n`; // made-up password, shipshape:allow-secret
  w = world(t, { link: odd });
  const r = w.run('theirPassword', pw);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Nietypowy/);
  assert.equal(w.read('connect/sr0aaa-1'), odd);
});
test('link: switching off and on affects only this callsign', { skip }, (t) => {
  const w = world(t);
  assert.equal(w.run('linkOff').status, 0);
  assert.equal(w.read('local_cmd/crontab'), CRON.replace("0,10 * * * * start_connect('SR0AAA-1')", "# 0,10 * * * * start_connect('SR0AAA-1')"));
  assert.match(w.run('linkOff').stdout, /nie ma włączonego/);
  assert.equal(w.run('linkOn').status, 0);
  assert.equal(w.read('local_cmd/crontab'), CRON);
  assert.match(w.run('linkOn').stdout, /już włączony/);
});
test('node removal: gone from the crontab, the script stays under another name', { skip }, (t) => {
  const w = world(t);
  assert.equal(w.run('removeNode').status, 0);
  assert.equal(w.read('local_cmd/crontab'), CRON.split('\n').filter((l) => !l.includes("'SR0AAA-1'")).join('\n'));
  assert.match(w.ls(), /^sr0aaa-1\.usuniety-\d{14}$/m);
});
test('bad input produces no commands', () => {
  const ok = { myNode: 'SR0ME-1', root: '/spider', call: 'SR0AAA-1' };
  for (const bad of [{ action: 'x' }, { action: 'address', host: 'a;id', port: '1' }, { action: 'theirPassword', theirPassword: "a'b\"cdef" }, { action: 'lock', call: "SR0';id" }, { action: 'lock', call: 'SR0ME-1' }]) assert.equal(newChange({ ...ok, ...bad }).blocks.length, 0, JSON.stringify(bad));
});
test('node removal: filters and the old script backup set aside, hand-written files only pointed out', { skip }, (t) => {
  const w = world(t);
  const at = w.root;
  sh(`cd ${at}; mkdir -p filter/spots filter/route scripts; echo x > connect/sr0aaa-1.bak
for f in spots/SR0AAA-1 spots/in_SR0AAA-1 route/sr0bbb-1 spots/SR0AAA-11 spots/node_default; do echo x > filter/$f.pl; done
echo 'set/hops SR0AAA-1 5' > scripts/startup; echo 'set/hops SR0AAA-11 5' > scripts/inny`);
  const r = w.run('removeNode');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /sprawdź ręcznie\):\n\S+\/scripts\/startup\nUsunięto/);
  const left = sh(`cd ${at}; ls -d connect/* filter/*/*; cat scripts/startup`).stdout.replace(/usuniety-\d{14}/g, 'usuniety');
  assert.deepEqual(left.trim().split('\n').sort(), ['connect/sr0aaa-1.bak.usuniety', 'connect/sr0aaa-1.usuniety', 'filter/route/sr0bbb-1.pl', 'filter/spots/SR0AAA-1.pl.usuniety', 'filter/spots/SR0AAA-11.pl', 'filter/spots/in_SR0AAA-1.pl.usuniety', 'filter/spots/node_default.pl', 'set/hops SR0AAA-1 5'].sort());
  // Second time: there is nothing left to set aside, but that is not an error.
  assert.equal(w.run('removeNode').status, 0);
});
test('link over SSH: the address changes the same way, and no password goes into a script with a key', { skip }, (t) => {
  const pw = { theirPassword: 'nowe5678' }; // made-up password, shipshape:allow-secret
  const link = LINK.replace('telnet stary.example.org 7300', 'ssh stary.example.org 7322');
  const key = link.replace(/'password:'.*\n/, 'auth key\n');
  let w = world(t, { link });
  assert.equal(w.run('theirPassword', pw).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), link.replace('stare123', 'nowe5678'));
  w = world(t, { link: key });
  const r = w.run('theirPassword', pw);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /kluczem SSH/);
  assert.equal(w.read('connect/sr0aaa-1'), key);
  assert.equal(w.run('address', { host: 'nowy.example.org', port: '7323' }).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), key.replace('stary.example.org 7322', 'nowy.example.org 7323'));
});
const KEY = `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${'a'.repeat(43)}`;
test('Telnet to SSH and back: the password stays, the partner key is guarded', { skip }, (t) => {
  const to = { host: 'Dx.example.org', port: '7322' };
  const w = world(t);
  const run = (more) => {
    const { errors, blocks } = newChange({ myNode: 'SR0ME-1', root: w.root, call: 'SR0AAA-1', action: 'transport', ...to, ...more });
    assert.deepEqual(errors, {});
    return sh(`set -e\n${blocks.map((b) => b.text).join('\n')}\n`);
  };
  const noSsh = run({ link: 'sshKey' });
  assert.equal(noSsh.status, 1);
  assert.match(noSsh.stdout, /nie jest włączone SSH/);
  assert.equal(w.read('connect/sr0aaa-1'), LINK);
  sh(`mkdir -p ${w.root}/local ${w.root}/local_data/ssh; echo '  ["0.0.0.0", 7322, "SSH"],' > ${w.root}/local/Listeners.pm; printf 'inny.example.org ssh-ed25519 BBBB' > ${w.root}/local_data/ssh/known_hosts`);
  assert.equal(run({ link: 'sshPassword', theirHostKey: `${KEY} ktos@komputer` }).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), LINK.replace('telnet stary.example.org 7300', 'ssh Dx.example.org 7322'));
  assert.equal(w.read('local_data/ssh/known_hosts'), `inny.example.org ssh-ed25519 BBBB\n[dx.example.org]:7322 ${KEY}\n`);
  assert.equal(run({ link: 'telnet', port: '7300' }).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), LINK.replace('stary', 'Dx'));
  const other = run({ link: 'sshKey', theirHostKey: KEY.replace('aaaa', 'bbbb') });
  assert.equal(other.status, 1);
  assert.match(other.stdout, /inny klucz serwera/);
  assert.equal(run({ link: 'sshKey', theirHostKey: KEY }).status, 0);
  assert.equal(w.read('connect/sr0aaa-1'), "timeout 60\nconnect ssh Dx.example.org 7322\n'login:' 'SR0ME-1'\nauth key\n");
  assert.equal(w.read('local_data/ssh/known_hosts').split(KEY).length, 2);
  assert.match(run({ link: 'sshPassword' }).stdout, /nie ma hasła/);
});
test('SSH keys: accepted only whole and without extras', () => {
  const make = (theirKey) => newChange({ myNode: 'SR0ME-1', root: '/spider', call: 'SP0ABC', action: 'sshKey', theirKey });
  assert.equal(make(`${KEY} jan@pc`).blocks[0].text, `set/sshkey SP0ABC ${KEY}`);
  for (const bad of ['', 'ssh-ed25519 krotki', `${KEY}';id`, `ssh-rsa ${KEY.split(' ')[1]}`, KEY.split(' ')[1]]) assert.ok(make(bad).errors.theirKey, bad);
});
test('node removal: a script tracked by git does not come back with an update, similar ones are left alone', { skip: skip || (sh('git --version').status !== 0 && 'no git') }, (t) => {
  const w = world(t);
  const git = `cd ${w.root}; git -c init.defaultBranch=mojo`;
  const made = sh(`set -e; cp ${w.root}/connect/sr0aaa-1 ${w.root}/connect/sr0aaa-11; ${git} init -q; git config user.email t@example.org; git config user.name t; git config core.autocrlf false; git add connect; git commit -qm x`);
  assert.equal(made.status, 0, made.stderr);
  const r = w.run('removeNode');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Aktualizacja już go nie przywróci/);
  const after = sh(`cd ${w.root}; git status --porcelain --untracked-files=no; rm connect/sr0aaa-11; git checkout -q -f -B mojo HEAD; git reset -q --hard; ls connect`).stdout;
  assert.match(after, /^sr0aaa-1\.usuniety-\d{14}\nsr0aaa-11\n$/);
});
