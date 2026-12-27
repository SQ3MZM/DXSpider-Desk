// Welcome text, announcements and the sysop's mail. Loads only when the tab is opened.
import { locale, t } from './i18n.js';
import { api, ask, el, message, table } from './api.js';

export function startMail({ view }) {
  const [motd, news, letter] = view.querySelectorAll('form');
  const question = view.querySelector('#mailAsk');
  const info = view.querySelector('#mailInfo');
  const list = view.querySelector('#mailList');
  const open = view.querySelector('#mailOpen');
  let working = false;
  let changed = false;

  async function load() {
    try {
      const r = await api('/api/mail', {});
      // Do not overwrite a welcome text that someone is editing right now.
      if (!changed) motd.elements.text.value = r.motd.text;
      view.querySelector('#motdHint').textContent = r.motd.others.length ? t`Na serwerze są też osobne powitania: ${r.motd.others.join(', ')}. Część osób widzi je zamiast tego.` : '';
      list.replaceChildren(r.mail.length ? table([t('Data'), t('Od'), t('Do'), t('Temat'), ''], r.mail.map((m) => {
        const read = el('button', { type: 'button', ariaLabel: t`Czytaj wiadomość ${m.id}` }, t('Czytaj'));
        read.onclick = () => show(m);
        return el('tr', {}, el('td', {}, new Date(m.time * 1000).toLocaleString(locale())), el('td', {}, m.from), el('td', {}, m.to), el('td', {}, m.subject), el('td', {}, read));
      })) : el('p', {}, t('Nie ma żadnych wiadomości.')));
    } catch (e) { info.textContent = message(e); }
  }

  async function show(m) {
    try {
      const { text } = await api('/api/letter', { id: m.id });
      const answer = el('button', { type: 'button' }, t('Odpowiedz'));
      answer.onclick = () => { letter.elements.to.value = m.from; letter.elements.subject.value = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`.slice(0, 30); letter.elements.text.focus(); };
      const drop = el('button', { type: 'button' }, t('Usuń'));
      drop.onclick = () => send('/api/letter-delete', { id: m.id }, () => open.replaceChildren());
      open.replaceChildren(el('h4', {}, `${m.from}: ${m.subject}`), el('pre', {}, text), el('p', { className: 'actions' }, answer, drop));
      open.scrollIntoView({ block: 'nearest' });
    } catch (e) { info.textContent = message(e); }
  }

  async function send(path, input, done, confirmed = false) {
    if (working) return;
    working = true;
    info.textContent = confirmed ? t('Wykonuję… Może to potrwać do pół minuty, bo DXSpider ogranicza częste logowanie.') : '';
    try {
      const r = await api(path, { ...input, confirmed });
      if (r.confirm) { ask(question, r.confirm, () => send(path, input, done, true)); question.scrollIntoView({ block: 'center' }); }
      else { info.textContent = r.text; done(); await load(); }
    } catch (e) { info.textContent = message(e); }
    working = false;
  }

  motd.addEventListener('input', () => { changed = true; });
  motd.addEventListener('submit', () => send('/api/motd', { text: motd.elements.text.value }, () => { changed = false; }));
  news.addEventListener('submit', () => send('/api/announce', { text: news.elements.text.value, scope: news.elements.scope.value }, () => news.reset()));
  letter.addEventListener('submit', () => send('/api/letter-send', Object.fromEntries(new FormData(letter)), () => letter.reset()));
  return { load, write: (call) => { letter.elements.to.value = call; letter.scrollIntoView({ block: 'center' }); letter.elements.subject.focus(); } };
}
