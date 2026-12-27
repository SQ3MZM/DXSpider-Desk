// Live spots and blocks. Loads only when the tab is opened.
import { locale, t } from './i18n.js';
import { api, ask, el, message, table } from './api.js';

const SHOWN = 150;
const LISTS = { spotter: t('Nadawcy'), dx: t('Znaki DX'), node: t('Nody'), ip: t('Adresy IP'), word: t('Zakazane słowa') };
const KEYS = { by: 'spotter', dx: 'dx', node: 'node', ip: 'ip' };

export function startSpots({ view, visible }) {
  const form = view.querySelector('form');
  const add = view.querySelector('#blockAdd');
  const info = view.querySelector('#spotsInfo');
  const place = view.querySelector('#spotsTable');
  const top = view.querySelector('#spotsTop');
  const question = view.querySelector('#blockAsk');
  const result = view.querySelector('#blockInfo');
  const lists = view.querySelector('#blockLists');
  const odd = view.querySelector('#suspects');
  let spots = [];
  let suspects = [];
  let blocked = new Set();
  let key = '';
  let timer;
  let working = false;

  const link = (list, value) => {
    if (!value) return '';
    const b = el('button', { type: 'button', className: 'link', title: t('Kliknij, żeby zablokować') }, value);
    b.onclick = () => change(list, value, true);
    return b;
  };

  // Blocked ones disappear at once, even though their old spots are still on the list.
  function drawSuspects() {
    const left = suspects.filter((x) => !blocked.has(x.call));
    odd.hidden = !left.length;
    odd.querySelector('div').replaceChildren(table([t('Nadawca'), t('Dlaczego'), t('Ostatnio'), ''], left.map((x) => {
      const see = el('button', { type: 'button', ariaLabel: t`Pokaż spoty ${x.call}` }, t('Pokaż spoty'));
      const stop = el('button', { type: 'button', ariaLabel: t`Zablokuj ${x.call}` }, t('Zablokuj'));
      see.onclick = () => { form.elements.q.value = x.call; draw(); form.scrollIntoView({ block: 'start' }); };
      stop.onclick = () => change('spotter', x.call, true);
      return el('tr', {}, el('td', {}, x.call), el('td', {}, x.reasons.join('; ')), el('td', {}, new Date(x.last * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })), el('td', { className: 'actions' }, see, stop));
    })));
  }

  function draw() {
    const text = form.elements.q.value.trim().toUpperCase();
    const hits = spots.filter((s) => !text || `${s.freq} ${s.dx} ${s.by} ${s.node} ${s.ip} ${s.comment}`.toUpperCase().includes(text));
    place.replaceChildren(hits.length ? table([t('Czas'), 'kHz', t('Znak DX'), t('Nadawca'), t('Komentarz'), t('Node'), t('Adres IP')], hits.slice(0, SHOWN).map((s) => el('tr', {},
      el('td', {}, new Date(s.time * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })), el('td', {}, s.freq.toFixed(1)),
      el('td', {}, link('dx', s.dx)), el('td', {}, link('spotter', s.by)), el('td', {}, s.comment), el('td', {}, link('node', s.node)), el('td', {}, link('ip', s.ip))))) : el('p', {}, t('Brak takich spotów.')));
    const most = (k) => {
      const n = new Map();
      for (const s of hits) if (s[k]) n.set(s[k], (n.get(s[k]) ?? 0) + 1);
      return [...n].sort((a, b) => b[1] - a[1]).slice(0, 5);
    };
    top.replaceChildren(...[['by', t('Najwięcej spotów nadali')], ['node', t('Najwięcej przyszło z nodów')]].map(([k, title]) => el('p', {}, `${title}: `, ...most(k).flatMap(([v, n], i) => [i ? ', ' : '', link(KEYS[k], v), ` (${n})`]))));
    info.textContent = spots.length ? t`Ostatnie spoty: ${spots.length}${text ? t`, pasuje ${hits.length}` : ''}. Najnowszy z ${new Date(spots[0].time * 1000).toLocaleString(locale())}. Odświeża się samo.` : t('Nie ma jeszcze żadnych zapisanych spotów.');
  }

  async function poll() {
    clearTimeout(timer);
    try {
      const r = await api('/api/spots', {});
      const next = JSON.stringify([r.spots[0], r.spots.length]);
      ({ spots, suspects } = r);
      // The table is left alone when nothing new has arrived or someone is selecting text in it.
      if (next !== key && !String(getSelection())) { key = next; draw(); drawSuspects(); }
    } catch (e) { info.textContent = message(e); key = ''; return; }
    if (visible()) timer = setTimeout(poll, 5000);
  }

  async function loadLists() {
    try {
      const r = await api('/api/blocks', {});
      blocked = new Set(r.spotter.map((x) => x.value.replace(/-\d+$/, '')));
      drawSuspects();
      lists.replaceChildren(...Object.entries(LISTS).flatMap(([list, title]) => { const draws = (some) => el('p', { className: 'actions' }, ...some.map((x) => {
        const b = el('button', { type: 'button', title: x.since ? t`Zablokowany ${new Date(x.since * 1000).toLocaleDateString(locale())}` : '' }, `${x.value} ✕`);
        b.setAttribute('aria-label', t`Zdejmij blokadę ${x.value}`);
        b.onclick = () => change(list, x.value, false);
        return b;
      }));
        const known = r[list].some((x) => x.kit !== undefined);
        const own = r[list].filter((x) => !x.kit);
        const kit = r[list].filter((x) => x.kit);
        const items = known ? el('div', {}, el('p', { className: 'hint' }, t`Spoza zestawu DXSpidera, czyli dodane u Ciebie, pobrane albo ze starszej wersji: ${own.length}`), draws(own), el('p', { className: 'hint' }, t`Z zestawu DXSpidera: ${kit.length}`), draws(kit)) : draws(r[list]);
        const head = `${title}: ${r[list].length}`;
        // There can be many words and they are vulgar, so the list is collapsed.
        return list === 'word' ? [el('details', {}, el('summary', {}, head), items)] : [el('h4', {}, head), items];
      }), ...(r.others.length ? [el('p', { className: 'hint' }, t`Dodatkowe listy adresów na serwerze: ${r.others.map((o) => `${o.file} (${o.count})`).join(', ')}. Tych program nie zmienia.`)] : []));
    } catch (e) { lists.replaceChildren(el('p', {}, message(e))); }
  }

  async function change(list, value, on, confirmed = false) {
    if (working) return;
    working = true;
    result.textContent = confirmed ? t('Wykonuję… Może to potrwać do pół minuty, bo DXSpider ogranicza częste logowanie.') : '';
    try {
      const r = await api('/api/block', { list, value, on, confirmed });
      if (r.confirm) { ask(question, r.confirm, () => change(list, value, on, true)); question.scrollIntoView({ block: 'center' }); }
      else { result.textContent = r.text; add.reset(); await loadLists(); }
    } catch (e) { result.textContent = message(e); }
    working = false;
  }

  form.addEventListener('input', () => { if (spots.length) draw(); });
  add.addEventListener('submit', () => change(add.elements.list.value, add.elements.value.value, true));
  return { load: () => { question.replaceChildren(); key = ''; poll(); loadLists(); } };
}
