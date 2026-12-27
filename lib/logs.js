// Connection diagnosis from the DXSpider logs. They hold passwords in plain text, so we mask them before showing anything.
import { locale, t } from '../public/i18n.js';
const LINE = /^(\d{9,10})\^(.*)$/;
const CALL_ONLY = /^\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-\d{1,2})?$/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// call and root must be checked beforehand: they go into the command.
export function logCommand(root, call) {
  const word = `(^|[^A-Z0-9])${call}([^A-Z0-9-]|$)`;
  return `cd ${root}/local_data && { ls -t debug/*/*.dat 2>/dev/null | head -n 2 | sort | xargs -r grep -ahiE '${word}|[(]connect[)]' | grep -avE '\\^RING:|\\^[(](chan|cron|rbn)[)]|PC92' | tail -n 8000; echo '=====LOG'; ls -t log/*/*.dat 2>/dev/null | head -n 2 | sort | xargs -r grep -ahiE '${word}' | tail -n 300; echo '=====FILES'; ls debug/*/*.dat 2>/dev/null | wc -l; }`;
}

export const maskCommand = (t) => t
  .replace(/(\bs\w*\/pass?\w*\s+)(?:.+?)(' by |$)/gi, '$1***$2')
  .replace(/(sending: ")([^"]*)(")/g, (all, a, sent, b) => (CALL_ONLY.test(sent) ? all : `${a}***${b}`));

// Connection numbers repeat after a node restart, so every CONNECT or accept starts a new attempt.
function attempts(rows, call) {
  const open = new Map();
  const mine = [];
  let lastOut = null;
  const claim = (a) => { if (a && !a.mine) { a.mine = true; mine.push(a); } };
  for (const row of rows) {
    let m;
    if ((m = /\(connect\) CONNECT (\d+) sort: (\w+) command: (.*)$/.exec(row.text))) {
      lastOut = { out: true, time: row.time, target: m[3].trim(), rows: [row] };
      open.set(m[1], lastOut);
    } else if ((m = /\(connect\) \w+ accept (\d+):\S* from (\S+)$/.exec(row.text))) {
      open.set(m[1], { out: false, time: row.time, target: m[2], rows: [row] });
    } else if ((m = /\(connect\) (?:\*+)?(?:ExtMsg )?connect(?:ed)? (\d+)[: ](.*)$/i.exec(row.text))) {
      const a = open.get(m[1]);
      if (!a) continue;
      const body = m[2].trim();
      if (/^timeout set/.test(body)) continue;
      if (/ExtMsg connected/.test(row.text)) a.tcp = true;
      if (/Failed to/.test(row.text)) a.failed = true;
      if (/timed out after/.test(body)) a.timedOut = true;
      const exp = /^expecting: "(.*?)" received: "(.*)"$/.exec(body);
      if (exp) { [, a.waiting, a.heard] = exp; }
      const got = /^got: "(.*?)" sending: "(.*)"$/.exec(body);
      if (got) { a.waiting = null; if (/pass/i.test(got[1])) a.sentPassword = true; else a.sentLogin = true; }
      let text = row.text;
      if (!a.out) {
        if (a.askedPassword && !/password:\s*$/i.test(body)) { text = text.replace(/(connect \d+: ).*$/, '$1***'); a.askedPassword = false; a.sentPassword = true; }
        else if (/password:\s*$/i.test(body)) a.askedPassword = true;
        else if (body.toUpperCase() === call) claim(a);
      }
      a.rows.push({ ...row, text });
    } else if (lastOut && (m = /CMD: '(?:\S*\s)?connect (\S+?)\s*' by/i.exec(row.text)) && m[1].toUpperCase() === call && row.time - lastOut.time <= 2) {
      claim(lastOut);
      lastOut = null;
    }
  }
  return mine;
}

// Links over SSH (DXSpider since build 978) have their own log entries, with the reason stated directly.
function sshAttempts(rows, call) {
  const mine = [];
  const line = new RegExp(`^(?:\\(\\*\\) )?DXSSH outgoing ${esc(call)} (to|connected|failed:|setup rejected:) ?(.*)$`, 'i');
  for (const row of rows) {
    const m = line.exec(row.text);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    if (kind === 'to' || kind === 'setup rejected:') mine.push({ time: row.time, target: kind === 'to' ? m[2] : '', reason: kind === 'to' ? '' : m[2] });
    else if (mine.length) Object.assign(mine.at(-1), kind === 'failed:' ? { reason: m[2] } : { ok: true });
  }
  return mine;
}
function sshReason(reason) {
  switch (reason) {
    case 'tcp_failed': case 'setup_timeout': return ['address', t('brak połączenia. Sprawdź adres i port oraz czy partner ma włączone SSH.')];
    case 'key_denied': return ['rejected', t('partner odrzucił klucz. Musi u siebie dodać klucz Twojego noda: set/sshkey ze znakiem Twojego noda. Twój klucz pokaże komenda show/sshnodekey.')];
    case 'password_denied': return ['rejected', t('partner odrzucił hasło. Sprawdź hasło i znak Twojego noda u partnera.')];
    case 'admission_denied': return ['rejected', t('logowanie się udało, ale DXSpider nie dopuścił linku. Sprawdź, czy ten znak nie jest zablokowany albo już połączony.')];
    case 'host_key_changed': case 'host_key_other': return ['hostkey', t('partner ma inny odcisk SSH niż zapamiętany. Mógł przeinstalować serwer, ale ktoś może się też podszywać. Potwierdź nowy odcisk z operatorem inną drogą.')];
    case 'host_key_store_error': case 'host_key_not_trusted': return ['local', t('Twój node nie mógł sprawdzić albo zapisać odcisku partnera. Zajrzyj do katalogu local_data/ssh.')];
    case 'transport disabled': return ['local', t('na Twoim nodzie nie jest włączone SSH. Jest potrzebne także przy łączeniu się do kogoś: dodaj wpis SSH w local/Listeners.pm.')];
    case 'outgoing requires a configured node': return ['local', t('ten znak nie jest w Twojej bazie nodem albo jest zablokowany.')];
    case 'node already connected': return ['', t('partner był już połączony.')];
    case 'key_unusable': return ['local', t('klucz Twojego noda nie nadaje się do użycia. Sprawdź go komendą show/sshnodekey.')];
    case 'ssh_failed': return ['address', t('nie udało się dogadać przez SSH. Sprawdź, czy pod tym portem partner naprawdę ma SSH.')];
    default: return /_|^setup failed$/.test(reason) ? ['local', t`SSH na Twoim nodzie zgłosiło błąd: ${reason}.`] : ['script', t`DXSpider odrzucił skrypt połączenia: ${reason}.`];
  }
}

const parse = (text) => text.split('\n').flatMap((l) => { const m = LINE.exec(l.trim()); // RING is a repeat of older entries, appended for example when the node shuts down.
  return m && !m[2].startsWith('RING:') ? [{ time: Number(m[1]), text: m[2] }] : []; });
const when = (t) => new Date(t * 1000).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function analyse(raw, call, link) {
  const [debugText, rest = ''] = raw.split('=====LOG');
  const [logText, files = ''] = rest.split('=====FILES');
  if (!(Number(files.trim()) > 0)) return null;
  const debug = parse(debugText);
  const events = parse(logText);
  const tries = attempts(debug, call);
  const word = new RegExp(`(^|[^A-Z0-9])${esc(call)}([^A-Z0-9-]|$)`, 'i');
  const direct = debug.filter((r) => !r.text.startsWith('(connect)') && word.test(r.text));

  const ups = events.filter((e) => /\bconnected from\b/.test(e.text));
  const downs = events.filter((e) => /\bdisconnected\b/i.test(e.text));
  const findings = [];
  if (link) findings.push(t`${call} jest teraz połączony (od ${link.since}).`);

  let cause = '';
  const ssh = sshAttempts(debug, call);
  const last = tries.at(-1);
  const lastSsh = ssh.at(-1);
  if (lastSsh && !link && !(last?.time > lastSsh.time)) {
    if (lastSsh.reason) {
      const [why, text] = sshReason(lastSsh.reason);
      cause = why;
      findings.push(t`Ostatnia próba przez SSH (${when(lastSsh.time)}): ${text}`);
    }
    if (ssh.length > 1) findings.push(t`Prób połączenia w sprawdzonych logach: ${ssh.length}.`);
  } else if (last && !link) {
    const at = when(last.time);
    const up = ups.find((e) => e.time >= last.time - 1 && e.time <= last.time + 90);
    const down = up && downs.find((e) => e.time >= up.time);
    if (last.out && !last.tcp && !up) {
      cause = 'address';
      findings.push(t`Ostatnia próba (${at}): brak połączenia z ${last.target}. Sprawdź adres i port oraz czy node partnera działa.`, t('Wpis „Connected” w logu oznacza tylko, że DXSpider zaczął łączenie.'));
    } else if (last.out && !last.sentLogin && !up) {
      cause = 'script';
      findings.push(t`Ostatnia próba (${at}): partner odpowiedział, ale skrypt nie doczekał się oczekiwanego tekstu${last.waiting ? ` „${last.waiting}”` : ''}.${last.heard ? t` Partner wysłał: „${last.heard.slice(0, 80)}”.` : ''} Popraw skrypt połączenia.`);
    } else if (last.out && (!up || (down && down.time - up.time <= 15))) {
      cause = 'rejected';
      findings.push(last.sentPassword
        ? t`Ostatnia próba (${at}): zalogowanie wysłane, ale partner zaraz rozłączył. Najpewniej nie zgadza się hasło albo znak Twojego noda u partnera.`
        : t`Ostatnia próba (${at}): znak wysłany, ale partner zaraz rozłączył. Skrypt nie wysłał hasła; partner może go wymagać albo nie mieć dodanego Twojego noda.`);
    } else if (!last.out && !up) {
      findings.push(t`Ostatnia próba (${at}): ${call} łączył się z ${last.target}, ale nie został wpuszczony.${last.sentPassword ? t(' Najpewniej podał złe hasło.') : ''}`);
    }
    if (tries.length > 1) findings.push(t`Prób połączenia w sprawdzonych logach: ${tries.length}.`);
  }
  const lastDown = downs.at(-1);
  const upBefore = lastDown && ups.filter((e) => e.time <= lastDown.time).at(-1);
  if (!link && upBefore && lastDown.time - upBefore.time > 15) findings.push(t`Ostatnie dłuższe połączenie: od ${when(upBefore.time)} do ${when(lastDown.time)}.`);

  const notes = [[/locked out/i, t('jest zablokowany (lockout)')], [/badnode/i, t('jest na liście badnode')], [/badspotter/i, t('jest na liście badspotter')], [/nextlogin/i, t('był wstrzymany za zbyt częste logowanie')],
    [/too many connections/i, t('miał za dużo połączeń naraz')], [/already connected|conother/i, t('był już połączony, gdy przyszło drugie połączenie')]];
  for (const [re, say] of notes) { const hit = direct.filter((r) => re.test(r.text)).at(-1); if (hit) findings.push(`${call} ${say} (${when(hit.time)}).`); }

  const entries = [...tries.flatMap((t) => t.rows), ...direct, ...events].sort((a, b) => a.time - b.time).slice(-200).map((r) => `${when(r.time)}  ${maskCommand(r.text)}`);
  if (!findings.length) findings.push(entries.length ? t('Nie widzę w logach typowej przyczyny problemu. Zajrzyj do wpisów poniżej.') : t`W najnowszych logach nie ma nic o ${call}. Jeśli to Ty masz się łączyć, sprawdź, czy jest skrypt połączenia i wpis w crontabie.`);
  return { call, cause, findings, entries };
}
