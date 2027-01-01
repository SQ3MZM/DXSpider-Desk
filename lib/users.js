// User list: the SQLite database opened read only or, if there is none, the weekly user_json export. Plus the who command.
// We deliberately do not run export_users: as a side effect it deletes accounts that have been inactive for long.
const READ = 'my $d=DBI->connect("dbi:SQLite:dbname=dxusers.db","","",{RaiseError=>1,ReadOnly=>1}); $d->sqlite_busy_timeout(5000); my $q=$d->prepare("select call,data from users"); $q->execute; while(my $r=$q->fetchrow_arrayref){print "$r->[0]\\t$r->[1]\\n"}';

export function usersCommand(root) {
  // Passwords are masked on the server already; only the fact that there is one gets through.
  const tidy = `grep -aE '^=====|^[^#[:space:]]+[[:space:]]+[{]' | grep -aE '^=====|"(lastin|registered)":"?[1-9]|"lockout":"?1|"passwd":"' | sed -E 's/"(pass(wd|phrase)|ssh_[a-z_]*privkey)":"([^"\\\\]|\\\\.)*"/"\\1":"x"/g'`;
  const live = '[ -f dxusers.db ] && { [ ! -f users.v3j ] || [ dxusers.db -nt users.v3j ]; }';
  return `cd ${root}/local_data && { if ${live}; then echo live; perl -MDBI -e '${READ}' || echo '=====BLAD'; else date -r user_json +%s; cat user_json; fi | { read -r s; echo "$s"; ${tidy}; }; echo '=====KONIEC'; } 2>/dev/null`;
}

const text = (v) => (typeof v === 'string' ? v.slice(0, 60) : '');
const WHO = /^\s*(\S+) (USER|NODE|RBN ) (.{4}) .{8} +(\d+-\w{3}-\d{4} \d{4}Z) ?(.*)$/;

export function parseWho(lines) {
  return lines.flatMap((l) => {
    const m = WHO.exec(l);
    if (!m) return [];
    const address = m[5].trim().split(/\s+/).at(-1);
    return [{ call: m[1], node: m[2] !== 'USER', since: m[4], address: /^[\da-f]*[.:][\da-f.:]+$/i.test(address) ? address : '' }];
  });
}

// The answer to show/station: "User         : CALLSIGN", then Name and QTH. null when the callsign is not in the database.
export function parseStation(lines, call) {
  const at = lines.findIndex((l) => new RegExp(`^[^:*]{1,20}: ${call}( |$)`).test(l));
  if (at < 0) return null;
  const field = (name) => text(lines.slice(at).map((l) => new RegExp(`^${name}\\s*: (.+)$`).exec(l)?.[1]).find(Boolean));
  return { call, name: field('Name'), qth: field('QTH') };
}

export function parseUsers(raw) {
  const at = raw.indexOf('=====KONIEC');
  const lines = raw.slice(0, Math.max(at, 0)).split('\n');
  const head = lines.shift();
  const live = head === 'live';
  if (at < 0 || !(live || Number(head)) || raw.includes('=====BLAD')) return null;
  const users = lines.flatMap((l) => {
    const tab = l.indexOf('{');
    if (tab < 0) return [];
    let u;
    try { u = JSON.parse(l.slice(tab)); } catch { return []; }
    return [{ call: l.slice(0, tab).trim().toUpperCase(), name: text(u.name), qth: text(u.qth), last: Number(u.lastin) || null, node: Boolean(u.sort) && u.sort !== 'U',
      registered: Boolean(Number(u.registered)), locked: Boolean(Number(u.lockout)), password: Boolean(u.passwd) }];
  });
  return { live, saved: live ? null : Number(head) * 1000, users: users.sort((a, b) => (b.last ?? 0) - (a.last ?? 0)) };
}
