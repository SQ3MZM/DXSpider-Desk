import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cardCommand } from '../lib/card.js';
import { advise, overview, overviewCommand } from '../lib/overview.js';
import { parseStation, parseUsers, parseWho, usersCommand } from '../lib/users.js';

const RAW = `connect/sr0aaa-1:connect telnet dx.example.org 7300
connect/sr0bbb-2:CONNECT telnet b.example.org 8000
connect/sr0ddd-4:connect ssh d.example.org 7322
=====CRON
0,10 * * * * start_connect('SR0AAA-1') unless connected('SR0AAA-1')
=====HISTORIA
1700000000^DXProt^SR0AAA-1 connected from 192.0.2.1
1700000900^DXProt^SR0AAA-1 Disconnected
=====KONIEC
`;
test('overview: disconnected first, address, crontab and last connection', () => {
  const rows = overview(RAW, { partners: new Set(['SR0BBB-2', 'SR0AAA-1', 'SR0CCC-3', 'SR0DDD-4']), links: [{ call: 'SR0BBB-2' }] });
  assert.deepEqual(rows, [
    { call: 'SR0AAA-1', linked: false, target: 'dx.example.org:7300', auto: true, last: 1700000900 },
    { call: 'SR0CCC-3', linked: false, target: '', auto: false, last: null },
    { call: 'SR0DDD-4', linked: false, target: 'ssh d.example.org:7322', auto: false, last: null },
    { call: 'SR0BBB-2', linked: true, target: 'b.example.org:8000', auto: false, last: null }]);
  assert.equal(overview('urwane', { partners: new Set(), links: [] }), null);
});
test('advice depends on the state', () => {
  const now = 1800000000;
  const say = (x) => advise({ script: true, auto: true, last: now - 100, ...x }, now);
  assert.match(say({ state: 'up', cause: 'rejected' }), /hasło/);
  assert.match(say({ state: 'up', auto: false }), /wyłączone/);
  assert.match(say({ state: 'up', script: false }), /on łączy się do Ciebie/);
  assert.match(say({ state: 'moved' }), /innym adresem/);
  assert.match(say({ state: 'down' }), /Poczekaj/);
  assert.match(say({ state: 'down', last: 1 }), /usuń/);
  assert.match(say({ state: 'unknown', last: null }), /Nie znam/);
});
test('user list: no passwords, with markings', () => {
  const r = parseUsers(`1800000000
SP0ABC\t{"call":"SP0ABC","name":"Jan","qth":"Kraków","lastin":1700000000,"passwd":"x","registered":1,"sort":"U"}
SR0AAA-1\t{"call":"SR0AAA-1","lastin":1700000500,"lockout":1,"sort":"S"}
zepsuty\t{"call"
=====KONIEC
`);
  assert.deepEqual(r.users.map((u) => [u.call, u.node, u.locked, u.password, u.registered]), [['SR0AAA-1', true, true, false, false], ['SP0ABC', false, false, true, true]]);
  assert.equal(parseUsers('live\n=====KONIEC\n').live, true);
  assert.equal(parseUsers('live\n=====BLAD\n=====KONIEC\n'), null);
  assert.equal(parseUsers('=====KONIEC'), null);
  assert.equal(parseUsers(''), null);
});
test('who: format from a real node', () => {
  assert.deepEqual(parseWho(['  Callsign Type      State    Started           Name     Ave RTT Link', '    SP0AAA USER LOCL prompt   24-Dec-2026 2313Z Fred             127.0.0.1', '  SR0AAA-2 NODE DXSP indiffer 24-Dec-2026 2313Z Fred']), [
    { call: 'SP0AAA', node: false, since: '24-Dec-2026 2313Z', address: '127.0.0.1' }, { call: 'SR0AAA-2', node: true, since: '24-Dec-2026 2313Z', address: '' }]);
});
test('who: days 1-9 of the month have an extra space before the date', () => {
  const [u] = parseWho(['    SP0AAA USER EXT  prompt    1-Jan-2027 0813Z Fred             192.0.2.1']);
  assert.deepEqual(u, { call: 'SP0AAA', node: false, since: '1-Jan-2027 0813Z', address: '192.0.2.1' });
});
test('the commands only read', () => {
  for (const c of [overviewCommand('/spider'), usersCommand('/spider')]) assert.doesNotMatch(c.replaceAll('2>/dev/null', '').replace(/[-=]>/g, ''), />|\brm\b|\bmv\b|sudo|export_users/);
});
test('one callsign straight from the node', () => {
  const lines = ['User         : SP0ABC-15', 'Name         : tom', 'Last Connect : 25-Dec-2026 1804Z', 'Location     : 52 30 N 15 0 E (JO72PS)'];
  assert.deepEqual(parseStation(lines, 'SP0ABC-15'), { call: 'SP0ABC-15', name: 'tom', qth: '' });
  assert.equal(parseStation(lines, 'SP0ABC-1'), null);
  assert.equal(parseStation(['*** User record for SP0NIC not found ***'], 'SP0NIC'), null);
});
test('passwords and private SSH keys are masked while still on the server', { skip: spawnSync('sh', ['-c', 'true']).status !== 0 }, () => {
  const row = 'SR0AAA-2\t{"call":"SR0AAA-2","passwd":"taj\\"ne1","ssh_host_privkey":"-----BEGIN\\nTAJNE2","ssh_node_privkey":"TAJNE3","ssh_pubkey":"ssh-ed25519 AAAA"}';
  for (const text of [usersCommand('/spider'), cardCommand('/spider', 'SR0AAA-2')]) {
    const mask = /sed -E '(s\/"\(pass[^']*)'/.exec(text)[1];
    const { stdout } = spawnSync('sh', ['-s'], { input: `sed -E '${mask}' <<'KON'\n${row}\nKON\n`, encoding: 'utf8' });
    assert.doesNotMatch(stdout, /taj|ne1|TAJNE/);
    assert.match(stdout, /"passwd":"x","ssh_host_privkey":"x","ssh_node_privkey":"x","ssh_pubkey":"ssh-ed25519 AAAA"/);
  }
});
