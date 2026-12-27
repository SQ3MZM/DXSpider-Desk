// Partner overview: a quick table first, then the disconnected ones are checked a few at a time.
import { t } from './i18n.js';
import { api, day, el, message, table } from './api.js';

export function startOverview({ box, open }) {
  const button = box.querySelector('button');
  const info = box.querySelector('#overviewInfo');
  const place = box.querySelector('#overviewTable');
  button.onclick = async () => {
    button.disabled = true;
    info.textContent = t('Zbieram dane z serwera…');
    place.replaceChildren();
    try {
      const { rows } = await api('/api/overview', {});
      const waiting = [];
      place.append(table([t('Partner'), t('Teraz'), t('Ostatnio połączony'), t('Czy działa'), t('Co zrobić')], rows.map((r) => {
        const works = el('td', {}, r.linked ? t('tak') : '…');
        const advice = el('td', {}, r.linked ? t('Nic, działa.') : t('Sprawdzam…'));
        const pick = el('button', { type: 'button', className: 'link' }, r.call);
        pick.onclick = () => open(r.call);
        if (!r.linked) waiting.push({ r, works, advice });
        return el('tr', {}, el('td', {}, pick), el('td', { className: r.linked ? 'good' : 'bad' }, r.linked ? t('połączony') : t('brak')), el('td', {}, r.linked ? t('teraz') : day(r.last)), works, advice);
      })));
      const total = waiting.length;
      let done = 0;
      const say = () => { info.textContent = done < total ? t`Sprawdzam niepołączonych: ${done} z ${total}…` : t`Partnerów: ${rows.length}, połączonych: ${rows.length - total}. Kliknij znak, żeby zobaczyć szczegóły.`; };
      say();
      const worker = async () => {
        for (let job = waiting.shift(); job; job = waiting.shift()) {
          try {
            const x = await api('/api/partner', { call: job.r.call, target: job.r.target, auto: job.r.auto, last: job.r.last });
            job.works.textContent = x.works;
            job.advice.textContent = x.advice;
          } catch (e) { job.works.textContent = '?'; job.advice.textContent = message(e); }
          done++;
          say();
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    } catch (e) { info.textContent = message(e); }
    button.disabled = false;
  };
}
