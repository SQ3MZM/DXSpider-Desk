// Is the node up? The dxcluster.info directory (refreshed once a day) and a live connection attempt.
// We download the whole list, so the site does not learn which callsign we are asking about.
import { t } from '../public/i18n.js';
import { PROMPTS } from '../public/generate.js';
import net from 'node:net';
import { lookup } from 'node:dns/promises';

const listUrl = () => process.env.NODE_LIST_URL || 'https://www.dxcluster.info/telnet/status.php';
const KEEP = 6 * 3600 * 1000;
const HOST = /^[A-Za-z0-9]([A-Za-z0-9.:-]*[A-Za-z0-9])?$/;
let cache = null;
let loading = null;

const plain = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// "ssh address port" is a link over SSH (DXSpider since build 978).
export function parseTarget(text) {
  const [, ssh, rest] = /^\s*(ssh\s+)?(.*)$/is.exec(String(text));
  const [host = '', port] = rest.trim().split(/[\s:]+/);
  const n = Number(port || (ssh ? 22 : 23));
  return HOST.test(host) && Number.isInteger(n) && n > 0 && n < 65536 ? { host, port: n, ...(ssh && { ssh: true }) } : null;
}

export function parseList(html) {
  const nodes = new Map();
  for (const [, state, body] of html.matchAll(/<tr class="(reachable|unreachable)">([\s\S]*?)<\/tr>/g)) {
    const cells = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => plain(m[1]).slice(0, 100));
    if (cells.length >= 4) nodes.set(cells[0].toUpperCase(), { up: state === 'reachable', target: parseTarget(cells[1]), software: cells[2], seen: cells[3] });
  }
  return { nodes, date: /Telnet Status\s*-\s*([^<]{5,40}?UTC)/.exec(plain(html))?.[1] ?? '' };
}

// Several checks at once wait for the same download.
function directory() {
  if (cache && Date.now() - cache.at < KEEP) return cache;
  loading ??= download().finally(() => { loading = null; });
  return loading;
}

async function download() {
  try {
    const res = await fetch(listUrl(), { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'dxcluster-node-check' } });
    const list = parseList(res.ok ? await res.text() : '');
    if (!list.nodes.size) return null;
    cache = { ...list, at: Date.now() };
    return cache;
  } catch { return null; }
}

const LOCAL = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) LOCAL.addSubnet(a, p);
// An address from a web page must not direct the attempt at the home network or at the server itself.
export async function isPublic(host) {
  if (process.env.ALLOW_LOCAL_PROBE) return true;
  try { return (await lookup(host, { all: true })).every((x) => x.family === 4 && !LOCAL.check(x.address, 'ipv4')); } catch { return false; }
}

// Only listens to the greeting and sends nothing. Result: 'login', 'open' (connected, no greeting), 'closed', 'unknown'.
export function listen(open, timeout = 9000, greeting = /login|call|user/i) {
  return new Promise((resolve) => {
    let stream;
    let text = '';
    let over = false;
    const finish = (r) => { if (over) return; over = true; clearTimeout(timer); stream?.destroy(); resolve(r); };
    const timer = setTimeout(() => finish(stream ? 'open' : 'closed'), timeout);
    open((err, s) => {
      if (over) { s?.destroy(); return; }
      if (err) { finish(err.reason === 1 ? 'unknown' : 'closed'); return; }
      stream = s;
      s.on('error', () => finish('open'));
      s.on('close', () => finish('open'));
      s.on('data', (d) => { text += d.toString('latin1'); if (greeting.test(text)) finish('login'); else if (text.length > 20000) finish('open'); });
    });
  });
}

// What the connect script should wait for: the last line of the greeting once the partner has gone quiet. DXSpider compares the text line by line.
export function promptOf(text) {
  const last = text.replace(/[^\x20-\x7e\n]/g, '').trim().split('\n').at(-1).trim().toLowerCase();
  return PROMPTS.find((p) => last.endsWith(p)) ?? '';
}

// Listens to the greeting and sends nothing. Result: { state, prompt }, state as in listen().
export function greeting(open, timeout = 9000, quiet = 1200) {
  return new Promise((resolve) => {
    let stream, still;
    let text = '';
    let over = false;
    const finish = (state) => { if (over) return; over = true; clearTimeout(timer); clearTimeout(still); stream?.destroy(); resolve({ state, prompt: promptOf(text) }); };
    const timer = setTimeout(() => finish(stream ? 'open' : 'closed'), timeout);
    open((err, s) => {
      if (over) { s?.destroy(); return; }
      if (err) { finish(err.reason === 1 ? 'unknown' : 'closed'); return; }
      stream = s;
      s.on('error', () => finish('open'));
      s.on('close', () => finish('open'));
      s.on('data', (d) => {
        text = (text + d.toString('latin1')).slice(-4000);
        clearTimeout(still);
        if (promptOf(text)) still = setTimeout(() => finish('login'), quiet);
      });
    });
  });
}

// The answer seen from the server matters most, because the link will start there. Without it, this computer is enough.
export async function askPrompt(ssh, target) {
  const [server, here] = await Promise.all([ssh ? greeting(fromServer(ssh, target)) : null, greeting(fromHere(target))]);
  const best = server?.prompt ? server : here.prompt ? here : null;
  return { prompt: best?.prompt ?? '', answers: [server, here].some((x) => x && (x.state === 'login' || x.state === 'open')) };
}

const fromHere = ({ host, port }) => (done) => {
  const s = net.connect(port, host);
  let ready = false;
  s.on('connect', () => { ready = true; done(null, s); });
  s.on('error', (e) => { if (!ready) done(e); });
};
const fromServer = (ssh, { host, port }) => (done) => { ssh.forwardOut('127.0.0.1', 0, host, port, done); };

export async function online({ call, linked, script, route, ssh }) {
  const list = await directory();
  const entry = list?.nodes.get(call);
  const mine = parseTarget(script);
  const show = (t) => `${t.host}:${t.port}`;
  // The directory knows only the Telnet port, so for SSH we compare the address alone.
  const same = mine && entry?.target && (mine.ssh ? mine.host.toLowerCase() === entry.target.host.toLowerCase() : show(mine).toLowerCase() === show(entry.target).toLowerCase());
  const probe = async (t) => {
    const greeting = t.ssh ? /^SSH-2/ : undefined;
    const [server, here] = await Promise.all([listen(fromServer(ssh, t), 9000, greeting), listen(fromHere(t), 9000, greeting)]);
    return { server, here, any: [server, here].some((x) => x === 'login' || x === 'open') };
  };
  const other = !same && entry?.target && await isPublic(entry.target.host) ? entry.target : null;
  const [p, q] = await Promise.all([mine && probe(mine), other && probe(other)]);
  const up = (x) => x === 'login' || x === 'open';

  const findings = [];
  const works = linked || route || p?.any || q?.any;
  if (linked) findings.push(t`${call} działa: jest teraz połączony z Twoim nodem.`);
  else if (works) findings.push(t`${call} działa.`);
  else if (entry && !entry.up) findings.push(t`${call} najpewniej nie działa. Nie odpowiada teraz ani w codziennym teście katalogu.`);
  else if (p || q) findings.push(t`${call} teraz nie odpowiada pod znanym adresem.`);
  else findings.push(t`Nie wiem, czy ${call} działa: nie mam jego adresu.`);

  if (!linked && route) findings.push(t`Widać go w sieci clustrów, przez: ${route}.`);
  if (p) {
    if (up(p.server)) findings.push(t`Adres z Twojego skryptu (${show(mine)}) odpowiada z Twojego serwera${p.server === 'login' ? mine.ssh ? t(' i ma włączone SSH') : t(' i prosi o zalogowanie') : mine.ssh ? t(', ale to nie jest SSH') : t(', ale nie pokazał prośby o login')}.${linked ? '' : t(' Przyczyny szukaj w haśle, znaku albo skrypcie.')}`);
    else if (up(p.here)) findings.push(p.server === 'unknown'
      ? t`Adres z Twojego skryptu (${show(mine)}) odpowiada z tego komputera. Z serwera nie mogłem sprawdzić, bo zabrania przekierowań.`
      : t`Adres z Twojego skryptu (${show(mine)}) odpowiada z tego komputera, ale nie z Twojego serwera. Możliwa zapora albo blokada adresu IP serwera u partnera.`);
    else findings.push(t`Adres z Twojego skryptu (${show(mine)}) nie odpowiada${p.server === 'unknown' ? t(' z tego komputera') : t(' ani z Twojego serwera, ani z tego komputera')}.`);
  } else if (!linked) findings.push(t('Na Twoim serwerze nie ma skryptu z adresem tego noda, czyli to on powinien łączyć się do Ciebie.'));
  if (other && mine) findings.push(t`W katalogu ma inny adres niż w Twoim skrypcie: ${show(other)}${q.any ? t(' i ten odpowiada') : t(', ale też nie odpowiada')}.${q.any && !p.any ? t(' Pewnie zmienił adres. Potwierdź to z jego operatorem, zanim poprawisz skrypt.') : ''}`);
  else if (other) findings.push(t`Adres z katalogu (${show(other)}) ${q.any ? t('odpowiada') : t('nie odpowiada')}.`);

  if (!list) findings.push(t('Nie udało się pobrać katalogu dxcluster.info.'));
  else if (entry) findings.push(t`Katalog dxcluster.info${list.date ? ` (${list.date})` : ''}: ${entry.up ? t('odpowiada') : t('nie odpowiada')}, ostatnio widziany ${entry.seen}, ${entry.software}.`);
  else findings.push(t('Nie ma go w katalogu dxcluster.info. Nie każdy node jest tam zgłoszony, więc to o niczym nie przesądza.'));
  const here = p && (up(p.server) || (p.server === 'unknown' && up(p.here)));
  let state = 'unknown';
  if (linked) state = 'linked';
  else if (here || (!p && works)) state = 'up';
  else if (p && q?.any) state = 'moved';
  else if (p?.any) state = 'blocked';
  else if (route) state = 'address';
  else if (p || q || (entry && !entry.up)) state = 'down';
  return { call, state, works: Boolean(works), findings };
}
