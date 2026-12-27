// Callsign card: a single record from the database. Passwords are already masked on the server.
import { t } from '../public/i18n.js';
const READ = 'my $d=DBI->connect("dbi:SQLite:dbname=dxusers.db","","",{RaiseError=>1,ReadOnly=>1}); $d->sqlite_busy_timeout(5000); my $r=$d->selectrow_arrayref("select data from users where call = ?",undef,$ARGV[0]); print "$r->[0]\\n" if $r';
export function cardCommand(root, call) {
  const live = '[ -f dxusers.db ] && { [ ! -f users.v3j ] || [ dxusers.db -nt users.v3j ]; }';
  return `cd ${root}/local_data && { if ${live}; then echo live; perl -MDBI -e '${READ}' ${call} || echo '=====BLAD'; else date -r user_json +%s; grep -aE '^${call}[[:space:]]' user_json | sed 's/^[^{]*//'; fi | sed -E 's/"(pass(wd|phrase)|ssh_[a-z_]*privkey)":"([^"\\\\]|\\\\.)*"/"\\1":"x"/g'; echo '=====KONIEC'; } 2>/dev/null`;
}
const TYPES = { get U() { return t('użytkownik'); }, get S() { return t('node DXSpider'); }, get A() { return t('node AK1A'); }, get C() { return t('node CLX'); }, get R() { return t('node AR-Cluster'); }, get X() { return t('node DXNet'); }, get L() { return t('node CC Cluster'); }, B: 'BBS', get W() { return t('użytkownik WWW'); }, N: 'RBN' };
const text = (v) => (Array.isArray(v) ? v.join(', ') : v === undefined || v === null || typeof v === 'object' ? '' : String(v)).slice(0, 200);
export function parseCard(raw) {
  if (!raw.includes('=====KONIEC') || raw.includes('=====BLAD')) return null;
  const [head, line] = raw.split('\n');
  let u;
  try { u = JSON.parse(line); } catch { return { live: head === 'live', user: null }; }
  return { live: head === 'live', saved: Number(head) * 1000 || null, user: {
    name: text(u.name), qth: text(u.qth), locator: text(u.qra), home: text(u.homenode), email: text(u.email), type: TYPES[u.sort] ?? (u.sort ? t`typ ${text(u.sort)}` : t('użytkownik')), node: Boolean(u.sort) && !['U', 'W'].includes(u.sort),
    level: Number(u.priv) || 0, registered: Boolean(Number(u.registered)), locked: Boolean(Number(u.lockout)), password: Boolean(u.passwd), last: Number(u.lastin) || null,
    visits: (Array.isArray(u.connlist) ? u.connlist : []).filter((x) => Array.isArray(x) && Number(x[0])).map(([from, to]) => ({ from: Number(from), to: Number(to) || null })).reverse().slice(0, 10) } };
}
