import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';

const listen = async (handler) => { const s = createServer(handler).listen(0, '127.0.0.1'); await once(s, 'listening'); return s; };
async function freePort() { const s = await listen(); const { port } = s.address(); s.close(); await once(s, 'close'); return port; }

test('the page works, while bad and foreign requests are refused', async (t) => {
  const port = await freePort();
  const p = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: port } });
  t.after(() => p.kill());
  await once(p.stdout, 'data');
  const url = `http://127.0.0.1:${port}`;
  for (const f of ['/', '/app.js', '/search.js', '/generate.js', '/style.css']) assert.equal((await fetch(url + f)).status, 200);
  const post = async (body, headers = {}) => (await fetch(`${url}/api/version`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body })).status;
  assert.equal(await post('{}'), 200);
  assert.equal(await post('śmieci'), 400);
  assert.equal(await post(JSON.stringify({ x: 'x'.repeat(200000) })), 413);
  assert.equal(await post('{}', { Origin: 'http://example.org' }), 403);
  assert.equal(await post('{}', { 'Content-Type': 'text/plain' }), 403);
  assert.equal((await fetch(url)).status, 200);
});

test('closing the window ends the program, but only the windowed one and not after the page is opened again', async (t) => {
  const start = async (WINDOW) => {
    const port = await freePort();
    const p = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: port, WINDOW } });
    t.after(() => p.kill());
    await once(p.stdout, 'data');
    const url = `http://127.0.0.1:${port}`;
    return { p, page: () => fetch(url), quit: () => fetch(`${url}/api/quit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }) };
  };
  const [plain, window] = await Promise.all([start(''), start('1')]);
  await plain.quit();
  await window.quit();
  await window.page();
  await new Promise((r) => setTimeout(r, 700));
  assert.deepEqual([plain.p.exitCode, window.p.exitCode], [null, null]);
  await window.quit();
  await once(window.p, 'exit');
  assert.equal(window.p.exitCode, 0);
});
