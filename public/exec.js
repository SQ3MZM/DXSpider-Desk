// The "Run" button. Sends the form fields; the commands are built and checked by the application server.
import { headers, t } from './i18n.js';
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let job = null;
let signature = '';
let running = false;
let withoutBackup = false;

export function setForm(next, visible = true, wait = '') {
  if (running) return;
  const sig = JSON.stringify(next);
  $('#exec').hidden = !visible;
  $('#execRun').disabled = !next;
  $('#execHint').textContent = wait || (next ? t('Program wykona komendy widoczne poniżej. Możesz też skopiować je i wkleić ręcznie.') : t('Przycisk włączy się, gdy uzupełnisz pola wymienione poniżej.'));
  job = next;
  // The result stays on the screen until someone changes the form.
  if (sig === signature) return;
  signature = sig;
  $('#execLog').replaceChildren();
  $('#execConfirm').hidden = true;
}

function show(r) {
  const list = el('ol', {}, ...r.results.map((x) => el('li', { className: x.ok ? 'ok' : 'bad' }, `${x.ok ? '✓' : '✕'} ${x.title}`, el('small', {}, x.answer))));
  const done = r.ok ? t('Gotowe, wszystkie kroki wykonane.') : t`Zatrzymano na błędzie.${r.error ? ` ${r.error}` : ''}`;
  $('#execLog').replaceChildren(el('p', { className: r.ok ? '' : 'bad' }, done), ...(r.backup ? [el('p', { className: 'hint' }, t`Kopia sprzed zmiany: ${r.backup}`)] : []), list,
    ...(r.skipped.length ? [el('p', {}, t`Niewykonane: ${r.skipped.join('; ')}`)] : []),
    ...(r.linked === undefined ? [] : [el('p', {}, r.linked ? t('Node się połączył.') : t('Node jeszcze się nie połączył. Program na serwerze będzie próbował co 10 minut; stan zobaczysz na mapie.'))]));
}

async function execute(confirmed) {
  if (running || !job) return;
  running = true;
  const sent = job;
  const locked = [...document.querySelectorAll('form :is(input, select, button), nav button, #execRun')].filter((x) => !x.disabled);
  locked.forEach((x) => { x.disabled = true; });
  $('#execConfirm').hidden = true;
  $('#execLog').replaceChildren(el('p', {}, t('Wykonuję… Nie zamykaj programu. Przy kilku zmianach pod rząd potrwa to do pół minuty, bo DXSpider blokuje zbyt częste logowanie.')));
  try {
    const res = await fetch('/api/execute', { method: 'POST', headers: headers(), body: JSON.stringify({ ...sent, confirmed, withoutBackup: confirmed && withoutBackup }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    $('#execLog').replaceChildren();
    withoutBackup = Boolean(data.withoutBackup);
    if (data.confirm) { $('#execQuestion').textContent = data.confirm; $('#execConfirm').hidden = false; } else show(data);
  } catch (e) {
    $('#execLog').replaceChildren(el('p', { className: 'bad' }, e instanceof TypeError ? t('Utracono kontakt z programem. Sprawdź w pliku dziennik.log, co zostało wykonane.') : e.message));
  } finally {
    locked.forEach((x) => { x.disabled = false; });
    running = false;
  }
}

$('#execRun').onclick = () => execute(false);
$('#execYes').onclick = () => execute(true);
$('#execNo').onclick = () => { $('#execConfirm').hidden = true; };
