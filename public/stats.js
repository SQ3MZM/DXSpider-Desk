// Statystyki z ostatnich 30 dni. Ładuje się dopiero po otwarciu zakładki.
import { locale, t } from './i18n.js';
import { api, el, message, table } from './api.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
const num = (n) => (n === null ? t('brak danych') : n.toLocaleString(locale()));
const date = (t) => new Date(t).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', timeZone: 'UTC' });

// Najbliższa okrągła liczba w górę, podzielna na pół.
export function nice(max) {
  if (max <= 2) return 2;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 6, 8, 10].map((k) => k * p).find((x) => x >= max && x % 2 === 0) ?? 10 * p;
}

function columns(title, days, key) {
  const W = 900, H = 170, LEFT = 60, TOP = 10, BASE = H - 24;
  const top = nice(Math.max(0, ...days.map((d) => d[key] ?? 0)));
  const slot = (W - LEFT) / days.length;
  const y = (v) => BASE - (v / top) * (BASE - TOP);
  const read = el('p', { className: 'read' });
  const last = days.length - 1;
  const show = (i) => { read.textContent = `${i === last ? t('Dziś do tej pory') : date(days[i].time)}: ${num(days[i][key])}`; };
  const plot = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': t`${title}, ostatnie ${days.length} dni. Liczby są w tabeli poniżej.` });
  for (const v of [0, top / 2, top]) plot.append(svg('line', { x1: LEFT, x2: W, y1: y(v), y2: y(v) }), svg('text', { x: LEFT - 8, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
  days.forEach((d, i) => {
    const x = LEFT + i * slot + 3, w = slot - 6, h = BASE - y(d[key] ?? 0), r = Math.min(4, h);
    const g = svg('g', {});
    if (h > 0) g.append(svg('path', { class: i === last ? 'bar now' : 'bar', d: `M${x} ${BASE}v${r - h}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
    // Pole do najechania jest większe niż sam słupek.
    g.append(svg('rect', { class: 'hit', x: LEFT + i * slot, y: 0, width: slot, height: H }));
    g.addEventListener('pointerenter', () => show(i));
    plot.append(g);
    if (i % 5 === 4) plot.append(svg('text', { x: x + w / 2, y: H - 6, 'text-anchor': 'middle' }, date(d.time)));
  });
  plot.addEventListener('pointerleave', () => show(last));
  show(last);
  return el('article', {}, el('h3', {}, title), read, plot);
}

function ranking(title, hint, heads, rows, empty) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return el('article', {}, el('h3', {}, title), el('p', { className: 'hint' }, hint), rows.length ? table([...heads, ''], rows.map((r) => el('tr', {}, el('td', {}, r.call), el('td', { className: 'number' }, num(r.count)),
    el('td', { className: 'wide' }, svg('svg', { class: 'rank', viewBox: '0 0 400 14', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('rect', { class: 'bar', width: Math.max(2, (r.count / max) * 400), height: 14 })))))) : el('p', {}, empty));
}

export function startStats({ view }) {
  const info = view.querySelector('#statsInfo');
  const place = view.querySelector('#statsBody');
  const button = view.querySelector('button');
  async function load() {
    button.disabled = true;
    info.textContent = t('Liczę… Przy dużych plikach może to potrwać kilkanaście sekund.');
    try {
      const s = await api('/api/stats', {});
      info.textContent = t('Dni liczone według czasu UTC. Ostatni słupek to dzisiejszy, niepełny dzień.');
      place.replaceChildren(columns(t('Spoty dziennie'), s.days, 'spots'), columns(t('Różni użytkownicy dziennie'), s.days, 'users'), columns(t('Rozłączenia nodów dziennie'), s.days, 'drops'),
        ranking(t('Nody, z których jest najwięcej spotów'), t('Ostatnie 7 dni. To nody, na których nadano spoty, niekoniecznie Twoi bezpośredni partnerzy.'), [t('Node'), t('Spoty')], s.nodes, t('Brak spotów.')),
        ranking(t('Najczęściej zrywające się linki'), t('Ostatnie 30 dni. Liczą się wszystkie rozłączenia, także przy restartach DXSpidera i te zlecone przez Ciebie.'), [t('Node'), t('Rozłączenia')], s.partners, t('Brak rozłączeń w dziennikach.')),
        el('article', {}, el('details', {}, el('summary', {}, t('Wszystkie liczby w tabeli')), table([t('Dzień'), t('Spoty'), t('Użytkownicy'), t('Rozłączenia')], [...s.days].reverse().map((d) => el('tr', {}, el('td', {}, date(d.time)), ...['spots', 'users', 'drops'].map((k) => el('td', { className: 'number' }, num(d[k])))))))));
    } catch (e) { info.textContent = message(e); place.replaceChildren(); }
    button.disabled = false;
  }
  button.onclick = load;
  return { load };
}
