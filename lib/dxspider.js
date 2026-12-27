// Rozmowa z DXSpiderem tym samym lokalnym portem, którego używa console.pl.
import { t } from '../public/i18n.js';
import { once } from 'node:events';

// Stałe komendy podglądu. Zmiany wysyła tylko run(), z listy w lib/execute.js. set/page dotyczy tylko widoku znaku, którym się logujemy.
const COMMANDS = { links: 'links', noPaging: 'set/page 0' };

const encode = (text) => [...Buffer.from(text)].map((b) => (b < 0x20 || b > 0x7e || b === 0x25 ? `%${b.toString(16).toUpperCase().padStart(2, '0')}` : String.fromCharCode(b))).join('');
const decode = (text) => Buffer.from(text.replace(/%([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString();

const TYPES = { DXSP: 'DXSpider', 'CLX ': 'CLX', DXNT: 'DXNet', 'AR-C': 'AR-Cluster', AK1A: 'AK1A', 'RBN ': 'RBN', CCCL: 'CC Cluster', 'WEB ': 'Web' };
const ROW = /^\s*([A-Z0-9/#-]+) (DXSP|CLX |DXNT|AR-C|AK1A|RBN |CCCL|WEB ) *(\d+-\w{3}-\d{4} \d{4}Z)((?:\s*\d+[ydhms])*)\s*(\d+\.\d\d)?(.*)$/;

export function parseLinks(lines) {
  return lines.flatMap((line) => {
    const m = ROW.exec(line);
    if (!m) return [];
    const last = m[6].trim().split(/\s+/).at(-1);
    return [{ call: m[1], type: TYPES[m[2]], since: m[3], uptime: m[4].trim().replace(/\s+/g, ' '),
      rtt: m[5] ? Number(m[5]) : null, address: /[.:]|^local$|^ax25$/.test(last) ? last : '' }];
  });
}

const PROMPT = /dxspider\s*>\s*$/;
const BROADCAST = /^(DX de |To \S+ de |WCY de |WWV de |WX de )/;
const clean = (lines) => lines.filter((l) => l.trim() && !BROADCAST.test(l));

export class DxConsole {
  #last = Promise.resolve();

  constructor(stream, call) {
    this.stream = stream;
    this.call = call;
    this.lines = [];
    this.error = null;
    this.closed = false;
    this.rest = '';
    stream.on('data', (d) => this.#data(d));
    stream.on('error', (e) => { this.error ??= e; });
    stream.on('close', () => { this.closed = true; this.error ??= new Error(t('DXSpider zakończył połączenie.')); });
  }

  #data(chunk) {
    const parts = (this.rest + chunk.toString('latin1')).split('\n');
    this.rest = parts.pop();
    for (const part of parts) {
      const m = /^(\w)([^|]*)\|(.*)$/.exec(decode(part.replace(/\r$/, '')));
      if (!m) continue;
      const text = m[3];
      if (/^PC\d\d\^/.test(text)) this.#fail(t`Znak ${this.call} jest w DXSpiderze nodem. Wybierz inny znak do podglądu.`);
      else if (/^Another session .*\(Y\/N\)/.test(text)) this.#fail(t`Znak ${this.call} jest już zalogowany. Tamta sesja zostaje bez zmian.`, 'BUSY');
      else this.lines.push(text);
    }
    if (this.lines.length > 5000) this.lines.splice(0, 2500);
  }

  #fail(message, code) { this.error ??= Object.assign(new Error(message), { code }); this.stream.destroy(); }

  // Komendy idą po kolei, żeby odpowiedzi się nie pomieszały.
  #turn(job) {
    const next = this.#last.then(job);
    this.#last = next.catch(() => {});
    return next;
  }

  #send(kind, text) { this.stream.write(`${kind}${this.call}|${encode(text)}\n`); }

  // Czeka na wiersz pasujący do wzorca, a potem na chwilę ciszy: inne wiadomości z clustra mogą się wplatać.
  async #collect(pattern, timeout, quiet) {
    const end = Date.now() + timeout;
    let size = -1;
    let since = Date.now();
    while (Date.now() < end) {
      if (this.error) throw this.error;
      if (this.lines.length !== size) { size = this.lines.length; since = Date.now(); }
      const at = this.lines.findIndex((l) => pattern.test(l));
      if (at >= 0 && (Date.now() - since >= quiet || this.lines.slice(at + 1).some((l) => /dxspider\s*>\s*$/.test(l)))) return this.lines.slice(at);
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error(this.lines.length ? t('DXSpider nie odpowiedział w oczekiwany sposób.') : t('DXSpider nie odpowiada.'));
  }

  async login() {
    // page=: po tym nowy DXSpider (od 21.12.2026) poznaje konsolę na serwerze i zostawia sysopowi jego prawa.
    this.#send('A', 'local width=132 page=0');
    try {
      await this.#collect(/dxspider\s*>\s*$|^Capabilities:/, 10000, 700);
    } catch (e) {
      const last = this.lines.at(-1);
      const ban = /not allowed to login for another (\d+) sec/.exec(last ?? '');
      if (ban) throw Object.assign(new Error(t`DXSpider wstrzymał logowanie ${this.call} na ${ban[1]} s, bo logował się zbyt często.`, { cause: e }), { code: 'REFUSED', seconds: Number(ban[1]) });
      if (this.closed && last) throw new Error(t`DXSpider odmówił: ${last.slice(0, 200)}`, { cause: e });
      // Po zbyt częstych logowaniach DXSpider rozłącza bez słowa wyjaśnienia.
      if (this.closed && !e.code) throw Object.assign(new Error(t('DXSpider rozłączył od razu, bez komunikatu. Zwykle to blokada po zbyt częstym logowaniu. Odczekaj 2 minuty i spróbuj raz.'), { cause: e }), { code: 'REFUSED' });
      throw e;
    }
    this.lines = [];
    await this.run(COMMANDS.noPaging);
    this.lines = [];
  }

  links() {
    return this.#turn(async () => {
      this.lines = [];
      this.#send('I', COMMANDS.links);
      return parseLinks(await this.#collect(/^\s+Callsign Type Started/, 10000, 700));
    });
  }

  // Czy znak jest w bazie noda (użytkownik albo node)?
  exists(call) {
    return this.#turn(async () => {
      this.lines = [];
      this.#send('I', `show/station ${call}`);
      const yes = new RegExp(`^[^:*]{1,20}: ${call}( |$)`);
      const no = new RegExp(`^\\*\\*\\*.*\\b${call}\\b.*\\*\\*\\*`);
      const [line] = await this.#collect(new RegExp(`${yes.source}|${no.source}`), 8000, 200);
      return yes.test(line);
    });
  }

  // Wysyła jedną komendę i zwraca odpowiedź bez spotów i ogłoszeń, które mogły się wpleść.
  run(command) { return this.#turn(() => this.#run(command)); }

  // Jak run, ale czeka jeszcze chwilę: część komend dosyła odpowiedź już po znaku zachęty.
  ask(command) {
    return this.#turn(async () => {
      await this.#run(command);
      await new Promise((r) => setTimeout(r, 1500));
      return clean(this.lines).filter((l) => !PROMPT.test(l));
    });
  }

  async #run(command) {
    this.lines = [];
    this.#send('I', command);
    const end = Date.now() + 10000;
    let size = 0;
    let since = Date.now();
    while (Date.now() < end) {
      if (this.error) throw this.error;
      const at = this.lines.findIndex((l) => PROMPT.test(l));
      if (at >= 0) return clean(this.lines.slice(0, at));
      // Operator może mieć własny znak zachęty: wtedy wystarczy odpowiedź i chwila ciszy.
      if (this.lines.length !== size) { size = this.lines.length; since = Date.now(); }
      if (Date.now() - since > 1500 && clean(this.lines).length) return clean(this.lines);
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error(t('DXSpider nie potwierdził komendy. Sprawdź jej skutek na serwerze.'));
  }

  // Wiadomość: komenda send, temat, treść, /EX. Treść musi być już oczyszczona (lib/mail.js).
  mail(to, subject, body) {
    return this.#turn(async () => {
      this.lines = [];
      this.#send('I', `send private ${to}`);
      await this.#collect(/^Enter Subject/, 8000, 0);
      for (const l of [subject, ...body, '/EX']) this.#send('I', l);
      return this.#collect(/^Message no \d+ saved/, 10000, 200);
    });
  }

  async close() {
    if (this.closed || this.stream.destroyed) return;
    this.stream.end();
    await Promise.race([once(this.stream, 'close').catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
    this.stream.destroy();
  }
}
