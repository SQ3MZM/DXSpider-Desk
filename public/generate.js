// Syntax follows the DXSpider source (mojo branch, 1.57). No DOM, also used in tests.

import { language, t } from './i18n.js';

// The type only tells your own DXSpider how to talk to the partner. CLX gets remote commands as PC84/85 instead of PC34/35,
// and CLX and DXNet, unlike AK1A, also get WCY reports.
export const NODE_TYPES = {
  spider: ['DXSpider', 'set/spider'],
  ccluster: ['CC Cluster', 'set/ccluster'],
  arcluster: ['AR-Cluster', 'set/arcluster'],
  clx: ['CLX', 'set/clx'],
  dxnet: ['DXNet', 'set/dxnet'],
  get ak1a() { return [t('AK1A / inny'), 'set/node']; },
};

const CALL = /^\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-[1-9]\d?)?$/;
const HOST = /^[A-Za-z0-9]([A-Za-z0-9.:-]*[A-Za-z0-9])?$/;
const PASSWORD = /^[A-Za-z0-9._-]{6,32}$/;
const LOCATOR = /^[A-R]{2}\d\d([A-X]{2})?$/;
const SSH_KEY = /^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)) AAAA[A-Za-z0-9+/]{40,300}={0,3}$/;
const ROOT = /^\/[A-Za-z0-9._\/-]+$/;

// What a node may ask at login. The connect script waits for exactly this text, so no foreign text from the network gets in here.
// DXNet writes it with a space: "Callsign :".
export const PROMPTS = ['login', 'callsign', 'call', 'sign', 'username', 'user'].flatMap((x) => [`${x}:`, `${x} :`]);

// How we connect to the node. DXSpider supports SSH since build 978, needed on both sides.
export const LINKS = {
  telnet: 'Telnet',
  get sshKey() { return t('SSH, logowanie kluczem'); },
  get sshPassword() { return t('SSH, logowanie hasłem'); },
};

export const ascii = (s) => s.replace(/ł/g, 'l').replace(/Ł/g, 'L')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function makePassword(length = 8) {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  while (out.length < length) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 256 - (256 % abc.length)) out += abc[b % abc.length];
  }
  return out;
}

function reader(input) {
  const errors = {};
  const raw = (k) => String(input[k] ?? '').trim();
  const check = (k, v, re, msg, required) => {
    if (!v) { if (required) errors[k] = t('To pole jest wymagane'); }
    else if (!re.test(v)) errors[k] = msg;
    return v;
  };
  return {
    errors,
    call: (k, required = true) => check(k, raw(k).toUpperCase(), CALL, t('To nie wygląda na znak, np. SP1ABC albo SR1ABC-2'), required),
    host: (k, required) => check(k, raw(k), HOST, t('Sam adres, bez http:// i bez spacji'), required),
    password: (k, required) => check(k, raw(k), PASSWORD, t('6–32 znaki: litery bez ogonków, cyfry, . _ -'), required),
    locator: (k) => check(k, raw(k).toUpperCase(), LOCATOR, t('Lokator, np. KO00 albo KO00AA'), false),
    root: (k) => check(k, raw(k).replace(/\/+$/, ''), ROOT, t('Pełna ścieżka, np. /spider'), true),
    // Without the comment at the end of the line, because it is usually someone's login and computer name.
    key: (k, required) => check(k, raw(k).split(/\s+/).slice(0, 2).join(' '), SSH_KEY, t('Cały klucz publiczny w jednym wierszu, np. ssh-ed25519 AAAA…'), required),
    text: (k) => check(k, ascii(raw(k)), /^[^\x00-\x1f\x7f-\uffff{};%]{1,60}$/, t('Do 60 znaków, bez { } ; %'), false),
    port: (k, required) => {
      const v = check(k, raw(k), /^\d{1,5}$/, t('Port to liczba 1–65535'), required);
      if (v && !errors[k] && (+v < 1 || +v > 65535)) errors[k] = t('Port to liczba 1–65535');
      return v;
    },
  };
}

const done = (errors, blocks) => (Object.keys(errors).length ? { errors, blocks: [] } : { errors, blocks: blocks() });
const lines = (...a) => a.flat().filter((x) => x !== false && x !== '' && x != null).join('\n');

// Password of the account on MY node: none = no change, set = I am setting it now, existing = someone else has already set it.
function accountPassword(r, input) {
  const mode = input.pwMode || 'none';
  if (!['none', 'set', 'existing'].includes(mode)) r.errors.pwMode = t('Wybierz z listy');
  return { password: mode === 'set' ? r.password('password', true) : '', existing: mode === 'existing' };
}

export function newUser(input) {
  const r = reader(input);
  const call = r.call('call');
  const name = r.text('name');
  const qth = r.text('qth');
  const locator = r.locator('locator');
  const { password, existing } = accountPassword(r, input);
  const myNode = r.call('myNode');
  const myHost = r.host('myHost', true);
  const myPort = r.port('myPort', true);
  return done(r.errors, () => [
    {
      run: 'console',
      title: t('Konsola DXSpidera'),
      where: t('Wklej w console.pl, z poziomem 9. Użytkownik nie może być w tej chwili połączony.'),
      text: lines(
        `create/user ${call}`,
        name && `spoof ${call} set/name ${name}`,
        qth && `spoof ${call} set/qth ${qth}`,
        locator && `spoof ${call} set/qra ${locator}`,
        input.register && `set/register ${call}`,
        password && `set/password ${call} ${password}`,
        `show/station ${call}`,
      ),
    },
    {
      title: t('Wiadomość do użytkownika'),
      where: t('Do wysłania mailem lub komunikatorem.'),
      text: lines(
        t`Cześć${name ? ` ${String(input.name).trim()}` : ''}!`,
        t`Twoje konto na DX clusterze ${myNode} jest gotowe.`,
        t`Adres: ${myHost}`,
        `Port: ${myPort} (telnet)`,
        `Login: ${call}`,
        password && t`Hasło: ${password}`,
        existing && t('Hasło: bez zmian, to które już masz'),
        (password || existing) && t('Hasło zmienisz po zalogowaniu komendą: set/password'),
        '73!',
      ),
    },
  ]);
}

function connectScript(host, port, login, password, link = 'telnet', prompt = 'login:') {
  return lines('timeout 60', `connect ${link === 'telnet' ? 'telnet' : 'ssh'} ${host} ${port}`, `'${prompt}' '${login}'`,
    link === 'sshKey' ? 'auth key' : password && `'password:' '${password}'`);
}

function linkType(r, input) {
  const link = input.link || 'telnet';
  if (!Object.hasOwn(LINKS, link)) r.errors.link = t('Wybierz z listy');
  return link;
}

// Before an SSH link: is SSH enabled on my node, and is the partner's server key the one given by its operator.
// Without a saved key DXSpider would trust any server on the first connection.
function trustScript(root, host, port, key) {
  const file = `${root}/local_data/ssh/known_hosts`;
  const id = Number(port) === 22 ? host.toLowerCase() : `[${host.toLowerCase()}]:${port}`;
  return script(
    `grep -qiE '^[^#]*["'\\'']SSH["'\\'']' ${root}/local/Listeners.pm && [ -f ${file} ] || ${fail(t('Na Twoim nodzie nie jest włączone SSH. Jest potrzebne także przy łączeniu się do kogoś. Jak je włączyć, piszemy w Pomocy.'))}`,
    ...(key ? [
      `wpis='${id} ${key}'`,
      `stary="$(awk -v id='${id}' '$1 == id' ${file})"`,
      `if [ -z "$stary" ]; then [ -z "$(tail -c1 ${file})" ] || echo >> ${file}; printf '%s\\n' "$wpis" >> ${file}; ${t("echo 'Zapisano klucz serwera partnera.'")}`,
      `elif printf '%s\\n' "$stary" | grep -qxF "$wpis"; then ${t("echo 'Ten klucz serwera partnera był już zapisany.'")}`,
      `else ${fail(t('Dla tego adresu zapisany jest inny klucz serwera. Partner mógł przeinstalować serwer, ale ktoś może się też podszywać. Potwierdź odcisk z operatorem. Nic nie zmieniłem.'))}; fi`,
    ] : [t("echo 'SSH jest włączone. Klucz serwera partnera zapisze się przy pierwszym połączeniu, bez sprawdzenia.'")]));
}

const script = (...a) => lines('(', 'set -e', ...a, ')'); // in parentheses, so that "exit" does not close the SSH session when pasted by hand
const fail = (text) => `{ echo '${text}'; exit 1; }`;

export function newNode(input) {
  const r = reader(input);
  const call = r.call('call');
  const outgoing = input.direction !== 'incoming';
  const host = r.host('host', outgoing);
  const port = r.port('port', outgoing);
  const { password, existing } = accountPassword(r, input);
  const link = linkType(r, input);
  const ssh = link !== 'telnet';
  const theirPassword = outgoing && link !== 'sshKey' ? r.password('theirPassword', link === 'sshPassword') : '';
  const theirHostKey = outgoing && ssh ? r.key('theirHostKey', false) : '';
  const theirKey = !outgoing && link === 'sshKey' ? r.key('theirKey', true) : '';
  const myKey = outgoing && link === 'sshKey' ? r.key('myKey', false) : '';
  const prompt = !ssh && PROMPTS.includes(input.prompt) ? input.prompt : 'login:';
  const myNode = r.call('myNode');
  const myHost = r.host('myHost', !outgoing);
  const myPort = r.port(ssh ? 'mySshPort' : 'myPort', !outgoing);
  const root = r.root('root');
  const type = Object.hasOwn(NODE_TYPES, input.type) ? NODE_TYPES[input.type] : null;
  if (!type) r.errors.type = t('Wybierz typ noda');
  if (ssh && input.type !== 'spider') r.errors.link = t('Przez SSH łączą się tylko nody DXSpider');
  if (call && call === myNode) r.errors.call = t('To jest znak Twojego własnego noda');

  return done(r.errors, () => {
    const file = `${root}/connect/${call.toLowerCase()}`;
    const cron = `${root}/local_cmd/crontab`;
    const job = `0,10,20,30,40,50 * * * * start_connect('${call}') unless connected('${call}')`;
    const blocks = [...(ssh && outgoing ? [{
      run: 'ssh',
      title: t('Najpierw: SSH i klucz serwera partnera'),
      where: t('Wklej w SSH jako użytkownik, na którym działa DXSpider.'),
      text: trustScript(root, host, port, theirHostKey),
    }] : []), {
      run: 'console',
      title: outgoing ? t('1. Konsola DXSpidera') : t('Konsola DXSpidera'),
      where: t('Wklej w console.pl, z poziomem 9. Node nie może być w tej chwili połączony.'),
      text: lines(
        `${type[1]} ${call}`,
        input.register && `set/register ${call}`,
        password && `set/password ${call} ${password}`,
        theirKey && `set/sshkey ${call} ${theirKey}`,
        `show/node ${call}`,
      ),
    }];
    if (outgoing) {
      blocks.push({
        run: 'ssh',
        title: t('2. Skrypt połączenia'),
        where: t('Wklej w SSH jako użytkownik, na którym działa DXSpider. Istniejący plik dostanie kopię .bak.'),
        text: lines(
          // From the very start only the owner can read the file with the password.
          `if [ -e ${file} ]; then cp -p ${file} ${file}.bak; else ( umask 077; : > ${file} ); fi`,
          `cat > ${file} <<'KONIEC'`,
          connectScript(host, port, myNode, theirPassword, link, prompt),
          'KONIEC',
          `chown --reference=${root}/connect ${file} 2>/dev/null || true`,
          `chmod 640 ${file}`,
        ),
      }, {
        run: 'ssh',
        title: t('3. Automatyczne łączenie co 10 minut'),
        where: t('Wklej w SSH. Wpis nie zostanie dodany drugi raz.'),
        text: lines(
          `wpis="$(mktemp)"`,
          `cat > "$wpis" <<'KONIEC'`, job, 'KONIEC',
          `[ -s ${cron} ] && [ -n "$(tail -c1 ${cron})" ] && echo >> ${cron}`,
          `grep -qxFf "$wpis" ${cron} 2>/dev/null || cat "$wpis" >> ${cron}`,
          'rm -f "$wpis"',
        ),
      }, {
        run: 'console',
        title: t('4. Pierwsze połączenie'),
        where: t('Wklej w console.pl. Po kilkunastu sekundach komenda links pokaże, czy node się połączył.'),
        text: `connect ${call}`,
      });
    }
    blocks.push({
      title: t('Wiadomość do drugiego sysopa'),
      where: t('Po angielsku, do wysłania mailem.'),
      text: outgoing ? lines(
        'Hello,',
        `My node ${myNode} is ready to connect to ${call} at ${host} port ${port}${ssh ? ' over SSH (DXSpider build 978 or newer)' : ''}.`,
        `Please add ${myNode} as a DXSpider node on your side (on DXSpider: set/spider ${myNode}).`,
        link === 'sshKey' ? ['I will log in with the SSH key of my node. Please register it in your DXSpider console, on one line:', `set/sshkey ${myNode} ${myKey || 'MY_NODE_KEY'}`]
          : theirPassword ? 'I will log in with the password you gave me.' : 'If you require a password, please send it to me.',
        ssh && !theirHostKey && 'Please also send me the host key fingerprint of your node: ssh-keygen -lf /spider/local_data/ssh/ssh_host_ed25519_key.pub',
        password && `If your node ever connects to mine, log in as ${call} with password: ${password}`,
        existing && `If your node ever connects to mine, log in as ${call} with the password you already have.`,
        '73!',
      ) : lines(
        'Hello,',
        `Your node ${call} is now set up on ${myNode}.`,
        `Host: ${myHost}`, `Port: ${myPort} (${ssh ? 'SSH' : 'telnet'})`, `Login: ${call}`,
        theirKey && 'Log in with the SSH key of your node. It is registered here.',
        password && `Password: ${password}`,
        existing && 'Password: unchanged, the one you already have',
        input.type === 'spider' && [
          `On your side run: set/spider ${myNode}`,
          `Then create the file /spider/connect/${myNode.toLowerCase()}:`,
          connectScript(myHost, myPort, call, password || ((existing || link === 'sshPassword') && 'YOUR_PASSWORD'), link),
          `and start it with: connect ${myNode}`,
        ],
        '73!',
      ),
    });
    return blocks;
  });
}

// Changes to existing accounts and links: [name, what will happen (to confirm)].
export const ACTIONS = {
  get password() { return [t('Nowe hasło na moim nodzie'), t('dostanie nowe hasło, a stare przestanie działać')]; },
  get noPassword() { return [t('Usuń hasło na moim nodzie'), t('będzie mógł łączyć się bez hasła, czyli każdy może się pod niego podszyć')]; },
  get lock() { return [t('Zablokuj'), t('zostanie rozłączony i nie będzie mógł się połączyć. Blokada znaku bez końcówki obejmuje też jego końcówki, np. -1, -2')]; },
  get unlock() { return [t('Odblokuj'), t('będzie mógł znowu się łączyć')]; },
  get removeUser() { return [t('Usuń użytkownika'), t('zostanie rozłączony, a jego dane i hasło znikną z bazy')]; },
  get register() { return [t('Zarejestruj'), t('będzie zarejestrowany, czyli dostanie pełne prawa, gdy node wymaga rejestracji')]; },
  get unregister() { return [t('Wyrejestruj'), t('straci rejestrację. Jeśli node jej wymaga, nie będzie mógł np. nadawać spotów')]; },
  get privilege() { return [t('Zmień uprawnienia'), t('dostanie wybrany poziom. 0 to zwykły użytkownik, 5 i więcej to pomocnik sysopa, a 9 to pełna władza nad nodem')]; },
  get theirPassword() { return [t('Node: moje hasło u partnera'), t('od następnego połączenia dostanie nowe hasło Twojego noda. Poprzedni skrypt zostanie w pliku .bak')]; },
  get address() { return [t('Node: nowy adres partnera'), t('od następnego połączenia będzie szukany pod nowym adresem. Poprzedni skrypt zostanie w pliku .bak')]; },
  get transport() { return [t('Node: Telnet albo SSH'), t('od następnego połączenia będzie łączony w wybrany sposób. Poprzedni skrypt zostanie w pliku .bak')]; },
  get sshKey() { return [t('Dodaj klucz SSH'), t('będzie mógł logować się do Twojego noda tym kluczem. Poprzedni klucz, jeśli był, przestanie działać')]; },
  get noSshKey() { return [t('Usuń klucz SSH'), t('nie zaloguje się już kluczem SSH. Hasło, jeśli je ma, dalej działa')]; },
  get linkOff() { return [t('Node: wyłącz link'), t('zostanie rozłączony, a program na serwerze przestanie się z nim łączyć')]; },
  get linkOn() { return [t('Node: włącz link'), t('znowu będzie łączony automatycznie')]; },
  get removeNode() { return [t('Node: usuń całkiem'), t('zostanie rozłączony i usunięty z bazy i z crontaba. Jego skrypt połączenia i filtry zostaną na serwerze pod zmienioną nazwą, więc przestaną działać')]; },
};

export function newChange(input) {
  const r = reader(input);
  const action = Object.hasOwn(ACTIONS, input.action) ? input.action : '';
  if (!action) r.errors.action = t('Wybierz z listy');
  const call = r.call('call');
  const myNode = r.call('myNode');
  const root = r.root('root');
  const password = action === 'password' ? r.password('password', true) : '';
  const moves = action === 'transport';
  const link = moves ? linkType(r, input) : 'telnet';
  const theirPassword = action === 'theirPassword' || (moves && link !== 'sshKey') ? r.password('theirPassword', !moves) : '';
  const theirHostKey = moves && link !== 'telnet' ? r.key('theirHostKey', false) : '';
  const theirKey = action === 'sshKey' ? r.key('theirKey', true) : '';
  const host = action === 'address' || moves ? r.host('host', true) : '';
  const port = action === 'address' || moves ? r.port('port', true) : '';
  const level = String(input.level ?? '');
  if (action === 'privilege' && !/^[0-9]$/.test(level)) r.errors.level = t('Poziom od 0 do 9');
  if (call && call === myNode) r.errors.call = t('To jest znak Twojego własnego noda');

  return done(r.errors, () => {
    const file = `${root}/connect/${call.toLowerCase()}`;
    const cron = `${root}/local_cmd/crontab`;
    const job = `start_connect *[(] *['\\"]${call}['\\"]`;
    const dx = (...a) => ({ run: 'console', title: t('Konsola DXSpidera'), where: t('Wklej w console.pl, z poziomem 9.'), text: lines(...a) });
    const ssh = (title, ...a) => ({ run: 'ssh', title, where: t('Wklej w SSH jako użytkownik, na którym działa DXSpider.'), text: script(...a) });
    const connectLine = '^[[:space:]]*co[a-z]*[[:space:]]+(telnet|ssh)[[:space:]]';
    const passLine = "ssw.*['\\\"][[:space:]]+['\\\"][^'\\\"[:space:]]*['\\\"][[:space:]]*$";
    const cronOff = `/^[^#]*${job}/I`;
    switch (action) {
      case 'password': return [dx(`set/password ${call} ${password}`), {
        title: t('Wiadomość'), where: t('Do wysłania mailem lub komunikatorem.'),
        text: lines(language() === 'pl' && ['Cześć!', `Nowe hasło dla ${call} na DX clusterze ${myNode}: ${password}`, 'Stare już nie działa.', '73!', ' '], 'Hello,', `New password for ${call} on DX cluster ${myNode}: ${password}`, 'The old one no longer works.', '73!') }];
      case 'noPassword': return [dx(`unset/password ${call}`)];
      case 'lock': return [dx(`set/lockout ${call}`, `disconnect ${call}`)];
      case 'register': return [dx(`set/register ${call}`)];
      case 'unregister': return [dx(`unset/register ${call}`)];
      case 'privilege': return [dx(`set/privilege ${level} ${call}`)];
      case 'unlock': return [dx(`unset/lockout ${call}`)];
      case 'removeUser': return [dx(`disconnect ${call}`, `delete/user ${call}`)];
      case 'sshKey': return [dx(`set/sshkey ${call} ${theirKey}`)];
      case 'noSshKey': return [dx(`unset/sshkey ${call}`)];
      case 'transport': {
        const usual = [connectLine, '^[[:space:]]*(#.*)?$', '^[[:space:]]*t[a-z]*[[:space:]]+[0-9]+[[:space:]]*$', '^[[:space:]]*auth[[:space:]]+(key|password)[[:space:]]*$', "^[[:space:]]*'[^']*(ogin|ssw)[^']*'[[:space:]]+'[^']*'[[:space:]]*$"];
        return [...(link === 'telnet' ? [] : [{ run: 'ssh', title: t('Najpierw: SSH i klucz serwera partnera'), where: t('Wklej w SSH jako użytkownik, na którym działa DXSpider.'), text: trustScript(root, host, port, theirHostKey) }]),
          ssh(t('Nowy skrypt połączenia'),
            `[ -f ${file} ] || ${fail(t`Nie ma skryptu połączenia dla ${call}. To partner łączy się do Ciebie.`)}`,
            `[ "$(grep -ciE '${connectLine}' ${file})" = 1 ] && ! grep -qviE ${usual.map((x) => `-e "${x.replaceAll('$', '\\$')}"`).join(' ')} ${file} || ${fail(t('Nietypowy skrypt połączenia. Popraw go ręcznie.'))}`,
            ...(link === 'sshKey' || theirPassword ? [] : [
              // Without a new password the one already in the script stays.
              `haslo="$(grep -iE "${passLine}" ${file} | head -n 1 || true)"`,
              link === 'sshPassword' && `[ -n "$haslo" ] || ${fail(t('W skrypcie nie ma hasła, a SSH bez klucza go wymaga. Wpisz hasło.'))}`]),
            `cp -p ${file} ${file}.bak`,
            `cat > ${file} <<'KONIEC'`,
            connectScript(host, port, myNode, theirPassword, link),
            'KONIEC',
            link !== 'sshKey' && !theirPassword && `[ -z "$haslo" ] || printf '%s\\n' "$haslo" >> ${file}`,
            t("echo 'Zmieniono skrypt połączenia.'"))];
      }
      case 'address': return [ssh(t('Nowy adres w skrypcie połączenia'),
        `[ -f ${file} ] || ${fail(t`Nie ma skryptu połączenia dla ${call}. To partner łączy się do Ciebie.`)}`,
        `[ "$(grep -ciE '${connectLine}' ${file})" = 1 ] || ${fail(t('Nietypowy skrypt połączenia. Popraw go ręcznie.'))}`,
        `cp -p ${file} ${file}.bak`,
        `sed -E 's/(${connectLine}).*/\\1${host} ${port}/I' ${file}.bak > ${file}`,
        `grep -iE '${connectLine}' ${file}`)];
      case 'theirPassword': return [ssh(t('Nowe hasło w skrypcie połączenia'),
        `[ -f ${file} ] || ${fail(t`Nie ma skryptu połączenia dla ${call}. To partner łączy się do Ciebie.`)}`,
        // Link with an SSH key: DXSpider rejects a script that has both a key and a password.
        `! grep -qiE '^[[:space:]]*auth[[:space:]]+key' ${file} || ${fail(t('Ten link loguje się kluczem SSH, a nie hasłem. Nic nie zmieniłem.'))}`,
        `wszystkie="$(grep -ciE '^[^#]*ssw' ${file} || true)"`,
        `pasujace="$(grep -ciE "${passLine}" ${file} || true)"`,
        `[ "$wszystkie" = "$pasujace" ] && [ "$wszystkie" -le 1 ] || ${fail(t('Nietypowy skrypt połączenia. Popraw go ręcznie.'))}`,
        `cp -p ${file} ${file}.bak`,
        // The pattern goes through standard input, because command arguments are visible in the server's process list.
        `if [ "$pasujace" = 1 ]; then sed -E -f - ${file}.bak > ${file} <<'KONIEC'`,
        `/${passLine.replaceAll('\\"', '"')}/I s/['"][^'"[:space:]]*['"][[:space:]]*$/'${theirPassword}'/`,
        'KONIEC',
        `else [ -z "$(tail -c1 ${file})" ] || echo >> ${file}; echo "'password:' '${theirPassword}'" >> ${file}; fi`,
        t("echo 'Zmieniono hasło w skrypcie.'"))];
      case 'linkOff': return [ssh(t('Wyłączenie w crontabie'),
        `[ "$(grep -ciE "^[^#]*${job}" ${cron})" -gt 0 ] || ${fail(t`W crontabie nie ma włączonego łączenia z ${call}. Jeśli to on łączy się do Ciebie, użyj „Zablokuj”.`)}`,
        `cp -p ${cron} ${cron}.bak`,
        `sed -E "${cronOff} s/^/# /" ${cron}.bak > ${cron}`,
        t("echo 'Wyłączono.'")), dx(`disconnect ${call}`)];
      case 'linkOn': return [ssh(t('Włączenie w crontabie'),
        `[ "$(grep -ciE "^[^#]*${job}" ${cron} || true)" = 0 ] || ${fail(t('Ten link jest już włączony.'))}`,
        `[ "$(grep -ciE "^[[:space:]]*#+[[:space:]]*[0-9*][^#]*${job}" ${cron})" = 1 ] || ${fail(t`W crontabie nie ma jednego wyłączonego wpisu dla ${call}. Dodaj link w „Nowy node”.`)}`,
        `cp -p ${cron} ${cron}.bak`,
        `sed -E "/^[[:space:]]*#+[[:space:]]*[0-9*][^#]*${job}/I s/^[[:space:]]*#+[[:space:]]*//" ${cron}.bak > ${cron}`,
        t("echo 'Włączono.'")), dx(`connect ${call}`)];
      default: return [ssh(t('Usunięcie z crontaba, odłożenie skryptu i filtrów'),
        `if [ -f ${cron} ]; then cp -p ${cron} ${cron}.bak; sed -E "/${job}/I d" ${cron}.bak > ${cron}; fi`,
        'kiedy="$(date +%Y%m%d%H%M%S)"',
        // DXSpider keeps filters separately and removing an account does not touch them.
        // Someone may have saved the script name in capital letters, and the map shows those too.
        `for f in $(find ${root}/connect/ -maxdepth 1 ! -type d \\( -iname '${call}' -o -iname '${call}.bak' \\)) ${[call, call.toLowerCase()].flatMap((c) => [`${root}/filter/*/${c}.pl`, `${root}/filter/*/in_${c}.pl`]).join(' ')}; do`,
        t('  if [ -f "$f" ] || [ -L "$f" ]; then mv "$f" "$f.usuniety-$kiedy"; echo "Odłożono: $f"; fi'),
        'done',
        // DXSpider ships connect/gb7tlh in its git repository, so an update would bring the file back (and check_build would restart the node over it).
        `przyklad="$(cd ${root} && git ls-files connect 2>/dev/null | grep -ixF 'connect/${call}' || true)"`,
        t`if [ -n "$przyklad" ] && (cd ${root} && git update-index --skip-worktree "$przyklad"); then echo 'To przykład dołączony do DXSpidera. Aktualizacja już go nie przywróci.'; fi`,
        // Hand-written files are not changed, we only point them out.
        `gdzie="$(grep -rlIiwF --exclude='*.bak' --exclude='*.usuniety-*' -e '${call}' ${root}/local_cmd ${root}/scripts ${root}/local ${root}/local_data/hop_table.pl ${root}/local_data/badnode 2>/dev/null || true)"`,
        t`if [ -n "$gdzie" ]; then echo 'Znak występuje jeszcze w plikach (sprawdź ręcznie):'; echo "$gdzie"; fi`,
        t("echo 'Usunięto.'")), dx(`disconnect ${call}`, `delete/user ${call}`)];
    }
  });
}
