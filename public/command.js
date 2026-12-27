// A custom DXSpider command. Loads only when the tab is opened.
import { t } from './i18n.js';
import { api, ask, el, message } from './api.js';

export function startCommand({ view }) {
  const form = view.querySelector('form');
  const input = form.elements.command;
  const question = view.querySelector('#commandAsk');
  const info = view.querySelector('#commandInfo');
  const place = view.querySelector('#commandLog');
  const past = [];
  let at = 0;
  let working = false;

  async function send(command, confirmed = false) {
    if (working) return;
    working = true;
    question.replaceChildren();
    info.textContent = confirmed ? t('Wykonuję… Może to potrwać do pół minuty, bo DXSpider ogranicza częste logowanie.') : t('Pytam DXSpidera…');
    try {
      const r = await api('/api/command', { command, confirmed });
      info.textContent = '';
      if (r.confirm) ask(question, r.confirm, () => send(command, true));
      else {
        place.prepend(el('article', {}, el('h4', {}, r.command), el('pre', {}, r.lines.join('\n') || (r.sysop ? t('DXSpider nic nie odpowiedział. Przy wielu komendach to znaczy, że się udało.') : t('Nic nie znaleziono.')))));
        while (place.children.length > 20) place.lastChild.remove();
        input.value = '';
        input.focus();
      }
    } catch (e) { info.textContent = message(e); }
    working = false;
  }
  form.addEventListener('submit', () => {
    const command = input.value.trim();
    if (command && !working) { if (past.at(-1) !== command) past.push(command); at = past.length; }
    send(command);
  });
  // The arrow keys bring back earlier commands; the history is gone once the tab is closed.
  input.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step || !past.length) return;
    e.preventDefault();
    at = Math.min(past.length, Math.max(0, at + step));
    input.value = past[at] ?? '';
  });
  return { load: () => input.focus() };
}
