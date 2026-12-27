// Entries copied from a real DXSpider 1.57; the passwords are made up. shipshape:allow-secret
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, logCommand } from '../lib/logs.js';

const DEBUG = `1798150983^(connect) connect 4: timeout set to 6
1798150983^(connect) CONNECT 4 sort: telnet command: 127.0.0.1 49999
1798150983^(connect) Connected 4 to 127.0.0.1 49999
1798150983^(progress) CMD: 'connect SR0BAD-1' by SP0AAA ip: 127.0.0.1 0mS
1798150985^(connect) CONNECT 6 sort: telnet command: 127.0.0.1 47300
1798150985^(connect) Connected 6 to 127.0.0.1 47300
1798150985^(progress) CMD: 'connect SR0PWD-1' by SP0AAA ip: 127.0.0.1 0mS
1798150985^(connect) ExtMsg connected 6:127.0.0.1 to 127.0.0.1:47300
1798150985^(connect) connect 6: login: 
1798150985^(connect) connect 6: expecting: "login:" received: "login: "
1798150985^(connect) connect 6: got: "login:" sending: "SR0AAA-2"
1798150985^(connect) connect 6: password: 
1798150985^(connect) connect 6: expecting: "password:" received: "password: "
1798150985^(connect) connect 6: got: "password:" sending: "zlehaslo9"
1798150985^(state) SR0PWD-1 channel func  state 0 -> init
1798150986^(connect) CONNECT 7 sort: telnet command: 127.0.0.1 47300
1798150986^(progress) CMD: 'connect SR0NOP-1' by SP0AAA ip: 127.0.0.1 1mS
1798150986^(connect) ExtMsg connected 7:127.0.0.1 to 127.0.0.1:47300
1798150986^(connect) connect 7: expecting: "login:" received: "login: "
1798150986^(connect) connect 7: got: "login:" sending: "SR0AAA-2"
1798150987^(progress) CMD: 'set/password SR0PWD-1 tajne haslo8' by SP0AAA ip: 127.0.0.1 1mS
1798150990^(connect) CONNECT 8 sort: telnet command: 127.0.0.1 47300
1798150990^(progress) CMD: 'connect SR0TXT-1' by SR0AAA-2 ip: 127.0.0.1 1mS
1798150990^(connect) ExtMsg connected 8:127.0.0.1 to 127.0.0.1:47300
1798150990^(connect) connect 8: expecting: "ogin>" received: "Podaj znak: "
1798150995^(connect) ExtMsg accept 9:127.0.0.1 from 127.0.0.1:53302
1798150995^(connect) ExtMsg connect 9: login: 
1798150995^(connect) connect 9: SR0INN-1
1798150995^(connect) ExtMsg connect 9: password: 
1798150995^(connect) connect 9: podanehaslo5
1798150996^(connect) ExtMsg accept 10:127.0.0.1 from 127.0.0.1:53303
1798150996^(connect) connect 10: SP0INNY
1798150996^(connect) ExtMsg connect 10: password: 
1798150996^(connect) connect 10: cudzehaslo6
1798151010^RING: 22:23:03^(connect) CONNECT 4 sort: telnet command: 127.0.0.1 49999
1798151010^RING: 22:23:03^(progress) CMD: 'connect SR0BAD-1' by SP0AAA ip: 127.0.0.1 0mS
1798150997^(*) SR0LCK-1 on 10.0.0.9 is locked out, disconnected
`;
const LOG = `1798150985^DXProt^SR0PWD-1 connected from 127.0.0.1
1798150986^DXProt^SR0NOP-1 connected from 127.0.0.1
1798150987^DXProt^SR0PWD-1 Disconnected
1798150988^DXProt^SR0NOP-1 Disconnected
`;
// the server filters the event log by callsign, so we do the same
const check = (call, link) => analyse(`${DEBUG}=====LOG\n${LOG.split('\n').filter((l) => l.includes(call)).join('\n')}\n=====FILES\n1\n`, call, link);

test('recognises typical causes', () => {
  const cases = { 'SR0BAD-1': /brak połączenia z 127\.0\.0\.1 49999/, 'SR0PWD-1': /nie zgadza się hasło/, 'SR0NOP-1': /nie wysłał hasła/, 'SR0TXT-1': /„ogin>”.*Podaj znak/, 'SR0INN-1': /nie został wpuszczony.*złe hasło/, 'SR0LCK-1': /lockout/, 'SR0NIC-1': /nie ma nic o SR0NIC-1/ };
  for (const [call, re] of Object.entries(cases)) assert.match(check(call).findings.join(' '), re, call);
});
test('repeated RING entries are not a new attempt', () => {
  const r = check('SR0BAD-1');
  assert.doesNotMatch(JSON.stringify(r), /RING|Prób połączenia/);
});
test('shows no password and no entries of others', () => {
  for (const call of ['SR0BAD-1', 'SR0PWD-1', 'SR0NOP-1', 'SR0TXT-1', 'SR0INN-1', 'SR0LCK-1']) {
    const all = JSON.stringify(check(call));
    assert.doesNotMatch(all, /zlehaslo9|haslo8|podanehaslo5|cudzehaslo6|SP0INNY/, call);
  }
  assert.match(check('SR0PWD-1').entries.join('\n'), /sending: "\*\*\*"/);
  assert.match(check('SR0INN-1').entries.join('\n'), /connect 9: \*\*\*/);
});
test('a connected partner gets no failure diagnosis', () => {
  assert.deepEqual(check('SR0PWD-1', { since: '24-Dec-2026 2144Z' }).findings, ['SR0PWD-1 jest teraz połączony (od 24-Dec-2026 2144Z).']);
});
test('no access to the files is not the same as "no entries"', () => {
  assert.equal(analyse('=====LOG\n=====FILES\n0\n', 'SR0BAD-1'), null);
  assert.equal(analyse('', 'SR0BAD-1'), null);
});
test('the command only reads', () => {
  assert.doesNotMatch(logCommand('/spider', 'SR0BAD-1').replaceAll('2>/dev/null', ''), />|\brm\b|\bmv\b|sudo/);
});
test('link over SSH: cause from the log, the latest attempt counts', () => {
  const at = 1800000000;
  const say = (...rows) => analyse(`${rows.map((x, i) => `${at + i * 60}^${x}`).join('\n')}\n=====LOG\n=====FILES\n1\n`, 'SR0XXX-3');
  const go = '(*) DXSSH outgoing SR0XXX-3 to [dx.example.org]:7322';
  const fail = (x) => `(*) DXSSH outgoing SR0XXX-3 failed: ${x}`;
  for (const [reason, cause, text] of [['key_denied', 'rejected', /odrzucił klucz/], ['password_denied', 'rejected', /odrzucił hasło/], ['tcp_failed', 'address', /brak połączenia/], ['host_key_changed', 'hostkey', /inny odcisk/], ['ipc_closed', 'local', /ipc_closed/]]) {
    const r = say(go, fail(reason));
    assert.equal(r.cause, cause, reason);
    assert.match(r.findings.join(' '), text);
  }
  assert.equal(say('(*) DXSSH outgoing SR0XXX-3 setup rejected: transport disabled').cause, 'local');
  assert.equal(say('(*) DXSSH outgoing SR0XXX-3 setup rejected: password instruction required').cause, 'script');
  assert.equal(say(go, fail('key_denied'), go, '(*) DXSSH outgoing SR0XXX-3 connected [192.0.2.1]:7322').cause, '');
  assert.equal(say(go.replace('XXX-3', 'XXX-33'), fail('key_denied').replace('XXX-3', 'XXX-33')).cause, '');
});
