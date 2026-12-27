// Zapisane serwery. Tylko w tej przeglądarce i nigdy z hasłem.
const FIELDS = ['host', 'port', 'username', 'viewer', 'auth', 'keyPath'];
const MINE = ['myNode', 'myHost', 'myPort', 'root'];
const pick = (from, keys) => Object.fromEntries(keys.map((k) => [k, String(from?.[k] ?? '').slice(0, 300)]));

// Ten sam adres z innym portem, loginem albo katalogiem DXSpidera to osobny serwer.
export const idOf = (p) => `${p.username}@${p.host.toLowerCase()}:${p.port || 22}${p.root || '/spider'}`;
export const labelOf = (p) => `${p.myNode || 'node'} (${p.host}${Number(p.port || 22) === 22 ? '' : `:${p.port}`})`;

export function profiles(store) {
  const json = (k) => { try { return JSON.parse(store.getItem(k)); } catch { return null; } };
  const save = (list, last) => { try { store.setItem('servers', JSON.stringify(list)); store.setItem('lastServer', last); } catch { /* bez zapisu: tylko do zamknięcia karty */ } };
  let list = json('servers');
  let last = '';
  try { last = store.getItem('lastServer') ?? ''; } catch { /* jak wyżej */ }
  if (!Array.isArray(list)) {
    // Przeniesienie jedynego serwera zapamiętanego przez starszą wersję programu.
    const old = json('server');
    list = old?.host ? [{ ...pick(old, FIELDS), ...pick(json('mine'), MINE) }] : [];
    last = list[0] ? idOf(list[0]) : '';
    if (list[0]) save(list, last);
  }
  list = list.filter((p) => p?.host).map((p) => pick(p, [...FIELDS, ...MINE]));
  return {
    all: () => list.map((p) => ({ id: idOf(p), label: labelOf(p) })).sort((a, b) => a.label.localeCompare(b.label)),
    get: (id) => list.find((p) => idOf(p) === id),
    last: () => (list.some((p) => idOf(p) === last) ? last : ''),
    choose(id) { last = id; save(list, last); },
    put(server, mine) {
      const p = { ...pick(server, FIELDS), ...pick(mine, MINE) };
      const id = idOf(p);
      list = [...list.filter((x) => idOf(x) !== id), p];
      last = id;
      save(list, last);
      return id;
    },
    // Zmiana w „Mój node” dotyczy wybranego serwera.
    update(mine) {
      const p = list.find((x) => idOf(x) === last);
      if (!p) return;
      list = list.filter((x) => x !== p);
      this.put(p, mine);
    },
    remove(id) { list = list.filter((p) => idOf(p) !== id); if (last === id) last = ''; save(list, last); },
  };
}

// „dx.example.org:2222” wpisane w pole adresu. Adresów IPv6 z wieloma dwukropkami nie ruszamy.
export function splitHost(host, port) {
  const m = /^\s*([^:\s]+):(\d{1,5})\s*$/.exec(host);
  return m ? { host: m[1], port: m[2] } : { host: host.trim(), port: String(port).trim() || '22' };
}
