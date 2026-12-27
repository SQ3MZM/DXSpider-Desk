// Klucze do linków między nodami przez SSH (DXSpider od builda 978).
import { createHash } from 'node:crypto';
import ssh2 from 'ssh2';
import { t } from '../public/i18n.js';

export const fingerprint = (blob) => `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`;
export function parseKey(line) {
  const m = /\b((?:ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)) (AAAA[A-Za-z0-9+/]{40,300}={0,3}))(?=\s|$)/.exec(line);
  return m && { key: m[1], fingerprint: fingerprint(Buffer.from(m[2], 'base64')) };
}

// Pyta serwer partnera tylko o jego klucz i rozłącza się, zanim dojdzie do logowania.
export function hostKey(sock) {
  return new Promise((resolve) => {
    const ssh = new ssh2.Client();
    let seen = null;
    const end = () => { sock.destroy(); resolve(seen); };
    ssh.on('error', end);
    ssh.on('close', end);
    ssh.connect({ sock, username: 'x', readyTimeout: 9000, algorithms: { serverHostKey: ['ssh-ed25519'] },
      hostVerifier: (blob) => { seen = { key: `ssh-ed25519 ${blob.toString('base64')}`, fingerprint: fingerprint(blob) }; return false; } });
  });
}

// Fragment polecenia „Stan serwera”. Wyłącznie odczyt.
export const sshState = `if [ -f perl/DXSSH/gateway.pl ]; then echo "SSH $(timeout 10 perl perl/DXSSH/gateway.pl --check 2>&1 | tail -n 1)"
grep -hiE '^[^#]*["'"'"']SSH["'"'"']' local/Listeners.pm 2>/dev/null | grep -oE '[0-9]+[[:space:]]*,[[:space:]]*["'"'"'][Ss]' | grep -oE '^[0-9]+' | while read p; do echo "SSHPORT $p $(ss -ltn 2>/dev/null | grep -cE "[:.]$p[[:space:]]")"; done
echo "SSHKLUCZ $(cat local_data/ssh/ssh_host_ed25519_key.pub 2>/dev/null)"; fi`;

export function parseState(all) {
  const [check] = all('SSH');
  if (check === undefined) return { state: 'old' };
  if (!/^libssh \d/.test(check)) return { state: 'missing', detail: check.slice(0, 200) };
  const ports = all('SSHPORT').map((x) => x.split(' ').map(Number));
  if (!ports.length) return { state: 'off' };
  const on = ports.filter(([, n]) => n > 0).map(([p]) => p);
  return on.length ? { state: 'on', port: on[0], fingerprint: parseKey(all('SSHKLUCZ')[0] ?? '')?.fingerprint ?? '' } : { state: 'silent', port: ports[0][0] };
}

export function sayState(s) {
  switch (s.state) {
    case 'on': return t`włączone, port ${s.port}${s.fingerprint ? t`, odcisk serwera ${s.fingerprint}` : ''}`;
    case 'silent': return t`wpisane w Listeners.pm (port ${s.port}), ale nie działa. Zrestartuj DXSpidera albo zajrzyj do logu.`;
    case 'off': return t('gotowe do włączenia. Jak to zrobić, piszemy w Pomocy.');
    case 'missing': return t`ten DXSpider już je ma, ale brakuje bibliotek: ${s.detail}`;
    default: return t('ten DXSpider jeszcze ich nie ma (potrzebny build 978 lub nowszy)');
  }
}
