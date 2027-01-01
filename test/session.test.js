// A fake SSH server and a fake DXSpider; the answer format is copied from a real node (1.57).
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ssh2 from 'ssh2';
import { parseLinks } from '../lib/dxspider.js';
import { expected } from '../lib/execute.js';

const dir = mkdtempSync(join(tmpdir(), 'ca-'));
process.env.KNOWN_HOSTS = join(dir, 'known.json');
process.env.REFRESH_MS = '100';
process.env.ACTION_LOG = join(dir, 'dziennik.log');
process.env.LOGIN_GAP_MS = '1';
process.env.ALLOW_LOCAL_PROBE = '1';
process.env.BACKUP_DIR = join(dir, 'kopie');
process.env.SETTINGS = join(dir, 'settings.json');
const session = await import('../lib/session.js');
test.after(() => { session.disconnect(); rmSync(dir, { recursive: true, force: true }); });

const HEAD = ['                                                  Ave  Obs  Ping  Next      Filters',
  '  Callsign Type Started                 Uptime    RTT Count Int.  Ping Iso? In  Out PC92? Address'];
const ROWS = ['  SR0XXX-3 DXSP 24-Dec-2026 2144Z           5s   0.00   2    300   448               Y    local',
  '  SR0YYY-2 CCCL 01-Dec-2026 0102Z  23d 20h 42m   0.12   2    300   148                    10.0.0.7',
  '  SK0MMR-1 RBN  24-Dec-2026 2144Z       1h 5s               0     0                    '];

test('parser of links lines', () => {
  const l = parseLinks([...HEAD, ...ROWS, 'DX de SP0AAA: 14025.0 SR0XXX-3 DXSP']);
  assert.deepEqual(l.map((x) => [x.call, x.type, x.uptime, x.rtt, x.address]), [['SR0XXX-3', 'DXSpider', '5s', 0, 'local'], ['SR0YYY-2', 'CC Cluster', '23d 20h 42m', 0.12, '10.0.0.7'], ['SK0MMR-1', 'RBN', '1h 5s', null, '']]);
});

const listen = async (s) => { s.listen(0, '127.0.0.1'); await once(s, 'listening'); return s.address().port; };
async function world(t, { rows = ROWS, busy = '', throttled = '-', known = [], refuse = '', shellCode = 0, script = '', route = '', backupCode = 0 } = {}) {
  rmSync(process.env.KNOWN_HOSTS, { force: true }); // the system may give two tests the same port
  const w = { rows, received: [], execs: [], scripts: [], backups: 0, passwords: [], dxSockets: [] };
  const dx = net.createServer((sock) => {
    w.dxSockets.push(sock); sock.on('error', () => {});
    let rest = '';
    sock.on('data', (d) => {
      const parts = (rest + d).split('\n'); rest = parts.pop();
      for (const p of parts) {
        w.received.push(p);
        const say = (...a) => a.forEach((x) => sock.write(`D${/^\w([^|]*)/.exec(p)[1]}|${x}\n`));
        if (p[0] === 'A') { if (p.startsWith(`A${throttled}|`)) sock.destroy(); else if (busy && p.startsWith(`A${busy}|`)) say('Another session for SP0AAA-9 is already connected. Disconnect the existing session and continue? (Y/N):'); else say('Hello', 'SP0AAA-9 de SR0AAA-2 24-Dec-2026 2145Z dxspider %3E'); }
        else if (p[0] === 'I' && !p.endsWith('|links')) {
          const cmd = p.split('|')[1];
          const [name, call] = cmd.split(' ');
          if (cmd === 'who') { say('  SP0GST USER EUR  Jan      24-Dec-2026 2100Z 10.0.0.9', '  SP0AAA-9 USER EUR  Jan      24-Dec-2026 2145Z 127.0.0.1', '  SR0XXX-3 NODE DXSP Jan      24-Dec-2026 2144Z 10.0.0.7', 'SP0AAA-9 de SR0AAA-2 24-Dec-2026 2145Z dxspider >'); continue; }
          if (cmd === 'shutdown') { w.pid = 101; w.rows = [ROWS[1]]; w.dxSockets.forEach((x) => x.destroy()); return; }
          const reply = { 'create/user': `User ${call} has been created`, 'set/register': `${call} registered`, 'set/password': `Password set or changed for ${call}`,
            'set/spider': `${call} created as DXSpider style Node`, 'show/node': `${call}    Spider`, 'unset/password': `Password removed for ${call}`, 'set/lockout': `${call} Locked out`, 'unset/lockout': `${call} Unlocked`, disconnect: w.rows.some((r) => r.includes(call)) ? `Channel ${call} disconnected` : `${call} not connected locally`, 'delete/user': `User ${call} has been deleted`,
            'show/route': route || `${call} not in Routing Table`, connect: `connection to ${call} started`,
            spoof: `spoof ${call}: Your name is now 'Jan'`, 'show/station': known.includes(call) || w.received.some((x) => x.includes(`create/user ${call}`)) ? `User         : ${call}` : `*** User record for ${call} not found ***` }[name] ?? 'Page Length is now 0 lines';
          if (name === 'connect') w.rows = [...w.rows, ROWS[0].replace('SR0XXX-3', call)];
          say('DX de SP0XYZ:     14025.0  SP0ABC', name === refuse ? 'Not Allowed' : reply, 'SP0AAA de SR0AAA-2 24-Dec-2026 2145Z dxspider >');
        } else if (p.endsWith('|links')) say(HEAD[0], HEAD[1], w.rows[0], 'DX de SP0XYZ:     14025.0  SP0ABC', ...w.rows.slice(1), 'SP0AAA-9 de SR0AAA-2 24-Dec-2026 2145Z dxspider >');
      }
    });
  });
  const dxPort = await listen(dx);
  const key = ssh2.utils.generateKeyPairSync('ed25519').private;
  const ssh = new ssh2.Server({ hostKeys: [key] }, (c) => {
    c.on('error', () => {});
    c.on('authentication', (a) => { if (a.method === 'publickey' && w.publicKey) { const k = ssh2.utils.parseKey(w.publicKey); if (!a.key.data.equals(k.getPublicSSH()) || (a.signature && k.verify(a.blob, a.signature, a.hashAlgo) !== true)) return a.reject(['publickey']); w.byKey = true; return a.accept(); } if (a.method !== 'password') return a.reject(['password']); w.passwords.push(a.password); return a.password === 'dobre' ? a.accept() : a.reject(['password']); });
    c.on('ready', () => {
      c.on('session', (ok) => ok().on('exec', (accept, _r, info) => {
        w.execs.push(info.command);
        const s = accept();
        if (info.command === 'sh -s') { let b = ''; s.on('data', (d) => { b += d; }); s.on('end', async () => { if (w.slow && b.includes('JAK-PRZYWROCIC')) await new Promise((r) => setTimeout(r, w.slow)); if (/rm (-f )?-- ['2]/.test(b)) { w.removed = b; s.write('USUNIETO'); s.exit(0); s.end(); return; } if (b.includes('JAK-PRZYWROCIC')) { w.backups++; s.write(backupCode ? 'Za mało miejsca' : `KOPIA /home/x/${w.backupName ?? 'k.tar.gz'}\nBAZA jest\nRAZEM 3 12M\n`); s.exit(backupCode); s.end(); return; } w.scripts.push(b); if (shellCode) s.stderr.write('Permission denied'); s.exit(shellCode); s.end(); }); return; }
        if (info.command.includes('WOLNE')) { s.write(`${(w.copies ?? []).map((n, i) => `${n} 100 ${1000 - i}`).join('\n')}\n=====WOLNE 5000\n`); s.exit(0); s.end(); return; }
        if (info.command.includes('cluster.lck')) { s.write(`PID ${w.pid ?? 100}\nUSLUGA dxspider.service always \n=====KONIEC\n`); s.exit(0); s.end(); return; }
        if (info.command.startsWith('sha256sum')) { s.write(`${w.sum}\n`); s.exit(0); s.end(); return; }
        if (info.command.startsWith('cat "$HOME')) { s.write(w.file); s.exit(0); s.end(); return; }
        if (/telnet/.test(info.command)) { s.write(script); s.exit(0); s.end(); return; }
        s.write(info.command.startsWith('ls') ? `sr0xxx-3\nsr0zzz-4\nsr0zzz-4.bak\nREADME\n${w.connect ?? ''}` : `$mycall = "SR0AAA-2";\n$myalias = "SP0AAA";\n$clusterport=${dxPort};\n`);
        s.exit(0); s.end();
      }));
      c.on('tcpip', (accept, reject, info) => { const up = net.connect(info.destPort, info.destIP); let ok = false; up.on('error', () => { if (!ok) reject(); }); up.on('connect', () => { ok = true; const s = accept(); s.on('error', () => {}); s.pipe(up).pipe(s); up.on('close', () => s.close()); }); });
    });
  });
  const port = await listen(ssh);
  t.after(() => { session.disconnect(); ssh.close(); dx.close(); w.dxSockets.forEach((s) => s.destroy()); });
  w.input = { host: '127.0.0.1', port, username: 'sysop', password: 'dobre', root: '/spider' };
  return w;
}

test('unknown server: fingerprint first, no password sent; then the map and only allowed commands', async (t) => {
  const w = await world(t);
  const first = await session.connect(w.input);
  assert.match(first.fingerprint, /^SHA256:/);
  assert.equal(w.passwords.length, 0);
  const s = await session.connect({ ...w.input, trust: first.fingerprint });
  assert.deepEqual([s.state, s.node, s.viewer], ['on', 'SR0AAA-2', 'SP0AAA-9']);
  assert.deepEqual(s.links.map((l) => l.call), ['SR0XXX-3', 'SR0YYY-2', 'SK0MMR-1']);
  assert.deepEqual([...s.partners].sort(), ['SK0MMR-1', 'SR0XXX-3', 'SR0YYY-2', 'SR0ZZZ-4']);
  w.rows = [ROWS[1]];
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(session.status().links.map((l) => l.call), ['SR0YYY-2']);
  assert.ok(session.status().partners.includes('SR0XXX-3'));
  assert.equal(w.scripts.length, 0);
  assert.deepEqual([...new Set(w.received.map((x) => x.split('|')[1]))].sort(), ['links', 'local width=132 page=0', 'set/page 0', 'who']);
  assert.ok(w.execs.every((c) => /^(ls -1|grep -hE) /.test(c)));
  w.dxSockets.forEach((x) => x.destroy());
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(session.status().state, 'off');
  assert.match(session.status().reason, /przerwane/);
  // remembered fingerprint: no question the second time; a wrong password gives a clear message
  await assert.rejects(session.connect({ ...w.input, password: 'zle' }), /login lub hasło/);
});

test('key login: plain, encrypted and clear refusals', async (t) => {
  const w = await world(t);
  const good = ssh2.utils.generateKeyPairSync('ed25519');
  const locked = ssh2.utils.generateKeyPairSync('ed25519', { passphrase: 'sezam12', cipher: 'aes256-cbc' }); // made-up password, shipshape:allow-secret
  const file = (name, text) => { writeFileSync(join(dir, name), text); return join(dir, name); };
  const input = { ...w.input, auth: 'key', password: '' };
  const tries = [[file('zly', 'nic'), /Nie rozpoznaję/], [file('k.pub', good.public), /publiczny/], [file('nowy.ppk', 'PuTTY-User-Key-File-3: x'), /PuTTYgen/], [join(dir, 'brak'), /odczytać/], ['id_rsa', /pełną ścieżkę/], ['\\\\obcy\\k', /pełną ścieżkę/], [file('szyfr', locked.private), /zaszyfrowany/]];
  for (const [keyPath, say] of tries) await assert.rejects(session.connect({ ...input, keyPath }), say, keyPath);
  await assert.rejects(session.connect({ ...input, keyPath: join(dir, 'szyfr'), password: 'zle' }), /Złe hasło klucza/);
  w.publicKey = locked.public;
  const { fingerprint } = await session.connect({ ...input, keyPath: join(dir, 'szyfr'), password: 'sezam12' }); // made-up password, shipshape:allow-secret
  await assert.rejects(session.connect({ ...input, keyPath: file('inny', good.private), trust: fingerprint }), /login lub klucz/);
  const s = await session.connect({ ...input, keyPath: join(dir, 'szyfr'), password: 'sezam12', trust: fingerprint }); // made-up password, shipshape:allow-secret
  assert.deepEqual([s.state, w.byKey, w.passwords.length], ['on', true, 0]);
});

test('a changed server key aborts before the password is sent', async (t) => {
  const w = await world(t);
  writeFileSync(process.env.KNOWN_HOSTS, JSON.stringify({ [`127.0.0.1:${w.input.port}`]: 'SHA256:inny' }));
  const now = await session.connect({ ...w.input, trust: 'SHA256:cokolwiek' }).catch((e) => e);
  assert.match(now.message, /inny klucz/);
  assert.equal(w.passwords.length, 0);
});

test('callsign in use: does not take over the session of someone else', async (t) => {
  const w = await world(t, { busy: 'SP0AAA-9' });
  const { fingerprint } = await session.connect(w.input);
  await assert.rejects(session.connect({ ...w.input, trust: fingerprint }), /już zalogowany/);
  assert.ok(!w.received.some((x) => /\|\s*y/i.test(x)));
  assert.equal(session.status().state, 'off');
});

test('bad input is rejected before connecting', async () => {
  const ok = { host: 'a.b', username: 'x', password: 'y' };
  for (const bad of [{ host: 'http://a' }, { port: 0.5 }, { password: '' }, { root: '/spider;id' }, { viewer: 'SP0ABC|x' }]) await assert.rejects(session.connect({ ...ok, ...bad }), session.UserError);
});

const mine = { myNode: 'SR0AAA-2', myHost: 'dx.example.org', myPort: '7300', root: '/spider' };
const user = { ...mine, call: 'SP0ABC', name: 'Jan', pwMode: 'set', password: 'abcd2345' }; // made-up password, shipshape:allow-secret
const node = { ...mine, call: 'SR0QQQ-1', host: 'node.example.net', port: '7300', type: 'spider', direction: 'outgoing', theirPassword: 'odnich99', pwMode: 'none' }; // made-up password, shipshape:allow-secret
async function connected(t, options) {
  const w = await world(t, options);
  const { fingerprint } = await session.connect(w.input);
  await session.connect({ ...w.input, trust: fingerprint });
  w.sent = () => w.received.filter((x) => x.startsWith('ISP0AAA|')).map((x) => x.split('|')[1]);
  return w;
}
const journal = () => { try { return readFileSync(process.env.ACTION_LOG, 'utf8'); } catch { return ''; } };

test('run: new user, order of commands and an action log without the password', async (t) => {
  const w = await connected(t);
  const r = await session.execute({ kind: 'user', input: user });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(w.sent(), ['set/page 0', 'create/user SP0ABC', 'spoof SP0ABC set/name Jan', 'set/password SP0ABC abcd2345', 'show/station SP0ABC']);
  assert.ok(!JSON.stringify(r).includes('abcd2345') && !journal().includes('abcd2345'));
  assert.match(journal(), /OK set\/password SP0ABC \*\*\*/);
});
test('run: an existing callsign needs confirmation', async (t) => {
  const w = await connected(t, { known: ['SP0ABC'] });
  const r = await session.execute({ kind: 'user', input: user });
  assert.match(r.confirm, /już jest w bazie.*nowe hasło/);
  assert.equal(w.sent().length, 0);
  assert.equal((await session.execute({ kind: 'user', input: user, confirmed: true })).ok, true);
});
test('run: new node with files and connection', async (t) => {
  const w = await connected(t);
  const r = await session.execute({ kind: 'node', input: node });
  assert.deepEqual([r.ok, r.linked, r.skipped], [true, true, []], JSON.stringify(r));
  assert.deepEqual(w.sent(), ['set/page 0', 'set/spider SR0QQQ-1', 'show/node SR0QQQ-1', 'connect SR0QQQ-1']);
  assert.equal(w.scripts.length, 2);
  assert.match(w.scripts[0], /^set -e\n[^]*'password:' 'odnich99'/);
  assert.ok(!w.execs.join().includes('odnich99') && !JSON.stringify(r).includes('odnich99'));
});
test('run: stops at the first error', async (t) => {
  const w = await connected(t, { refuse: 'create/user' });
  const r = await session.execute({ kind: 'user', input: user });
  assert.deepEqual([r.ok, r.results.length, r.results[0].answer, r.skipped.length], [false, 1, 'Not Allowed', 3]);
  assert.equal(w.sent().at(-1), 'create/user SP0ABC');
  assert.ok(!JSON.stringify(r).includes('abcd2345'));
});
test('run: a file write error stops it before connect', async (t) => {
  const w = await connected(t, { shellCode: 2 });
  const r = await session.execute({ kind: 'node', input: node });
  assert.equal(r.ok, false);
  assert.match(r.results.at(-1).answer, /Permission denied/);
  assert.ok(!w.sent().some((x) => x.startsWith('connect')));
});
test('run: an open sysop console stays open and nothing changes', async (t) => {
  const w = await connected(t, { busy: 'SP0AAA' });
  await assert.rejects(session.execute({ kind: 'user', input: user }), /Zamknij konsolę/);
  assert.equal(w.sent().length, 0);
});
const edit = (action, more = {}) => ({ kind: 'change', input: { ...mine, call: 'SP0ABC', action, ...more } });
test('run: a change always asks, then backup, then commands', async (t) => {
  const w = await connected(t, { known: ['SP0ABC'] });
  const job = edit('password', { password: 'nowe5678' }); // made-up password, shipshape:allow-secret
  assert.match((await session.execute(job)).confirm, /stare przestanie działać/);
  assert.deepEqual([w.backups, w.sent().length], [0, 0]);
  const r = await session.execute({ ...job, confirmed: true });
  assert.deepEqual([r.ok, w.backups, w.sent()], [true, 1, ['set/page 0', 'set/password SP0ABC nowe5678']], JSON.stringify(r));
  assert.match(r.backup, /k\.tar\.gz/);
  assert.ok(!JSON.stringify(r).includes('nowe5678') && !journal().includes('nowe5678'));
});
test('run: node removal starts with the crontab, then the database', async (t) => {
  const w = await connected(t, { known: ['SR0XXX-3'] });
  const r = await session.execute({ ...edit('removeNode', { call: 'SR0XXX-3' }), confirmed: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(w.sent(), ['set/page 0', 'disconnect SR0XXX-3', 'delete/user SR0XXX-3']);
  assert.match(w.scripts[0], /start_connect[^]*usuniety-/);
});
test('run: leftovers of a node no longer in the database can be cleaned up', async (t) => {
  const w = await connected(t);
  assert.ok(session.status().partners.includes('SR0ZZZ-4'));
  assert.match((await session.execute(edit('removeNode', { call: 'SR0ZZZ-4' }))).confirm, /zostały po nim pliki/);
  assert.equal(w.scripts.length, 0);
  const r = await session.execute({ ...edit('removeNode', { call: 'SR0ZZZ-4' }), confirmed: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([w.backups, w.scripts.length, w.sent().length], [1, 1, 0]);
  assert.ok(!session.status().partners.includes('SR0ZZZ-4'));
  await assert.rejects(session.execute({ ...edit('removeNode', { call: 'SR0ZZZ-4' }), confirmed: true }), /nie ma w bazie/);
});
test('run: a failed backup stops the change and needs separate consent', async (t) => {
  const w = await connected(t, { known: ['SP0ABC'], backupCode: 1 });
  const r = await session.execute({ ...edit('removeUser'), confirmed: true });
  assert.match(r.confirm, /Za mało miejsca.*Nic nie zostało zmienione/);
  assert.equal(w.sent().length, 0);
  assert.equal((await session.execute({ ...edit('removeUser'), confirmed: true, withoutBackup: true })).ok, true);
});
test('run: own callsigns, the partner and an unknown callsign are protected', async (t) => {
  const w = await connected(t, { known: ['SR0XXX-3', 'SR0AAA', 'SP0AAA'] });
  const no = (x, re) => assert.rejects(session.execute({ ...x, confirmed: true }), re);
  await no(edit('removeUser', { call: 'SP0AAA' }), /własny znak/);
  await no(edit('lock', { call: 'SR0AAA' }), /własne znaki/);
  await no(edit('removeUser', { call: 'SR0XXX-3' }), /to partner/);
  await no(edit('removeUser', { call: 'SP0NIC' }), /nie ma w bazie/);
  await no(edit('wszystko'), /Popraw/);
  assert.deepEqual([w.backups, w.sent().length, w.scripts.length], [0, 0, 0]);
});

test('run restart: asks, comes back, and records partners that did not reconnect separately', async (t) => {
  const w = await connected(t);
  assert.match((await session.restart({})).confirm, /rozłączy to wszystkich: nody \(3\)/);
  const going = session.restart({ confirmed: true });
  await new Promise((r) => setTimeout(r, 300));
  assert.throws(() => session.disconnect(), /Trwa restart/);
  assert.equal(session.isWorking(), true);
  assert.match((await going).text, /działa ponownie/);
  const s = session.status();
  assert.deepEqual([s.state, s.lost, s.returning.map((x) => x.call)], ['on', [], ['SR0XXX-3', 'SK0MMR-1']]);
  w.rows = ROWS;
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual(session.status().returning, []);
});
test('run custom command: read-only at once, changing after consent and with no password in the action log', async (t) => {
  const w = await connected(t);
  const read = await session.command({ command: 'show/dx 10' });
  assert.deepEqual([read.command, read.sysop, read.lines.length], ['show/dx 10', false, 1]);
  assert.equal(w.sent().length, 0);
  assert.match((await session.command({ command: 'set/password SP0ABC tajne123' })).confirm, /jako SP0AAA/); // made-up password, shipshape:allow-secret
  assert.equal(w.sent().length, 0);
  const done = await session.command({ command: 'set/password SP0ABC tajne123', confirmed: true }); // made-up password, shipshape:allow-secret
  assert.deepEqual(done.lines, ['Password set or changed for SP0ABC']);
  assert.ok(w.sent().includes('set/password SP0ABC tajne123')); // made-up password, shipshape:allow-secret
  assert.ok(!readFileSync(process.env.ACTION_LOG, 'utf8').includes('tajne123'));
});
test('run: the block on frequent logins gives a clear message and a pause', async (t) => {
  await connected(t, { throttled: 'SP0AAA' });
  await assert.rejects(session.execute({ kind: 'user', input: user }), /zbyt częstym logowaniu/);
  await assert.rejects(session.execute({ kind: 'user', input: user }), /Odczekaj 1[0-2]\d s/);
});
test('run: refusal for a wrong node, a connected partner, own callsign and planted commands', async (t) => {
  const w = await connected(t);
  const no = (kind, input, re) => assert.rejects(session.execute({ kind, input }), re);
  await no('user', { ...user, myNode: 'SR0BBB-2' }, /połączony z SR0AAA-2/);
  await no('node', { ...node, root: '/inny' }, /katalogu/);
  await no('node', { ...node, call: 'SR0XXX-3' }, /jest teraz połączony/);
  await no('user', { ...user, call: 'SP0AAA' }, /własny znak/);
  await no('user', { ...user, name: 'Jan\nshutdown' }, /Popraw/);
  await no('shell', user, /Nieprawidłowe/);
  assert.equal(w.sent().length, 0);
  session.disconnect();
  await no('user', user, /Najpierw połącz/);
});
test('command list: nothing from outside the forms', () => {
  for (const c of ['shutdown', 'set/privilege 9 SP0ABC', 'delete/user SP0ABC', 'spoof SP0ABC shutdown', 'create/user SP0ABC SP0XYZ', 'connect SR0XXX-3', 'links']) assert.equal(expected(c, 'SP0ABC'), undefined, c);
});

test('is it up: live, on the network and in the directory; sends nothing to the partner', async (t) => {
  const got = [];
  const greet = net.createServer((s) => { s.on('error', () => {}); s.on('data', (d) => got.push(d)); s.write('login: '); });
  const good = await listen(greet);
  const gone = net.createServer(); const dead = await listen(gone); gone.close(); await once(gone, 'close');
  const row = (state, call, port) => `<tr class="${state}"><td><a href="x">${call}</a></td><td><a>127.0.0.1:${port}</a></td><td>DX Spider</td><td>2026-12-24</td><td>&nbsp;</td></tr>`;
  const http = (await import('node:http')).createServer((q, r) => r.end(`<h1>DX Cluster Node Telnet Status - 24-Dec-2026 09:30 UTC</h1><table>${row('reachable', 'SR0NEW-1', good)}${row('unreachable', 'SR0OFF-1', dead)}</table>`));
  process.env.NODE_LIST_URL = `http://127.0.0.1:${await listen(http)}/`;
  t.after(() => { greet.close(); http.close(); });
  const w = await connected(t, { script: `connect telnet 127.0.0.1 ${dead}\n`, route: 'SR0FAR-1 on SR0FAR-1 via SR0XXX-3(5),SR0YYY-4(7)' });
  const far = await session.nodeOnline({ call: 'SR0FAR-1' });
  assert.equal(far.works, true);
  assert.match(far.findings.join(' '), /w sieci clustrów, przez: SR0XXX-3, SR0YYY-4\./);
  const moved = await session.nodeOnline({ call: 'SR0NEW-1' });
  assert.equal(moved.works, true);
  assert.match(moved.findings.join(' '), /ani z Twojego serwera, ani z tego komputera.*inny adres.*ten odpowiada.*zmienił adres/);
  const off = await session.nodeOnline({ call: 'SR0OFF-1' });
  assert.equal(off.works, false);
  assert.match(off.findings.join(' '), /najpewniej nie działa.*24-Dec-2026 09:30 UTC.*nie odpowiada, ostatnio widziany 2026-12-24/);
  assert.match((await session.nodeOnline({ call: 'SR0XXX-3' })).findings.join(' '), /jest teraz połączony.*Nie ma go w katalogu/);
  await assert.rejects(session.nodeOnline({ call: 'SR0;id' }), /Podaj znak/);
  assert.equal(got.length, 0);
  assert.ok(w.execs.some((c) => c.startsWith('grep -hiE') && c.endsWith('/spider/connect/sr0new-1')));
});
test('changing only a file does not log in to DXSpider', async (t) => {
  const w = await connected(t, { known: ['SR0XXX-3'] });
  const r = await session.execute({ kind: 'change', confirmed: true, input: { ...mine, call: 'SR0XXX-3', action: 'address', host: 'nowy.example.org', port: '8000' } });
  assert.deepEqual([r.ok, w.sent().length, w.scripts.length, w.backups], [true, 0, 1, 1], JSON.stringify(r));
});
test('a dropped link is remembered with its time and disappears on return', async (t) => {
  const w = await connected(t);
  assert.deepEqual(session.status().lost, []);
  w.rows = ROWS.slice(1);
  await new Promise((r) => setTimeout(r, 1500));
  const [gone] = session.status().lost;
  assert.equal(gone.call, 'SR0XXX-3');
  assert.ok(Date.now() - gone.since < 2500);
  w.rows = ROWS;
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual(session.status().lost, []);
});
test('newly added callsign: asks the node directly', async (t) => {
  await connected(t, { known: ['SP0ABC'] });
  assert.equal((await session.lookup({ call: 'sp0abc' })).user.call, 'SP0ABC');
  assert.equal((await session.lookup({ call: 'SP0NIC' })).user, null);
});
test('backup download: a matching checksum saves the file, a mismatch leaves nothing', async (t) => {
  const w = await connected(t);
  const name = '20260101-120000-1.tar.gz';
  w.copies = [name];
  w.file = randomBytes(300000);
  w.sum = '0'.repeat(64);
  await assert.rejects(session.fetchBackup({ name }), /różni się/);
  const folder = join(process.env.BACKUP_DIR, 'SR0AAA-2');
  assert.deepEqual(readdirSync(folder), []);
  w.sum = createHash('sha256').update(w.file).digest('hex');
  assert.match((await session.fetchBackup({ name })).text, /Pobrana/);
  assert.ok(readFileSync(join(folder, name)).equals(w.file));
  assert.equal((await session.backups()).items[0].here, true);
  await assert.rejects(session.fetchBackup({ name: '../x' }), /nazwa/);
});
test('automatic backup: only when switched on and at most every 7 days', async (t) => {
  const w = await connected(t);
  const folder = join(process.env.BACKUP_DIR, 'SR0AAA-2');
  rmSync(folder, { recursive: true, force: true });
  w.file = randomBytes(1000);
  w.sum = createHash('sha256').update(w.file).digest('hex');
  w.backupName = '20260201-120000-1.tar.gz';
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(w.backups, 0);
  await session.autoBackup({ on: true });
  for (let i = 0; i < 40 && !existsSync(join(folder, w.backupName)); i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(readdirSync(folder), [w.backupName]);
  await session.autoBackup({ on: true });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(w.backups, 1);
  await session.autoBackup({ on: false });
});
test('deleting backups during the automatic one: waits its turn instead of being lost', async (t) => {
  const w = await connected(t);
  const old = '20260101-120000-7.tar.gz';
  Object.assign(w, { copies: [old], slow: 700, file: randomBytes(1000), backupName: '20260202-120000-1.tar.gz' });
  w.sum = createHash('sha256').update(w.file).digest('hex');
  rmSync(join(process.env.BACKUP_DIR, 'SR0AAA-2'), { recursive: true, force: true });
  await session.autoBackup({ on: true });
  for (let i = 0; i < 60 && !session.isWorking(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(session.isWorking(), true);
  assert.match((await session.cleanBackups({ names: [old], confirmed: true, chosen: true })).text, /1/);
  assert.match(w.removed, new RegExp(`rm -- ${old}\\n`));
  assert.equal(w.backups, 1);
  await session.autoBackup({ on: false });
});
test('files set aside: bulk deletion, after consent and only files set aside', async (t) => {
  const w = await connected(t);
  const files = ['connect/sr0aaa-1.usuniety-20260101120000', 'local_cmd/crontab.bak'];
  await assert.rejects(session.dropParked({ files: [...files, 'local/DXVars.pm'], confirmed: true }), /Nieprawidłowy/);
  await assert.rejects(session.dropParked({ files: [], confirmed: true }), /Nieprawidłowy/);
  assert.match((await session.dropParked({ files })).confirm, /Liczba: 2: connect.*cofnąć/);
  assert.equal(w.removed, undefined);
  assert.match((await session.dropParked({ files, confirmed: true })).text, /2/);
  assert.ok(w.removed.includes(`rm -f -- '${files[0]}' '${files[1]}'`));
});
test('backup clean-up: the 10 newest are untouchable, consent is required', async (t) => {
  const w = await connected(t);
  w.copies = Array.from({ length: 12 }, (_, i) => `202601${String(28 - i).padStart(2, '0')}-120000-7.tar.gz`);
  const { items, keep } = await session.backups();
  assert.deepEqual([items.length, keep], [12, 10]);
  const old = items.slice(keep).map((x) => x.name);
  await assert.rejects(session.cleanBackups({ names: old }), /Nieprawidłowe/);
  await assert.rejects(session.cleanBackups({ names: [items[9].name], confirmed: true }), /Nic nie zostało usunięte/);
  await assert.rejects(session.cleanBackups({ names: ['x; id'], confirmed: true }), /Nieprawidłowe/);
  assert.equal(w.removed, undefined);
  assert.match((await session.cleanBackups({ names: old, confirmed: true })).text, /2/);
  assert.match(w.removed, new RegExp(`rm -- ${old.join(' ')}\\n`));
  await assert.rejects(session.cleanBackups({ names: ['20200101-120000-7.tar.gz'], confirmed: true, chosen: true }), /Nic nie zostało usunięte/);
  await assert.rejects(session.cleanBackups({ names: [items[0].name], chosen: true }), /Nieprawidłowe/);
  await session.cleanBackups({ names: [items[0].name], confirmed: true, chosen: true });
  assert.match(w.removed, new RegExp(`rm -- ${items[0].name}\\n`));
  await assert.rejects(session.restore({ name: old[0], file: '../x', confirmed: true }), /Nieprawidłowe/);
});
test('map: the sample GB7TLH shipped with DXSpider is hidden, a real one is shown', async (t) => {
  const w = await world(t);
  const { fingerprint } = await session.connect(w.input);
  for (const [connect, shown] of [['gb7tlh\n/spider/connect/gb7tlh\n', false], ['gb7tlh\n', true]]) {
    w.connect = connect;
    const s = await session.connect({ ...w.input, trust: fingerprint });
    assert.equal(s.partners.includes('GB7TLH'), shown);
    session.disconnect();
    await new Promise((r) => setTimeout(r, 100));
  }
});
test('map: connected users without nodes and without the viewer', async (t) => {
  await connected(t);
  assert.deepEqual(session.status().users, [{ call: 'SP0GST', since: '24-Dec-2026 2100Z' }]);
});
