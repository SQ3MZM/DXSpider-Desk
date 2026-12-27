// Local page server. Listens only on this computer and serves only the files on the list.
import { setLanguage, t } from './public/i18n.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PORT) || 8123;
const ADDRESS = `http://127.0.0.1:${PORT}`;
const HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/alerts.js': ['alerts.js', 'text/javascript'],
  '/pomoc.html': ['pomoc.html', 'text/html'],
  '/help.html': ['help.html', 'text/html'],
  '/version.js': ['version.js', 'text/javascript'],
  '/icon.png': ['icon.png', 'image/png'],
  '/en.js': ['en.js', 'text/javascript'],
  '/i18n.js': ['i18n.js', 'text/javascript'],
  '/api.js': ['api.js', 'text/javascript'],
  '/backups.js': ['backups.js', 'text/javascript'],
  '/spots.js': ['spots.js', 'text/javascript'],
  '/filters.js': ['filters.js', 'text/javascript'],
  '/filters-rules.js': ['filters-rules.js', 'text/javascript'],
  '/health.js': ['health.js', 'text/javascript'],
  '/mail.js': ['mail.js', 'text/javascript'],
  '/card.js': ['card.js', 'text/javascript'],
  '/crontab.js': ['crontab.js', 'text/javascript'],
  '/files.js': ['files.js', 'text/javascript'],
  '/stats.js': ['stats.js', 'text/javascript'],
  '/command.js': ['command.js', 'text/javascript'],
  '/check.js': ['check.js', 'text/javascript'],
  '/profiles.js': ['profiles.js', 'text/javascript'],
  '/overview.js': ['overview.js', 'text/javascript'],
  '/users.js': ['users.js', 'text/javascript'],
  '/search.js': ['search.js', 'text/javascript'],
  '/exec.js': ['exec.js', 'text/javascript'],
  '/map.js': ['map.js', 'text/javascript'],
  '/generate.js': ['generate.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

const json = (res, status, data) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));

// Returns the request body, or null when a response has already been sent. A foreign page in the browser is refused.
async function readBody(req, res) {
  const origin = req.headers.origin;
  if ((origin && !HOSTS.some((h) => origin === `http://${h}`)) || req.headers['content-type'] !== 'application/json') return json(res, 403, { error: 'Odmowa' }), null;
  try {
    const parts = [];
    let size = 0;
    for await (const part of req) {
      // The excess is read without being kept: stopping halfway would drop the connection instead of sending a response.
      if ((size += part.length) > 10000000) break;
      if (size <= 100000) parts.push(part);
    }
    if (size > 100000) return json(res, 413, { error: t('Za dużo tekstu naraz.') }), null;
    const body = JSON.parse(Buffer.concat(parts));
    if (!body || typeof body !== 'object') throw new Error();
    return body;
  } catch {
    return json(res, 400, { error: t('Nieprawidłowe zapytanie') }), null;
  }
}

const ACTIONS = { '/api/connect': 'connect', '/api/execute': 'execute', '/api/logs': 'logs', '/api/online': 'nodeOnline', '/api/history': 'connections', '/api/overview': 'partners', '/api/partner': 'partner', '/api/users': 'users', '/api/user': 'lookup', '/api/backup': 'backup', '/api/backups': 'backups', '/api/backup-files': 'backupFiles', '/api/backup-clean': 'cleanBackups', '/api/restore': 'restore', '/api/spots': 'spots', '/api/blocks': 'blocks', '/api/block': 'block', '/api/filters': 'filters', '/api/filter': 'filter', '/api/health': 'health', '/api/mail': 'mail', '/api/motd': 'motd', '/api/announce': 'announce', '/api/letter': 'letter', '/api/letter-send': 'sendLetter', '/api/letter-delete': 'deleteLetter', '/api/card': 'card', '/api/file': 'file', '/api/file-save': 'saveFile', '/api/parked': 'parked', '/api/unpark': 'unpark', '/api/park-drop': 'dropParked', '/api/restart': 'restart', '/api/update': 'update', '/api/stats': 'stats', '/api/command': 'command', '/api/backup-get': 'fetchBackup', '/api/keys': 'keys', '/api/check': 'check', '/api/node-keys': 'nodeKeys', '/api/node-prompt': 'nodePrompt', '/api/auto-backup': 'autoBackup' };

// The SSH module loads only on the first connection attempt.
let session;
async function node(req, res) {
  if (req.url === '/api/status' && req.method === 'GET') return json(res, 200, session ? session.status() : { state: 'off' });
  if (req.method !== 'POST') return json(res, 404, { error: t('Nie znaleziono') });
  const body = await readBody(req, res);
  if (!body) return;
  if (req.url === '/api/version') return json(res, 200, { version: (await import('./lib/version.js')).version });
  if (req.url === '/api/quit') { quit(); return json(res, 200, {}); }
  try {
    if (req.url === '/api/disconnect') { session?.disconnect(); return json(res, 200, { state: 'off' }); }
    session ??= await import('./lib/session.js');
    json(res, 200, await session[ACTIONS[req.url]](body));
  } catch (e) {
    if (!session || !(e instanceof session.UserError)) console.error(e.message);
    json(res, 502, { error: session && e instanceof session.UserError ? e.message : session ? t('Błąd w programie. Szczegóły są w pliku program.log albo w czarnym oknie programu.') : t('Nie udało się uruchomić modułu SSH. Czy biblioteki są zainstalowane (npm install)?') });
  }
}

// Window closed: we quit, but not in the middle of a change on the server. Opening the page again cancels this.
let quitting;
function quit() {
  if (!process.env.WINDOW || quitting) return;
  quitting = setInterval(() => { if (!session?.isWorking()) process.exit(); }, 300);
}

const server = createServer(async (req, res) => {
  if (!HOSTS.includes(req.headers.host)) return res.writeHead(403).end('Odmowa');
  if (req.headers['x-language']) setLanguage(req.headers['x-language']);
  if (['/api/status', '/api/disconnect', '/api/version', '/api/quit'].includes(req.url) || Object.hasOwn(ACTIONS, req.url)) return node(req, res);
  if (req.url === '/') { clearInterval(quitting); quitting = undefined; }
  const hit = Object.hasOwn(FILES, req.url) && FILES[req.url];
  if (!hit || req.method !== 'GET') return res.writeHead(404).end(t('Nie znaleziono'));
  try {
    const body = await readFile(new URL(`./public/${hit[0]}`, import.meta.url));
    res.writeHead(200, {
      'Content-Type': hit[1].startsWith('image') ? hit[1] : `${hit[1]}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    }).end(body);
  } catch {
    res.writeHead(500).end(t('Błąd odczytu pliku'));
  }
});

const open = () => {
  if (process.argv.includes('--open') && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', ADDRESS], { stdio: 'ignore' });
};
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Port ${PORT} jest zajęty. Program pewnie już działa: ${ADDRESS}\nThe port is taken. The program is probably already running.`);
  open();
  process.exitCode = 1;
});
server.listen(PORT, '127.0.0.1', () => { console.log(`DXSpider Desk: ${ADDRESS}`); open(); });
