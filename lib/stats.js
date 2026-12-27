// Statystyki z ostatnich 30 dni: liczy awk na serwerze, żeby nie przesyłać dużych plików. Tylko odczyt. Dni według UTC, jak w DXSpiderze.
export const DAYS = 30;
const WEEK = 7;

// Wiersze: S rok/dzień liczba; N node liczba; U dzień-epoki liczba; Z dzień-epoki liczba; P partner liczba.
export const statsCommand = (root, from) => `cd ${root}/local_data 2>/dev/null && {
f="$(cd spots 2>/dev/null && ls -d [0-9]*/[0-9]*.dat 2>/dev/null | sort | tail -n ${DAYS})"
if [ -n "$f" ]; then
(cd spots; echo "$f" | while read -r x; do echo "S \${x%.dat} $(LC_ALL=C nice awk -F'^' 'NF>=8{n++} END{print n+0}' "$x")"; done
echo "$f" | tail -n ${WEEK} | while read -r x; do cat "$x"; done | LC_ALL=C nice awk -F'^' 'NF>=8{n[$8]++} END{for(k in n) print "N", k, n[k]}' | sort -k3,3nr | head -n 15); fi
l="$(ls -d log/[0-9]*/[0-9]*.dat 2>/dev/null | sort | tail -n 2)"
if [ -n "$l" ]; then echo LOG; echo "$l" | while read -r x; do cat "$x"; done | LC_ALL=C nice awk -F'^' '$1>=${from}{d=int($1/86400); split($3,w," ")
if($2=="DXCommand" && w[2]=="connected" && w[3]=="from"){if(!((d,w[1]) in s)){s[d,w[1]]=1; print "U", d, w[1]}}
else if($2=="DXProt" && w[2]=="Disconnected"){z[d]++; p[w[1]]++}} END{for(k in z) print "Z", k, z[k]; for(k in p) print "P", k, p[k]}'; fi
echo '=====KONIEC'; } 2>/dev/null`;

const DAY = 86400000;
export const firstDay = (now) => Math.floor(now / DAY) - DAYS + 1;

export function parseStats(raw, { now, skip = [] }) {
  if (!raw.includes('=====KONIEC')) return null;
  const first = firstDay(now);
  const log = /^LOG$/m.test(raw);
  // null oznacza brak danych z tego dnia, a nie zero.
  const days = Array.from({ length: DAYS }, (_, i) => ({ time: (first + i) * DAY, spots: null, users: log ? 0 : null, drops: log ? 0 : null }));
  const nodes = [];
  const partners = [];
  for (const line of raw.split('\n')) {
    const [kind, a, b] = line.trim().split(' ');
    const n = Number(b);
    if (kind === 'S') {
      const [year, day] = a.split('/').map(Number);
      const at = days[Date.UTC(year, 0, day) / DAY - first];
      if (at) at.spots = n;
    } else if (kind === 'N' && a) nodes.push({ call: a, count: n });
    else if (kind === 'P' && a) partners.push({ call: a, count: n });
    else if (kind === 'U' && days[a - first] && !skip.includes(b)) days[a - first].users++;
    else if (kind === 'Z' && days[a - first]) days[a - first].drops = n;
  }
  return { days, nodes, partners: partners.sort((x, y) => y.count - x.count || x.call.localeCompare(y.call)).slice(0, 15) };
}
