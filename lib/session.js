// One connection to the server: SSH -> DXSpider's local port. The password lives only in this function and in the SSH library's memory.
import { said, t } from '../public/i18n.js';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import ssh2 from 'ssh2';
import { DxConsole } from './dxspider.js';
import { analyse, logCommand, maskCommand } from './logs.js';
import { history, historyCommand } from './history.js';
import { askPrompt, online, parseTarget } from './online.js';
import { advise, overview, overviewCommand } from './overview.js';
import { parseStation, parseUsers, parseWho, usersCommand } from './users.js';
import { KEEP, NAME, backupScript, compareScript, folderOf, listCommand, parseBackup, parseCompare, parseList, removeScript, restorable, restoreScript } from './backup.js';
import { LISTS, base, blockCommand, listsCommand, parseLists, parseSpots, spotsCommand, hasWord } from './spots.js';
import { countryName, filterCommands, filtersCommand, parseFilters } from './filters.js';
import { filterTarget, rules } from '../public/filters-rules.js';
import { healthCommand, parseHealth } from './health.js';
import { bodyLines, letterCommand, mailCommand, motdCommand, motdScript, parseMail, parseMotd, plain } from './mail.js';
import { cardCommand, parseCard } from './card.js';
import { EDITABLE, checkCrontab, dropScript, isParked, parkedCommand, parkedTarget, parseFile, parseParked, readFileCommand, saveScript, unparkScript } from './files.js';
import { checkScript, guardScript, parseCheck, parseSupervise, revertScript, superviseCommand, updateScript } from './restart.js';
import { changeSettings, readSettings } from './settings.js';
import { lastDownload, localBackups, place, save, sendCommand, sumCommand } from './download.js';
import { checkCommand, parseCheck as parseServer } from './check.js';
import { dataFile, makeData } from './data.js';
import { knownKeys, readKey } from './key.js';
import { hideAnswer, notAllowed, readCommand } from './command.js';
import { firstDay, parseStats, statsCommand } from './stats.js';
import { suspects } from './suspects.js';
import { hostKey, parseKey } from './nodekeys.js';
import { consequence, hider, log, plan, readReasons } from './execute.js';

const KNOWN = process.env.KNOWN_HOSTS || dataFile('known-hosts.json');
const REFRESH = Number(process.env.REFRESH_MS) || 20000;
const CALL = /^\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-[1-9]\d?)?$/;

let current = null;
let last = { state: 'off' };

export class UserError extends Error {}

async function knownHosts() {
  try { return JSON.parse(await readFile(KNOWN, 'utf8')); }
  catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new UserError(t('Nie mogę odczytać zapisanych odcisków serwerów (known-hosts.json).'));
  }
}

function openSsh({ host, port, username, password, privateKey, passphrase }, expected) {
  return new Promise((resolve, reject) => {
    const ssh = new ssh2.Client();
    let seen = '';
    ssh.on('ready', () => resolve({ ssh }));
    ssh.on('error', (e) => {
      if (seen && seen !== expected) resolve({ fingerprint: seen });
      else if (e.level === 'client-authentication') reject(new UserError(privateKey ? t('Serwer odrzucił login lub klucz. Klucz publiczny musi być na serwerze w pliku ~/.ssh/authorized_keys.') : t('Serwer odrzucił login lub hasło.')));
      else if (e.level === 'client-timeout' || e.code === 'ETIMEDOUT') reject(new UserError(t('Serwer SSH nie odpowiada.')));
      else if (e.code === 'ENOTFOUND') reject(new UserError(t('Nie znam takiego adresu serwera.')));
      else if (e.code === 'ECONNREFUSED') reject(new UserError(t('Serwer odrzucił połączenie. Sprawdź adres i port SSH.')));
      else reject(new UserError(t`Błąd SSH: ${e.message}`));
    });
    ssh.on('close', () => reject(new UserError(t('Serwer zamknął połączenie SSH.'))));
    // We give the password only when asked plainly for a password, not for a one-time code, for example.
    ssh.on('keyboard-interactive', (_n, _i, _l, prompts, answer) => answer(prompts.map((p) => (!p.echo && /password|has[łl]o/i.test(p.prompt) ? password : ''))));
    ssh.connect({ host, port, username, ...(privateKey ? { privateKey, passphrase } : { password, tryKeyboard: true }), readyTimeout: 12000, keepaliveInterval: 15000,
      // The server is verified before the password is sent.
      hostVerifier: (key) => {
        seen = `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
        return seen === expected;
      } });
  });
}

// After a dropped connection ssh2 throws at once, in English.
const guard = (job) => { try { return job(); } catch { throw new UserError(t('Połączenie z serwerem zostało przerwane. Połącz się ponownie w zakładce Mapa. Jeśli coś było w toku, sprawdź skutek na serwerze.')); } };

const run = (ssh, command, limit = 200000) => new Promise((resolve) => {
  guard(() => ssh.exec(command, (err, stream) => {
    if (err) return resolve('');
    let out = '';
    stream.on('data', (d) => { if (out.length < limit) out += d; });
    stream.stderr.resume();
    stream.on('close', () => resolve(out));
  }));
});

// The script goes through standard input, not the command line, so the password does not show up in the server's process list.
const runScript = (ssh, script, limit = 5000) => new Promise((resolve) => {
  guard(() => ssh.exec('sh -s', (err, stream) => {
    if (err) return resolve({ code: 1, out: err.message });
    let out = '';
    let code = null;
    const add = (d) => { if (out.length < limit) out += d; };
    stream.on('data', add);
    stream.stderr.on('data', add);
    stream.on('exit', (c) => { code = c; });
    stream.on('close', () => resolve({ code, out: said(out.trim()) }));
    stream.end(`set -e\n${script}\n`);
  }));
});

const forward = (ssh, port) => new Promise((resolve, reject) => {
  guard(() => ssh.forwardOut('127.0.0.1', 0, '127.0.0.1', port, (err, stream) => (err
    ? reject(new UserError(t`Zalogowałem się przez SSH, ale nie mogę wejść na port DXSpidera ${port}. DXSpider nie działa albo serwer zabrania przekierowań (AllowTcpForwarding).`))
    : resolve(stream))));
});

export function status() {
  if (!current) return last;
  const { node, viewer, links, guests, partners, lost, returning, updated } = current;
  return { state: 'on', node, viewer, links, users: guests ?? [], partners: [...partners], lost: [...lost].map(([call, since]) => ({ call, since })), returning: [...returning].map(([call, since]) => ({ call, since })), updated };
}

function stop(session, reason = '') {
  if (current !== session) return;
  clearTimeout(session.timer);
  current = null;
  last = { state: 'off', reason };
  session.dx.close().finally(() => session.ssh.end());
}

export function disconnect() {
  // Without a connection nobody would roll back a failed update.
  if (current?.restarting) throw new UserError(t('Trwa restart albo aktualizacja DXSpidera. Poczekaj, aż się skończy.'));
  if (current) stop(current);
}

async function refresh(session) {
  const before = session.links;
  session.links = await session.dx.links();
  session.guests = parseWho(await session.dx.run('who')).filter((c) => !c.node && c.call !== session.viewer && c.call !== session.node).map(({ call, since }) => ({ call, since }));
  const up = new Set(session.links.map((l) => l.call));
  for (const l of before) if (!up.has(l.call) && !session.lost.has(l.call)) session.lost.set(l.call, Date.now());
  for (const c of up) { session.lost.delete(c); session.returning.delete(c); }
  for (const l of session.links) session.partners.add(l.call);
  session.updated = Date.now();
}

function schedule(session) {
  session.timer = setTimeout(async () => {
    // While DXSpider restarts, getting no answer is normal.
    if (session.restarting) { schedule(session); return; }
    try {
      await refresh(session);
      if (current === session) { schedule(session); autoBackupIfDue(session).catch(() => {}); }
    }
    catch (e) { if (session.restarting) schedule(session); else stop(session, t`Połączenie przerwane: ${e.message}`); }
  }, REFRESH);
}

export const keys = () => ({ paths: knownKeys() });

// The windowed program closes only after finishing a change that has started.
export const isWorking = () => Boolean(working || current?.restarting);

let busy = false;
export async function connect(input) {
  if (busy) throw new UserError(t('Łączenie już trwa.'));
  if (current) throw new UserError(t('Program jest już połączony.'));
  busy = true;
  let ssh;
  let dx;
  try {
    const host = String(input.host ?? '').trim();
    const port = Number(input.port || 22);
    const username = String(input.username ?? '').trim();
    const password = String(input.password ?? '');
    const root = String(input.root || '/spider').replace(/\/+$/, '');
    let viewer = String(input.viewer ?? '').trim().toUpperCase();
    if (!/^[A-Za-z0-9]([A-Za-z0-9.:-]*[A-Za-z0-9])?$/.test(host)) throw new UserError(t('Podaj adres serwera, bez http://.'));
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new UserError(t('Port SSH to liczba 1–65535.'));
    const byKey = input.auth === 'key';
    if (!username || (!byKey && !password)) throw new UserError(byKey ? t('Podaj login.') : t('Podaj login i hasło.'));
    const key = byKey ? await readKey(input.keyPath, password) : {};
    if (key.error) throw new UserError(key.error);
    if (!/^\/[A-Za-z0-9._/-]+$/.test(root)) throw new UserError(t('Katalog DXSpidera: pełna ścieżka, np. /spider.'));
    if (viewer && !CALL.test(viewer)) throw new UserError(t('Znak do podglądu jest nieprawidłowy.'));

    const id = `${host.toLowerCase()}:${port}`;
    const known = await knownHosts();
    const expected = Object.hasOwn(known, id) ? known[id] : undefined;
    const opened = await openSsh({ host, port, username, ...(byKey ? { privateKey: key.key, passphrase: password || undefined } : { password }) }, expected ?? input.trust);
    if (opened.fingerprint) {
      if (expected) throw new UserError(t`UWAGA: serwer ma inny klucz niż poprzednio (${opened.fingerprint}). Przerwałem przed wysłaniem hasła. Jeśli serwer był instalowany na nowo, usuń wpis ${id} z pliku known-hosts.json w katalogu danych programu (gdzie on jest, piszemy w Pomocy).`);
      return { fingerprint: opened.fingerprint };
    }
    ({ ssh } = opened);
    if (!expected) {
      await makeData();
      await writeFile(KNOWN, JSON.stringify({ ...known, [id]: input.trust }, null, 2));
    }

    // Viewing: two commands on the server, both read only. From DXVars.pm we take nothing but these three lines.
    const [vars, files] = await Promise.all([
      run(ssh, `grep -hE '^[[:space:]]*(our[[:space:]]+)?[$](mycall|myalias|clusterport)[[:space:]]*=' ${root}/local/DXVars.pm`),
      // The sample connect/gb7tlh shipped with DXSpider is not a partner. The second command prints its full path if it is still the original.
      run(ssh, `ls -1 ${root}/connect; grep -ls 'dirk7[.]int[.]tobit' ${root}/connect/gb7tlh`),
    ]);
    const value = (name) => new RegExp(`\\$${name}\\s*=\\s*["']?([A-Za-z0-9-]+)`).exec(vars)?.[1].toUpperCase();
    const node = value('mycall');
    if (!node) throw new UserError(t`Nie mogę odczytać ustawień noda z ${root}/local/DXVars.pm. Sprawdź katalog i uprawnienia.`);
    if (!viewer) {
      const base = (value('myalias') || node).replace(/-\d+$/, '');
      viewer = [`${base}-9`, `${base}-8`].find((c) => c !== node);
    }
    const clusterPort = Number(value('clusterport')) || 27754;
    dx = new DxConsole(await forward(ssh, clusterPort), viewer);
    await dx.login();
    const partners = files.split('\n').map((f) => f.trim().toUpperCase()).filter((f) => CALL.test(f) && f !== node && !(f === 'GB7TLH' && files.includes(`${root}/connect/gb7tlh`)));
    const session = { ssh, dx, root, clusterPort, sysop: value('myalias'), node, viewer, partners: new Set(partners), links: [], lost: new Map(), returning: new Map(), updated: 0 };
    await refresh(session);
    if (dx.error) throw dx.error;
    current = session;
    ssh.on('error', () => stop(session, t('Połączenie SSH zostało przerwane.')));
    ssh.on('close', () => stop(session, t('Połączenie SSH zostało przerwane.')));
    schedule(session);
    return status();
  } catch (e) {
    await dx?.close();
    ssh?.end();
    throw e instanceof UserError ? e : new UserError(e.message);
  } finally {
    busy = false;
  }
}

// DXSpider counts the last 3 session entries and sometimes records one session twice; it blocks when they fall within 30 s.
const LOGIN_GAP = Number(process.env.LOGIN_GAP_MS) || 32000;
const REFUSED_PAUSE = 105000; // together with LOGIN_GAP over 2 minutes
let lastLogin = 0;
let working = ''; // a sentence for anyone who requests something else in the meantime

async function loginPause() {
  const pause = lastLogin + LOGIN_GAP - Date.now();
  if (pause > LOGIN_GAP) throw new UserError(t`Odczekaj ${Math.ceil(pause / 1000)} s. DXSpider blokuje znaki, które logują się zbyt często.`);
  if (pause > 0) await new Promise((r) => setTimeout(r, pause));
}

async function sysopLogin(session) {
  if (!session.sysop) throw new UserError(t('W DXVars.pm nie ma znaku sysopa ($myalias).'));
  lastLogin = Date.now();
  const dx = new DxConsole(await forward(session.ssh, session.clusterPort), session.sysop);
  try { await dx.login(); } catch (e) {
    await dx.close();
    if (e.code === 'REFUSED') lastLogin = Date.now() + (e.seconds ? (e.seconds + 5) * 1000 - LOGIN_GAP : REFUSED_PAUSE);
    throw new UserError(e.code === 'BUSY' ? t`${session.sysop} jest już zalogowany, pewnie w console.pl. Zamknij konsolę (bye) i kliknij jeszcze raz. Nic nie zostało zmienione.` : t`Nie mogę zalogować się jako ${session.sysop}: ${e.message} Nic nie zostało zmienione.`);
  }
  return dx;
}

// Sysop commands from outside the forms: [{ command, expect }] or [{ job, expect }], in order, up to the first error. Returns the answers.
async function sysopRun(session, label, commands) {
  await loginPause();
  const dx = await sysopLogin(session);
  try {
    const answers = [];
    for (const { command, job, expect } of commands) {
      const lines = await (job ? job(dx) : dx.run(command));
      // Without expect, a good answer is no answer.
      const ok = expect ? lines.some((l) => expect.test(l)) : !lines.length;
      await log(`${ok ? 'OK' : 'BŁĄD'} ${label}${ok ? '' : `: ${lines.join(' ')}`}`);
      if (!ok) throw new UserError(t`DXSpider odpowiedział: ${lines.join(' ').slice(0, 500) || t('nic')}`);
      answers.push(lines);
    }
    return answers;
  } finally { await dx.close(); }
}

// Runs a form step by step and stops at the first error.
export async function execute({ kind, input, confirmed, withoutBackup }) {
  if (!['user', 'node', 'change'].includes(kind) || !input || typeof input !== 'object') throw new UserError(t('Nieprawidłowe zapytanie.'));
  const { errors, call, steps: planned } = plan(kind, input);
  let steps = planned;
  if (Object.keys(errors).length) throw new UserError(t('Popraw najpierw pola formularza.'));
  await afterAuto();
  const session = current;
  if (!session) throw new UserError(t('Najpierw połącz się z serwerem w zakładce Mapa.'));
  if (working) throw new UserError(working);
  const myNode = String(input.myNode).trim().toUpperCase();
  if (myNode !== session.node) throw new UserError(t`Program jest połączony z ${session.node}, a w „Mój node” wpisany jest ${myNode}.`);
  if (kind !== 'user' && String(input.root).trim().replace(/\/+$/, '') !== session.root) throw new UserError(t`Połączenie używa katalogu ${session.root}, a w „Mój node” jest inny.`);
  if (!session.sysop) throw new UserError(t('W DXVars.pm nie ma znaku sysopa ($myalias).'));
  if ([session.node, session.sysop, session.viewer].includes(call)) throw new UserError(t`${call} to Twój własny znak. Zmień jego dane ręcznie.`);
  const { action } = kind === 'change' ? input : {};
  if (action === 'lock' && [session.node, session.sysop, session.viewer].some((c) => c.startsWith(`${call}-`))) throw new UserError(t`Blokada ${call} objęłaby też Twoje własne znaki. Podaj znak z końcówką.`);
  if (action === 'removeUser' && session.partners.has(call)) throw new UserError(t`${call} to partner. Wybierz „Node: usuń całkiem”, żeby zniknął też z crontaba.`);

  working = t('Poprzednie wykonanie jeszcze trwa.');
  const hide = hider(input);
  const results = [];
  let dx;
  let saved;
  try {
    await refresh(session);
    if (kind !== 'change' && session.links.some((l) => l.call === call)) throw new UserError(t`${call} jest teraz połączony z Twoim nodem. Rozłącz go, zanim zmienisz jego dane.`);
    if (kind === 'change') {
      const known = await session.dx.exists(call);
      // Not in the database but still on the map: its files were left behind, so we clean up only those.
      const leftovers = !known && action === 'removeNode' && session.partners.has(call);
      if (!known && !leftovers) throw new UserError(t`${call} nie ma w bazie noda.`);
      if (leftovers) steps = steps.filter((s) => s.where === 'ssh');
      if (leftovers && !confirmed) return { confirm: t`${call} nie ma już w bazie noda, ale zostały po nim pliki. Program usunie go z crontaba, a jego skrypt połączenia i filtry odłoży pod zmienioną nazwą. Przedtem zrobi kopię ustawień na serwerze.` };
      if (!confirmed) return { confirm: t`${call} ${consequence(action)}.${action === 'privilege' ? t` Wybrany poziom: ${input.level}.` : ''} Przedtem program zrobi kopię ustawień na serwerze.` };
    } else if (!confirmed && await session.dx.exists(call)) {
      const what = [kind === 'node' && t('zostanie ustawiony jako node'), steps.some((s) => s.command?.startsWith('set/password ')) && t('dostanie nowe hasło, a stare przestanie działać'), steps.some((s) => s.command?.startsWith('spoof ')) && t('będzie miał zmienione dane z formularza')].filter(Boolean);
      return { confirm: t`${call} już jest w bazie noda${session.partners.has(call) ? t(' jako partner') : ''}. Po wykonaniu ${what.join(', ') || t('nic ważnego się nie zmieni')}.` };
    }
    const needsDx = steps.some((s) => s.where === 'console');
    if (needsDx) await loginPause();
    const safe = withoutBackup ? null : parseBackup(await runScript(session.ssh, backupScript(session.root)));
    if (safe?.error) {
      await log(`BŁĄD kopii: ${safe.error}`);
      return { confirm: t`Nie udało się zrobić kopii ustawień: ${safe.error} Nic nie zostało zmienione. Wykonać bez kopii?`, withoutBackup: true };
    }
    saved = safe?.text;
    if (needsDx) {
      dx = await sysopLogin(session);
    }
    await log(`START ${kind}${action ? ` ${action}` : ''} ${call} na ${session.node}, kopia: ${safe?.path ?? 'brak, za zgodą'}`);
    for (const step of steps) {
      const result = { title: hide(step.title), ok: false, answer: '' };
      results.push(result);
      try {
        if (step.where === 'ssh') {
          const { code, out } = await runScript(session.ssh, step.script);
          result.ok = code === 0;
          result.answer = hide(out) || (result.ok ? t('Zapisano') : t`Błąd ${code ?? t('połączenia')}`);
        } else {
          const answer = await dx.run(step.command);
          result.ok = answer.some((l) => step.expect.test(l));
          result.answer = hide(answer.join('\n')) || t('Brak odpowiedzi');
          // DXSpider needs a moment to close a disconnected channel.
          if (result.ok && step.command.startsWith('disconnect ')) await new Promise((r) => setTimeout(r, 1500));
        }
      } catch (e) { result.answer = hide(e.message); }
      await log(`${result.ok ? 'OK' : 'BŁĄD'} ${result.title}${result.ok ? '' : `: ${result.answer}`}`);
      if (!result.ok) break;
    }
    // Disconnecting on request is not a failure.
    if (steps.some((s) => s.command?.startsWith('disconnect '))) { await refresh(session); session.lost.delete(call); }
    const ok = results.length === steps.length && results.every((r) => r.ok);
    if (ok && kind === 'node') session.partners.add(call);
    if (ok && action === 'removeNode') session.partners.delete(call);
    let linked;
    if (ok && steps.some((s) => s.command?.startsWith('connect '))) {
      for (let i = 0; i < 8 && !linked; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        await refresh(session);
        linked = session.links.some((l) => l.call === call);
      }
      linked = Boolean(linked);
    }
    return { ok, results, skipped: steps.slice(results.length).map((s) => hide(s.title)), linked, backup: safe?.text };
  } catch (e) {
    // Once changes have started we always show what has already been done.
    if (results.length) return { ok: false, results, skipped: steps.slice(results.length).map((s) => hide(s.title)), error: hide(e.message), backup: saved };
    throw e instanceof UserError ? e : new UserError(hide(e.message));
  } finally {
    await dx?.close();
    working = '';
  }
}

// What the partner's node asks at login. Also works without a server connection, then only from this computer.
export async function nodePrompt({ host, port }) {
  const target = parseTarget(`${String(host ?? '').trim()} ${String(port ?? '').trim()}`);
  if (!target || target.ssh) throw new UserError(t('Popraw najpierw adres i port.'));
  let ssh = current?.ssh;
  if (ssh) ssh = { forwardOut: (...a) => guard(() => current.ssh.forwardOut(...a)) };
  return askPrompt(ssh, target);
}

// Keys for a link over SSH: my node's (the partner adds it on their side) and the partner's server key (to compare the fingerprint).
export const nodeKeys = ({ mine, host, port }) => alone(async (session) => {
  const out = {};
  const address = String(host ?? '').trim();
  const number = Number(port);
  if (address) {
    if (!/^[A-Za-z0-9]([A-Za-z0-9.:-]*[A-Za-z0-9])?$/.test(address) || !Number.isInteger(number) || number < 1 || number > 65535) throw new UserError(t('Popraw najpierw adres i port.'));
    const sock = await new Promise((resolve) => { guard(() => session.ssh.forwardOut('127.0.0.1', 0, address, number, (err, s) => resolve(err ? null : s))); });
    out.theirs = sock && await hostKey(sock);
    if (!out.theirs) throw new UserError(t`Pod adresem ${address}:${number} nie odpowiada SSH noda. Sprawdź adres i port oraz czy partner włączył SSH.`);
  }
  if (mine) {
    await loginPause();
    const dx = await sysopLogin(session);
    let lines;
    try { lines = await dx.run('show/sshnodekey'); } finally { await dx.close(); }
    out.mine = parseKey(lines.join('\n'));
    if (!out.mine) throw new UserError(/no SSH authentication key/.test(lines.join()) ? t('Twój node nie ma jeszcze klucza SSH. Powstanie sam, gdy włączysz SSH i zrestartujesz DXSpidera.') : t('Ten DXSpider nie zna kluczy SSH. Potrzebny jest build 978 lub nowszy.'));
  }
  return out;
});

// The automatic backup starts by itself and takes a few seconds: a user's request waits for it to finish instead of being refused.
const afterAuto = () => current?.auto;

// Changes on the server are made one at a time.
async function alone(job, busyText = t('Poprzednie wykonanie jeszcze trwa.'), auto = false) {
  if (!auto) await afterAuto();
  const session = current;
  if (!session) throw new UserError(t('Najpierw połącz się z serwerem w zakładce Mapa.'));
  if (working) throw new UserError(working);
  working = busyText;
  try { return await job(session); } finally { working = ''; }
}

async function makeBackup(session) {
  const r = parseBackup(await runScript(session.ssh, backupScript(session.root)));
  if (r.error) throw new UserError(t`Nie udało się zrobić kopii: ${r.error}`);
  return r;
}

export const backup = () => alone(async (session) => {
  const r = await makeBackup(session);
  await log(`KOPIA ${r.path}`);
  return { text: r.text };
});

async function listBackups(session) {
  const list = parseList(await run(session.ssh, listCommand(session.root), 1e6));
  if (!list) throw new UserError(t('Nie udało się odczytać listy kopii na serwerze.'));
  return list;
}

export async function backups() {
  const session = connectedSession();
  const [list, why, here, settings, last] = await Promise.all([listBackups(session), readReasons(), localBackups(session.node), readSettings(), lastDownload(session.node)]);
  return { keep: KEEP, free: list.free, folder: place(session.node), where: `~/${folderOf(session.root)}`, auto: { on: settings.autoBackup?.[session.node] === true, last, error: session.autoError ?? '' }, items: list.items.map((x) => ({ ...x, reason: why.get(x.name) ?? '–', here: here.has(x.name) })) };
}

// chosen: backups ticked by hand, any of them. Without it (the "older than" button) the newest ones are protected.
export const cleanBackups = ({ names, confirmed, chosen }) => alone(async (session) => {
  if (!confirmed || !Array.isArray(names) || !names.length || !names.every((n) => typeof n === 'string' && NAME.test(n))) throw new UserError(t('Nieprawidłowe zapytanie.'));
  // Checked against a fresh list, because it may have changed in the meantime.
  const allowed = new Set((await listBackups(session)).items.slice(chosen === true ? 0 : KEEP).map((x) => x.name));
  if (!names.every((n) => allowed.has(n))) throw new UserError(t('Lista kopii się zmieniła. Otwórz zakładkę jeszcze raz. Nic nie zostało usunięte.'));
  // In batches, so that the command does not get too long.
  for (let i = 0; i < names.length; i += 200) {
    const part = names.slice(i, i + 200);
    const { code, out } = await runScript(session.ssh, removeScript(session.root, part));
    await log(`${code === 0 ? 'OK' : 'BŁĄD'} usunięcie kopii: ${part.join(' ')}`);
    if (code !== 0) throw new UserError(t`Nie udało się usunąć wszystkich kopii: ${out}`);
  }
  return { text: t`Usunięte kopie: ${names.length}.` };
});

const goodName = (name) => { if (typeof name !== 'string' || !NAME.test(name)) throw new UserError(t('Nieprawidłowa nazwa kopii.')); return name; };

export const fetchBackup = ({ name }) => alone((session) => download(session, goodName(name)));

async function download(session, name) {
  const sum = (await run(session.ssh, sumCommand(session.root, name))).trim();
  if (!/^[0-9a-f]{64}$/.test(sum)) throw new UserError(t('Nie mogę odczytać tej kopii na serwerze.'));
  const stream = await new Promise((resolve, reject) => { guard(() => session.ssh.exec(sendCommand(session.root, name), (err, s) => (err ? reject(new UserError(t('Serwer nie pozwolił pobrać pliku.'))) : resolve(s)))); });
  stream.stderr.resume();
  try {
    const { path } = await save(stream, session.node, name, sum);
    await log(`OK pobranie kopii ${name}`);
    return { text: t`Pobrana: ${path}. W środku są hasła, nikomu jej nie wysyłaj.` };
  } catch (e) {
    await log(`BŁĄD pobranie kopii ${name}: ${e.message}`);
    throw new UserError(t`Nie udało się pobrać kopii: ${e.message}`);
  }
}

export async function autoBackup({ on }) {
  const session = connectedSession();
  await changeSettings((s) => { s.autoBackup = { ...s.autoBackup, [session.node]: on === true }; });
  session.nextAuto = 0;
  session.autoError = '';
  return { text: on === true ? t('Włączono. Pierwsza kopia powstanie w ciągu minuty, jeśli nie ma pobranej z ostatnich 7 dni.') : t('Wyłączono automatyczne kopie.') };
}

const AUTO_EVERY = 7 * 86400000;
const AUTO_LOOK = 3600000;
// Called after every status refresh; really checks at most once an hour.
async function autoBackupIfDue(session) {
  if (working || Date.now() < (session.nextAuto ?? 0)) return;
  session.nextAuto = Date.now() + AUTO_LOOK;
  if ((await readSettings()).autoBackup?.[session.node] !== true || Date.now() - await lastDownload(session.node) < AUTO_EVERY) return;
  if (working) { session.nextAuto = 0; return; }
  let done;
  session.auto = new Promise((r) => { done = r; });
  try {
    await alone(async () => {
      const r = await makeBackup(session);
      await log(`KOPIA AUTO ${r.path}`);
      await download(session, goodName(r.path.split('/').at(-1)));
    }, t('Trwa automatyczna kopia ustawień. Spróbuj za chwilę.'), true);
    session.autoError = '';
  } catch (e) { session.autoError = e.message; } finally { session.auto = null; done(); }
}

export const backupFiles = ({ name }) => alone(async (session) => {
  const { code, out } = await runScript(session.ssh, compareScript(session.root, goodName(name)), 200000);
  const files = code === 0 ? parseCompare(out) : null;
  if (!files) throw new UserError(t`Nie udało się otworzyć kopii: ${out.slice(-300)}`);
  return { files };
});

export const restore = ({ name, file, confirmed }) => alone(async (session) => {
  goodName(name);
  if (!confirmed || typeof file !== 'string' || !restorable(file)) throw new UserError(t('Nieprawidłowe zapytanie.'));
  const safe = await makeBackup(session);
  await log(`START restore ${file} na ${session.node}, kopia: ${safe.path}`);
  const { code, out } = await runScript(session.ssh, restoreScript(session.root, name, file));
  const ok = code === 0 && out.includes('PRZYWROCONO');
  await log(`${ok ? 'OK' : 'BŁĄD'} przywrócenie ${file} z ${name}${ok ? '' : `: ${out}`}`);
  if (!ok) throw new UserError(t`Nie udało się przywrócić pliku: ${out || t('błąd połączenia')}`);
  if (file.startsWith('connect/')) session.partners.add(file.slice(8).toUpperCase());
  return { text: t`Przywrócono ${file}.` };
});

function checked(raw) {
  const call = String(raw ?? '').trim().toUpperCase();
  if (!CALL.test(call)) throw new UserError(t('Podaj znak, np. SR1ABC-2.'));
  if (!current) throw new UserError(t('Najpierw połącz się z serwerem.'));
  return { call, session: current };
}

const readLogs = async (session, call) => analyse(await run(session.ssh, logCommand(session.root, call), 4e6), call, session.links.find((l) => l.call === call));

export async function logs({ call: raw }) {
  const { call, session } = checked(raw);
  const report = await readLogs(session, call);
  if (!report) throw new UserError(t`Nie mogę odczytać logów w ${session.root}/local_data/debug. Sprawdź uprawnienia swojego loginu.`);
  return report;
}

export async function connections({ call: raw }) {
  const { call, session } = checked(raw);
  const text = await run(session.ssh, historyCommand(session.root, call), 4e6);
  const past = history(text, call, session.links.some((l) => l.call === call));
  if (!past) throw new UserError(t`Nie mogę odczytać starszych logów w ${session.root}/local_data/log.`);
  return past;
}

async function checkOnline(session, call) {
  const [script, answer] = await Promise.all([
    // Only the line with the address: the script also contains a password.
    run(session.ssh, `grep -hiE '^[[:space:]]*co[a-z]*[[:space:]]+(telnet|ssh)[[:space:]]' ${session.root}/connect/${call.toLowerCase()}`),
    session.dx.run(`show/route ${call}`).catch(() => []),
  ]);
  const via = answer.map((l) => new RegExp(`^${call} on \\S+ via (\\S.*)$`).exec(l)?.[1]).find(Boolean);
  return online({ call, ssh: session.ssh, linked: session.links.some((l) => l.call === call), script: /(?:telnet\s+|(?=ssh\s))(.+)/i.exec(script)?.[1] ?? '', route: via?.replace(/\(\d+\)/g, '').replaceAll(',', ', ').slice(0, 200) });
}

export async function nodeOnline({ call: raw }) {
  const { call, session } = checked(raw);
  return checkOnline(session, call);
}

const connectedSession = () => { if (!current) throw new UserError(t('Najpierw połącz się z serwerem.')); return current; };

export async function partners() {
  const session = connectedSession();
  const rows = overview(await run(session.ssh, overviewCommand(session.root), 8e6), session);
  if (!rows) throw new UserError(t('Nie udało się odczytać danych z serwera. Spróbuj jeszcze raz.'));
  return { rows };
}

export async function partner({ call: raw, target, auto, last: seen }) {
  const { call, session } = checked(raw);
  const [net, log] = await Promise.all([checkOnline(session, call), readLogs(session, call)]);
  return { works: { linked: t('tak'), up: t('tak'), moved: t('tak, inny adres'), blocked: t('tak, nie z serwera'), address: t('tak, zły adres'), down: t('nie odpowiada'), unknown: t('nie wiadomo') }[net.state],
    advice: advise({ state: net.state, cause: log?.cause, script: Boolean(target), auto: Boolean(auto), last: Number(seen) || null }) };
}

// One callsign straight from the node, including one just added.
export async function lookup({ call: raw }) {
  const { call, session } = checked(raw);
  return { user: parseStation(await session.dx.run(`show/station ${call}`), call) };
}

export async function users() {
  const session = connectedSession();
  const [raw, who] = await Promise.all([run(session.ssh, usersCommand(session.root), 3e7), session.dx.run('who')]);
  const saved = parseUsers(raw);
  const all = new Map((saved?.users ?? []).map((u) => [u.call, { ...u, known: true }]));
  // The viewer callsign is this program, not a guest.
  for (const c of parseWho(who)) if (c.call !== session.node && c.call !== session.viewer) all.set(c.call, { call: c.call, name: '', qth: '', last: null, ...all.get(c.call), node: c.node, online: c.since, address: c.address });
  return { live: saved?.live ?? false, saved: saved?.saved ?? null, users: [...all.values()] };
}

export async function spots() {
  const session = connectedSession();
  const list = parseSpots(await run(session.ssh, spotsCommand(session.root), 1e6));
  if (!list) throw new UserError(t`Nie mogę odczytać spotów w ${session.root}/local_data/spots. Sprawdź uprawnienia swojego loginu.`);
  return { spots: list, suspects: suspects(list) };
}

export async function stats() {
  const session = connectedSession();
  const now = Date.now();
  const r = parseStats(await run(session.ssh, statsCommand(session.root, firstDay(now) * 86400), 5e6), { now, skip: [session.viewer, session.sysop] });
  if (!r) throw new UserError(t('Nie udało się policzyć statystyk. Sprawdź uprawnienia swojego loginu.'));
  return r;
}

export async function blocks() {
  const session = connectedSession();
  const lists = parseLists(await run(session.ssh, listsCommand(session.root), 2e6));
  if (!lists) throw new UserError(t('Nie mogę odczytać list blokad na serwerze.'));
  return lists;
}

export const block = ({ list, value, on, confirmed }) => alone(async (session) => {
  const job = blockCommand({ list, value, on });
  if (!job) throw new UserError(t('Podaj prawidłowy znak, adres IP (zakres najwyżej /16) albo słowo od 3 liter, bez ogonków i spacji.'));
  const { who, effect } = LISTS[list];
  if (on && !['ip', 'word'].includes(list) && [session.node, session.sysop, session.viewer].some((c) => c && base(c) === base(job.value))) throw new UserError(t`${job.value} to Twój własny znak.`);
  if (!confirmed) {
    const partner = on && (list === 'node' ? [...session.partners].find((c) => base(c) === base(job.value)) : list === 'ip' && session.links.find((l) => l.address === job.value)?.call);
    let hits = '';
    if (on && list === 'word') {
      const recent = parseSpots(await run(session.ssh, spotsCommand(session.root), 1e6)) ?? [];
      const found = recent.filter((s) => hasWord(s.comment, job.value));
      hits = found.length ? t` UWAGA: pasuje do ${found.length} z ostatnich spotów, np. „${found[0].comment}”.` : t(' Nie pasuje do żadnego z ostatnich spotów.');
    }
    return { confirm: on ? t`Zablokować? ${job.value} (${who}): ${effect}.${partner ? t` UWAGA: to Twój partner ${partner}.` : ''}${hits} Blokadę możesz zdjąć w każdej chwili.` : t`Zdjąć blokadę? ${job.value} (${who}).` };
  }
  await sysopRun(session, job.command, [job]);
  return { text: on ? t`Zablokowano: ${job.value}.` : t`Zdjęto blokadę: ${job.value}.` };
});

export async function filters() {
  const session = connectedSession();
  const list = parseFilters(await run(session.ssh, filtersCommand(session.root), 2e6));
  if (!list) throw new UserError(t`Nie mogę odczytać filtrów w ${session.root}/filter/spots. Sprawdź uprawnienia swojego loginu.`);
  return { filters: list };
}

export const filter = (input) => alone(async (session) => {
  const target = filterTarget(input);
  const rule = input.clear === true ? { reject: '', accept: '', countries: [] } : rules(input);
  if (!target) throw new UserError(t('Podaj znak, np. SR1ABC-2.'));
  if (rule.error || (!input.clear && !rule.reject && !rule.accept)) throw new UserError(rule.error ?? t('Wybierz, co odrzucić albo co przepuszczać.'));
  const shared = target.call.endsWith('_default');
  if (!input.confirmed) {
    if (!shared && !await session.dx.exists(target.call)) throw new UserError(t`${target.call} nie ma w bazie noda.`);
    // A wrong country would only come out after the old filter was removed, so we check it first. DXSpider matches almost anything, so we show the names.
    let names = '';
    if (rule.countries.length) {
      const known = await session.dx.run(`show/prefix ${rule.countries.join(' ')}`);
      const found = rule.countries.map((c) => [c, countryName(known, c)]);
      const bad = found.filter(([, name]) => !name).map(([c]) => c);
      if (bad.length) throw new UserError(t`DXSpider nie zna takich krajów: ${bad.join(', ')}.`);
      names = t` Kraje: ${found.map(([c, name]) => `${c} to ${name}`).join(', ')}.`;
    }
    const who = { node_default: t('wszystkich nodów bez własnego filtra'), user_default: t('wszystkich użytkowników bez własnego filtra') }[target.call] ?? target.call;
    const way = target.input ? t('przyjmowanych od') : t('wysyłanych do');
    return { confirm: input.clear ? t`Zdjąć filtr spotów ${way} ${who}? Potem będą przechodzić wszystkie.` : t`Ustawić filtr spotów ${way} ${who}? ${[rule.reject && t`Odrzuci: ${rule.reject}.`, rule.accept && t`Z reszty przepuści tylko: ${rule.accept}.`].filter(Boolean).join(' ')}${names} Dotychczasowy filtr w tę stronę zostanie zastąpiony.` };
  }
  const commands = filterCommands(target, rule);
  try { await sysopRun(session, `filtr ${target.call}${target.input}`, commands); } catch (e) {
    throw new UserError(`${e.message}${/Nic nie zostało zmienione|Nothing was changed|^(Odczekaj|Wait) /.test(e.message) ? '' : t(' Poprzedni filtr mógł już zostać zdjęty. Sprawdź listę poniżej.')}`);
  }
  return { text: input.clear ? t`Zdjęto filtr: ${target.call}.` : t`Ustawiono filtr: ${target.call}.` };
});

export async function health() {
  const session = connectedSession();
  const h = parseHealth(await run(session.ssh, healthCommand(session.root), 2e6));
  if (!h) throw new UserError(t('Nie udało się odczytać stanu serwera.'));
  return h;
}

export async function mail() {
  const session = connectedSession();
  const [hello, letters] = await Promise.all([run(session.ssh, motdCommand(session.root)), run(session.ssh, mailCommand(session.root), 1e6)]);
  const welcome = parseMotd(hello);
  const list = parseMail(letters, session.sysop);
  if (!welcome || !list) throw new UserError(t('Nie mogę odczytać wiadomości na serwerze. Sprawdź uprawnienia swojego loginu.'));
  return { motd: welcome, mail: list };
}

const cleaned = (raw, limits) => { const r = plain(raw, limits); if (r.error) throw new UserError(r.error); return r.text; };

export const motd = ({ text: raw, confirmed }) => alone(async (session) => {
  const text = cleaned(raw);
  if (!confirmed) return { confirm: text ? t`Zapisać nowe powitanie? Zobaczy je każdy, kto się zaloguje. Polskie litery zostaną zamienione na zwykłe. Poprzednie zostanie w motd.bak.` : t('Powitanie będzie puste. Zapisać?') };
  const { code, out } = await runScript(session.ssh, motdScript(session.root, text));
  const ok = code === 0 && out.includes('ZAPISANO');
  await log(`${ok ? 'OK' : 'BŁĄD'} powitanie${ok ? '' : `: ${out}`}`);
  if (!ok) throw new UserError(t`Nie udało się zapisać powitania: ${out}`);
  return { text: t('Zapisano powitanie. Działa od następnego logowania.') };
});

export const announce = ({ text: raw, scope, confirmed }) => alone(async (session) => {
  const text = cleaned(raw, { lines: 1, chars: 200 }).trim();
  if (!text || /[%^]/.test(text) || !['local', 'full'].includes(scope)) throw new UserError(t('Wpisz treść ogłoszenia, bez znaków % i ^.'));
  if (!confirmed) return { confirm: t`Wysłać ${scope === 'full' ? t('na CAŁĄ SIEĆ clusterów, do wszystkich użytkowników na świecie') : t('do użytkowników Twojego noda')}: „${text}”? Ogłoszenia nie da się cofnąć.` };
  await sysopRun(session, `ogłoszenie (${scope})`, [{ command: `announce ${scope} ${text}` }]);
  return { text: t('Ogłoszenie wysłane.') };
});

const goodId = (id) => { if (!Number.isInteger(id) || id < 1 || id > 999999) throw new UserError(t('Nieprawidłowy numer wiadomości.')); return id; };
async function findLetter(session, id) {
  goodId(id);
  const list = parseMail(await run(session.ssh, mailCommand(session.root), 1e6), session.sysop);
  const found = list?.find((m) => m.id === id);
  if (!found) throw new UserError(t('Tej wiadomości już nie ma.'));
  return found;
}

export async function letter({ id }) {
  const session = connectedSession();
  await findLetter(session, id);
  const raw = await run(session.ssh, letterCommand(session.root, id));
  return { text: raw.replace(/\r/g, '').split('\n').filter((l, i) => i > 1 || !l.startsWith('=== ')).join('\n').trim() };
}

export const sendLetter = ({ to: rawTo, subject: rawSubject, text: rawText, confirmed }) => alone(async (session) => {
  const to = String(rawTo ?? '').trim().toUpperCase();
  if (!CALL.test(to)) throw new UserError(t('Podaj znak odbiorcy, np. SP1ABC.'));
  const subject = cleaned(rawSubject, { lines: 1, chars: 30 }).trim();
  const text = cleaned(rawText, { lines: 100, chars: 5000 });
  if (!subject || subject.startsWith('/') || !text.trim()) throw new UserError(t('Wpisz temat i treść.'));
  if (!confirmed) return { confirm: t`Wysłać wiadomość „${subject}” do ${to}?${await session.dx.exists(to) ? '' : t(' UWAGA: tego znaku nie ma w bazie Twojego noda.')}` };
  await sysopRun(session, `wiadomość do ${to}`, [{ job: (dx) => dx.mail(to, subject, bodyLines(text)), expect: /^Message no \d+ saved/ }]);
  return { text: t`Wiadomość do ${to} wysłana.` };
});

export const deleteLetter = ({ id, confirmed }) => alone(async (session) => {
  const m = await findLetter(session, id);
  if (!confirmed) return { confirm: t`Usunąć na zawsze wiadomość „${m.subject}” od ${m.from}?` };
  await sysopRun(session, `usunięcie wiadomości ${id}`, [{ command: `kill ${id}`, expect: new RegExp(`^Message no ${id} deleted`) }]);
  return { text: t('Wiadomość usunięta.') };
});

export async function card({ call: raw }) {
  const { call, session } = checked(raw);
  const [record, who, filterText, blockText, spotText] = await Promise.all([run(session.ssh, cardCommand(session.root, call)), session.dx.run('who'), run(session.ssh, filtersCommand(session.root), 2e6), run(session.ssh, listsCommand(session.root), 2e6), run(session.ssh, spotsCommand(session.root), 1e6)]);
  const saved = parseCard(record);
  if (!saved) throw new UserError(t('Nie mogę odczytać bazy użytkowników na serwerze.'));
  const lists = parseLists(blockText);
  const now = parseWho(who).find((c) => c.call === call);
  return { ...saved, partner: session.partners.has(call), online: now ? { since: now.since, address: now.address } : null,
    filters: (parseFilters(filterText) ?? []).filter((f) => f.call === call),
    blocks: lists ? ['spotter', 'dx', 'node'].filter((k) => lists[k].some((x) => base(x.value) === base(call))).map((k) => LISTS[k].who) : [],
    spots: (parseSpots(spotText) ?? []).filter((s) => base(s.by) === base(call)) };
}

const goodFile = (file) => { if (typeof file !== 'string' || !Object.hasOwn(EDITABLE, file)) throw new UserError(t('Nieprawidłowy plik.')); return file; };
export async function file({ file: name }) {
  goodFile(name);
  const session = connectedSession();
  const r = parseFile(await run(session.ssh, readFileCommand(session.root, name), 400000));
  if (!r || !/^([0-9a-f]{64}|brak)$/.test(r.mark)) throw new UserError(t('Nie mogę odczytać tego pliku. Sprawdź uprawnienia swojego loginu.'));
  return r;
}

export const saveFile = ({ file: name, text: raw, mark, confirmed }) => alone(async (session) => {
  goodFile(name);
  const text = String(raw ?? '').replace(/\r/g, '').replace(/\s+$/, '');
  if (!/^([0-9a-f]{64}|brak)$/.test(mark) || text.length > 60000 || /[^\n\t\x20-\x7e\u0080-\uffff]/.test(text)) throw new UserError(t('Nie mogę zapisać takiego tekstu.'));
  const { errors, notes } = name === 'crontab' ? checkCrontab(text) : { errors: [], notes: [] };
  if (errors.length) throw new UserError(t`Nic nie zostało zapisane. ${errors.slice(0, 5).join(' ')}`);
  if (!confirmed) return { confirm: t`Zapisać ${EDITABLE[name]} na serwerze?${text ? '' : t(' UWAGA: plik będzie pusty.')} ${notes.join(' ')} Poprzednia wersja zostanie w pliku .bak.` };
  const { code, out } = await runScript(session.ssh, saveScript(session.root, name, mark, text));
  const ok = code === 0 && out.includes('ZAPISANO');
  await log(`${ok ? 'OK' : 'BŁĄD'} zapis ${EDITABLE[name]}`);
  if (!ok) throw new UserError(t`Nie zapisano. ${out.slice(-500)}`);
  return { text: name === 'crontab' ? t('Zapisano crontab.') : t('Zapisano. Zadziała po restarcie DXSpidera.') };
});

export async function parked() {
  const session = connectedSession();
  const files = parseParked(await run(session.ssh, parkedCommand(session.root), 1e6));
  if (!files) throw new UserError(t('Nie mogę odczytać odłożonych plików.'));
  return { files };
}

async function parkedChange(session, name, script, done) {
  const { code, out } = await runScript(session.ssh, script(session.root, name));
  const ok = code === 0 && out.includes(done);
  await log(`${ok ? 'OK' : 'BŁĄD'} ${done === 'USUNIETO' ? 'skasowanie' : 'przywrócenie'} ${[name].flat().join(' ')}${ok ? '' : `: ${out}`}`);
  if (!ok) throw new UserError(t`Nie udało się: ${out || t('błąd połączenia')}`);
}
export const unpark = ({ file: name, confirmed }) => alone(async (session) => {
  if (!isParked(name)) throw new UserError(t('Nieprawidłowy plik.'));
  const to = parkedTarget(name);
  if (!confirmed) return { confirm: name.endsWith('.bak') ? t`Przywrócić ${to} z kopii .bak? Obecna wersja zajmie miejsce kopii, więc możesz to odwrócić.` : t`Przywrócić ${to}? Wraca tylko ten plik, bez konta w bazie i bez wpisu w crontabie.` };
  await parkedChange(session, name, unparkScript, 'PRZYWROCONO');
  if (to.startsWith('connect/') && !to.endsWith('.bak')) session.partners.add(to.slice(8).toUpperCase());
  return { text: t`Przywrócono ${to}.` };
});
export const dropParked = ({ files, confirmed }) => alone(async (session) => {
  if (!Array.isArray(files) || !files.length || !files.every(isParked)) throw new UserError(t('Nieprawidłowy plik.'));
  const names = [...new Set(files)];
  const [first] = names;
  if (!confirmed) return { confirm: names.length === 1 ? t`Skasować na zawsze ${first}? Tego nie da się cofnąć.` : t`Skasować na zawsze odłożone pliki? Liczba: ${names.length}: ${names.slice(0, 10).join('; ')}${names.length > 10 ? t` i jeszcze ${names.length - 10}` : ''}. Tego nie da się cofnąć.` };
  // In batches, so that the log entry and the command do not get too long.
  for (let i = 0; i < names.length; i += 100) await parkedChange(session, names.slice(i, i + 100), dropScript, 'USUNIETO');
  return { text: names.length === 1 ? t`Skasowano ${first}.` : t`Skasowane pliki: ${names.length}.` };
});

const RESTART_WAIT = Number(process.env.RESTART_WAIT_MS) || 90000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const supervise = async (session) => parseSupervise(await run(session.ssh, superviseCommand(session.root)));
const ready = async (session) => {
  const s = await supervise(session);
  if (!s) throw new UserError(t('Nie udało się sprawdzić, jak uruchamiany jest DXSpider.'));
  if (!s.comesBack) throw new UserError(t`${s.why} Nic nie zostało zmienione. Zrób to ręcznie na serwerze.`);
  return s;
};

// Waits for the new process to come up and let the viewer in. Returns false if that does not happen.
async function comeBack(session, oldPid) {
  const end = Date.now() + RESTART_WAIT;
  while (Date.now() < end) {
    await pause(2000);
    const s = await supervise(session);
    if (!s?.pid || s.pid === oldPid) continue;
    let dx;
    try {
      dx = new DxConsole(await forward(session.ssh, session.clusterPort), session.viewer);
      await dx.login();
      session.dx = dx;
      await refresh(session);
      // It can crash right after starting: we check that it is still the same process.
      await pause(3000);
      if ((await supervise(session))?.pid === s.pid && !dx.error) return true;
      await dx.close();
    } catch { await dx?.close(); }
  }
  return false;
}

async function restartNow(session, old) {
  await sysopRun(session, 'shutdown (restart)', [{ job: async (dx) => { try { await dx.run('shutdown'); } catch (e) { if (!dx.closed) throw e; } return []; } }]);
  await session.dx.close();
  return comeBack(session, old.pid);
}

async function whileRestarting(session, job) {
  session.restarting = true;
  const { dx, links } = session;
  try { return await job(); } finally {
    session.restarting = false;
    if (session.dx.closed || session.dx.error) stop(session, t('DXSpider nie odpowiada. Sprawdź go na serwerze, a potem połącz się ponownie.'));
    // Links dropped by a restart are not a failure: a separate list of those we expect back.
    else if (session.dx !== dx) for (const { call } of links) if (session.lost.delete(call)) session.returning.set(call, Date.now());
  }
}
const dropped = (session) => t`Na chwilę rozłączy to wszystkich: nody (${session.links.length}) i użytkowników (${session.guests?.length ?? 0}).`;

export const restart = ({ confirmed }) => alone(async (session) => {
  const old = await ready(session);
  if (!confirmed) return { confirm: t`Uruchomić DXSpidera ponownie? ${dropped(session)} Zwykle trwa to do minuty.` };
  const ok = await whileRestarting(session, () => restartNow(session, old));
  await log(`${ok ? 'OK' : 'BŁĄD'} restart ${session.node}`);
  if (!ok) throw new UserError(t('DXSpider został wyłączony, ale nie wstał w ciągu półtorej minuty. Zaloguj się na serwer i sprawdź go od razu.'));
  return { text: t('DXSpider działa ponownie. Partnerzy połączą się sami w ciągu kilkunastu minut. Kto nie wróci, pojawi się na Mapie w „Zerwanych linkach”.') };
});

export const update = ({ confirmed, to }) => alone(async (session) => {
  const old = await ready(session);
  const { code, out } = await runScript(session.ssh, checkScript(session.root), 20000);
  const found = code === 0 ? parseCheck(out) : null;
  if (!found) throw new UserError(t`Nie mogę zaktualizować. ${out.slice(-600) || t('Błąd połączenia.')}`);
  if (!found.count) return { text: t('Masz już najnowszą wersję DXSpidera.') };
  // Consent applies to a specific version, the one shown in the question.
  if (!confirmed || to !== found.to) return { confirm: t`Zaktualizować DXSpidera i uruchomić go ponownie? Nowych zmian: ${found.count}. Najnowsze: ${found.changes.join('; ')}. ${dropped(session)} Przedtem program zrobi kopię ustawień, a jeśli nowa wersja nie wstanie, wróci do obecnej.`, to: found.to };
  const safe = await makeBackup(session);
  await log(`START update ${session.node} na ${found.to}, kopia: ${safe.path}`);
  await loginPause();
  const merged = await runScript(session.ssh, updateScript(session.root, found));
  if (merged.code !== 0 || !merged.out.includes('ZMIENIONO')) throw new UserError(t`Aktualizacja się nie udała, DXSpider działa dalej na starej wersji. ${merged.out}`);
  const result = await whileRestarting(session, async () => {
    try {
      const guarded = old.unit ? runScript(session.ssh, guardScript(session.root, found, old)).catch(() => ({ out: '' })) : { out: '' };
      const up = await restartNow(session, old);
      if ((await guarded).out.includes('COFNIETO')) return (up && !session.dx.closed && !session.dx.error) || await comeBack(session, null) ? 'old' : 'broken';
      if (up) return 'new';
    } catch (e) {
      // Could not even be shut down: the old program is still running, so we put the files back.
      await runScript(session.ssh, revertScript(session.root, found));
      throw e;
    }
    const back = await runScript(session.ssh, revertScript(session.root, found));
    if (!back.out.includes('COFNIETO')) return 'broken';
    const now = await supervise(session);
    return await comeBack(session, now?.pid ?? null) ? 'old' : 'broken';
  });
  await log(`${result === 'new' ? 'OK' : 'BŁĄD'} update: ${result}`);
  if (result === 'new') return { text: t`DXSpider zaktualizowany i działa. Kopia sprzed zmiany: ${safe.path}.` };
  throw new UserError(result === 'old' ? t('Nowa wersja nie wstała, więc program wrócił do poprzedniej. DXSpider działa.') : t`DXSpider nie wstał. Zaloguj się na serwer i sprawdź go od razu.${old.unit && !old.user ? t` Spróbuj: sudo systemctl reset-failed ${old.unit}; sudo systemctl start ${old.unit}.` : ''} Poprzednia wersja to ${found.from}, kopia ustawień: ${safe.path}.`);
});

export async function command({ command: raw, confirmed }) {
  const c = readCommand(raw);
  if (c.error) throw new UserError(c.error);
  const session = connectedSession();
  const reply = (lines) => ({ command: c.safe, lines: lines.slice(0, 2000).map((l) => hideAnswer(maskCommand(l))), sysop: Boolean(confirmed) });
  let why = t('Ta komenda może coś zmienić.');
  if (c.reading && !confirmed) {
    let lines;
    try { lines = await session.dx.ask(c.text); } catch (e) { throw new UserError(e.message); }
    if (!notAllowed(lines)) return reply(lines);
    why = t('Znak podglądu nie ma do tego uprawnień.');
  }
  return alone(async () => {
    if (!confirmed) return { confirm: t`${why} Wykonać „${c.text}” jako ${session.sysop ?? 'sysop'}?${c.warning} Program nie robi przedtem kopii.` };
    await loginPause();
    const dx = await sysopLogin(session);
    try {
      const lines = await dx.ask(c.text);
      await log(`WYSŁANO komenda ${c.safe}`);
      return reply(lines);
    } catch (e) {
      await log(`BŁĄD komenda ${c.safe}: ${e.message}`);
      throw new UserError(e.message);
    } finally { await dx.close(); }
  });
}

export async function check() {
  const session = connectedSession();
  const [raw, supervised] = await Promise.all([run(session.ssh, checkCommand(session.root)), supervise(session)]);
  const rows = parseServer(raw, { sysop: session.sysop, supervise: supervised });
  if (!rows) throw new UserError(t('Nie udało się sprawdzić serwera.'));
  return { rows };
}
