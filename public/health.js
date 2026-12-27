// Stan serwera. Ładuje się dopiero po otwarciu zakładki.
import { locale, comma, t } from './i18n.js';
import { aboutError } from './search.js';
import { api, ask, el, message, size, table } from './api.js';

const span = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };

export function startHealth({ view }) {
  const info = view.querySelector('#healthInfo');
  const place = view.querySelector('#healthTable');
  const faults = view.querySelector('#healthErrors');
  const question = view.querySelector('#healthAsk');
  const result = view.querySelector('#healthResult');
  const [button, again, update] = view.querySelectorAll('.head button');
  async function load() {
    button.disabled = true;
    info.textContent = t('Sprawdzam serwer…');
    try {
      const h = await api('/api/health', {});
      info.textContent = h.advice.length ? h.advice.join(' ') : t('Wszystko wygląda dobrze.');
      const v = h.version;
      const rows = [
        ['DXSpider', h.processes.length ? h.processes.map((p) => t`działa od ${span(p.up)}, pamięć ${size(p.memory)}`).join('; ') : t('nie działa')],
        [t('Wersja'), `${v.version ?? '?'}${v.build ? ` build ${v.build}` : ''}${v.branch ? t`, gałąź ${v.branch}` : ''}${v.date ? t`, z ${new Date(v.date * 1000).toLocaleDateString(locale())}` : ''}`],
        [t('Nowsza wersja'), v.update === null ? t('nie udało się sprawdzić') : v.update ? t('jest dostępna') : t('nie ma, masz najnowszą')],
        [t('Linki przez SSH'), h.ssh],
        [t('Serwer'), t`działa od ${span(h.uptime)}, obciążenie ${comma(h.load.toFixed(2))} na ${h.cores} rdzeni`],
        [t('Pamięć'), t`wolne ${size(h.memory.free)} z ${size(h.memory.total)}`],
        [t('Dysk'), t`wolne ${size(h.disk.free)} z ${size(h.disk.total)}, logi DXSpidera zajmują ${size(h.logs)}`],
      ];
      place.replaceChildren(table([t('Co'), t('Stan')], rows.map((r) => el('tr', {}, ...r.map((x) => el('td', {}, x))))));
      faults.replaceChildren(el('h4', {}, t('Błędy w dzisiejszym logu')), h.errors.length ? table([t('Ostatnio'), t('Ile razy'), t('Treść'), ''], h.errors.map((e) => el('tr', {}, el('td', {}, e.last ? new Date(e.last * 1000).toLocaleTimeString(locale()) : '–'), el('td', {}, String(e.count)), el('td', {}, e.text), el('td', {}, aboutError(e.text))))) : el('p', {}, t('Nie ma żadnych.')));
    } catch (e) { info.textContent = message(e); }
    button.disabled = false;
  }
  async function run(path, input, waiting) {
    for (const b of [again, update]) b.disabled = true;
    question.replaceChildren();
    result.textContent = waiting;
    try {
      const r = await api(path, input);
      result.textContent = r.text ?? '';
      if (r.confirm) ask(question, r.confirm, () => run(path, { confirmed: true, to: r.to }, t('Pracuję… Może to potrwać do kilku minut. Nie zamykaj programu.')));
      else if (input.confirmed) await load();
    } catch (e) { result.textContent = message(e); }
    for (const b of [again, update]) b.disabled = false;
  }
  button.onclick = load;
  again.onclick = () => run('/api/restart', {}, t('Sprawdzam…'));
  update.onclick = () => run('/api/update', {}, t('Pobieram listę zmian…'));
  return { load };
}
