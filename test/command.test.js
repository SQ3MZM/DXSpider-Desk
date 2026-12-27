import test from 'node:test';
import assert from 'node:assert/strict';
import { hideAnswer, notAllowed, readCommand } from '../lib/command.js';

test('read-only without asking, the rest with consent', () => {
  for (const c of ['show/node', 'sh/dx 20', 'SHOW/DX/20', 'links', 'who', 'help set/lockout', 'show/station SP0ABC']) assert.equal(readCommand(c).reading, true, c);
  for (const c of ['set/lockout SP0ABC', 'show', 'shu', 'sh/dx;x/y', 'links/x', 'disconnect SR0AAA-1', 'load/prefix', 'whoami']) assert.equal(readCommand(c).reading, false, c);
});
test('refusals: shutdown, lists, several lines', () => {
  for (const c of ['shutdown', 'SHUT', '', 'send SP0ABC', 'sp SP0ABC', 'reply', 'bye', 'show/node\nshutdown', 'x'.repeat(241)]) assert.ok(readCommand(c).error, c);
  for (const c of ['set/page 0', 'show/startup', 'spoof SP0ABC set/name Jan', 'sysop']) assert.ok(!readCommand(c).error, c);
});
test('warnings and passwords', () => {
  assert.match(readCommand('export_users').warning, /kasuje/);
  assert.match(readCommand('delete/user SP0ABC').warning, /usunąć/);
  assert.equal(readCommand('set/password SP0ABC tajne1').safe, 'set/password SP0ABC …'); // made-up password, shipshape:allow-secret
  assert.equal(hideAnswer('passwd => tajne1'), 'passwd => ***'); // made-up password, shipshape:allow-secret
  assert.equal(hideAnswer('Password set or changed for SP0ABC'), 'Password set or changed for SP0ABC');
  assert.ok(notAllowed(['Not Allowed']) && !notAllowed(['SP0ABC: Not Allowed here']));
});
