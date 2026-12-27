// Filtry spotów: lista zapisanych i układanie nowego. Ładuje się dopiero po otwarciu zakładki.
import { t } from './i18n.js';
import { api, ask, el, message, table } from './api.js';
import { AREAS, BANDS, MODES, filterTarget, rules } from './filters-rules.js';

const WHO = { node_default: t('wszystkie nody bez własnego filtra'), user_default: t('wszyscy użytkownicy bez własnego filtra') };
const WAY = { out: t('wysyłane do niego'), in: t('przyjmowane od niego') };

export function startFilters({ view }) {
  const form = view.querySelector('form');
  const f = form.elements;
  const preview = view.querySelector('#filterPreview');
  const question = view.querySelector('#filterAsk');
  const info = view.querySelector('#filterInfo');
  const place = view.querySelector('#filterTable');
  const set = form.querySelector('button[type=submit]');
  const box = (name, value, label) => { const i = el('input', { type: 'checkbox', name, value }); return el('label', { className: 'check' }, i, label); };
  form.querySelector('#filterModes').append(...Object.entries(MODES).map(([v, l]) => box('modes', v, l)));
  form.querySelector('#filterBands').append(...BANDS.map((b) => box('bands', b, b)));
  f.area.append(...Object.entries(AREAS).map(([value, [l]]) => el('option', { value }, l)));
  let working = false;

  const read = () => ({ call: f.call.value, direction: f.direction.value, area: f.area.value, countries: f.countries.value,
    modes: [...form.querySelectorAll('[name=modes]:checked')].map((x) => x.value), bands: [...form.querySelectorAll('[name=bands]:checked')].map((x) => x.value) });

  function draw() {
    const r = rules(read());
    preview.textContent = r.error ?? ([r.reject && t`Odrzuci: ${r.reject}`, r.accept && t`Z reszty przepuści tylko: ${r.accept}`].filter(Boolean).join('. ') || t('Wybierz, co odrzucić albo co przepuszczać.'));
    set.disabled = Boolean(r.error) || !(r.reject || r.accept) || !filterTarget(read());
  }

  async function load() {
    try {
      const { filters } = await api('/api/filters', {});
      place.replaceChildren(filters.length ? table([t('Kto'), t('Spoty'), t('Reguły'), ''], filters.map((x) => {
        const drop = el('button', { type: 'button', ariaLabel: t`Zdejmij filtr ${x.call}` }, t('Zdejmij'));
        drop.onclick = () => send({ call: x.call, direction: x.direction, clear: true });
        const text = x.rules ? x.rules.map((r) => `${r.type === 'reject' ? t('odrzuca') : t('przepuszcza tylko')}: ${r.text}`) : [t('stary format, program go nie odczyta')];
        return el('tr', {}, el('td', {}, WHO[x.call] ?? x.call), el('td', {}, WAY[x.direction]), el('td', {}, ...text.map((t) => el('div', {}, t))), el('td', {}, drop));
      })) : el('p', {}, t('Nie ma żadnych filtrów spotów. Wszystko przechodzi.')));
    } catch (e) { place.replaceChildren(el('p', {}, message(e))); }
  }

  async function send(input, confirmed = false) {
    if (working) return;
    working = true;
    info.textContent = confirmed ? t('Wykonuję… Może to potrwać do pół minuty, bo DXSpider ogranicza częste logowanie.') : '';
    try {
      const r = await api('/api/filter', { ...input, confirmed });
      if (r.confirm) { ask(question, r.confirm, () => send(input, true)); question.scrollIntoView({ block: 'center' }); }
      else { info.textContent = r.text; await load(); }
    } catch (e) { info.textContent = message(e); if (confirmed) await load(); }
    working = false;
  }

  form.addEventListener('input', () => { question.replaceChildren(); draw(); });
  form.addEventListener('submit', () => send(read()));
  draw();
  return { load, pick: (call) => { f.call.value = call; draw(); } };
}
