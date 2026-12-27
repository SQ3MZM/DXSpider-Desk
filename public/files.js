// Editor of the crontab and startup script, and the files set aside. Loads only when the tab is opened.
import { locale, t } from './i18n.js';
import { api, ask, el, message, size, table } from './api.js';
import { review } from './crontab.js';

const HINTS = {
  crontab: t('Zadania DXSpidera: minuta, godzina, dzień, miesiąc, dzień tygodnia, polecenie. Czas UTC, chyba że plik mówi inaczej. DXSpider wczyta zmiany sam w ciągu minuty.'),
  startup: t('Komendy wykonywane przy każdym starcie DXSpidera. Zmiany zadziałają dopiero po jego restarcie.'),
};

export function startFiles({ view }) {
  const form = view.querySelector('form');
  const f = form.elements;
  const question = view.querySelector('#filesAsk');
  const info = view.querySelector('#filesInfo');
  const place = view.querySelector('#parked');
  const every = view.querySelector('#parkedAll');
  const dropPicked = view.querySelector('#parkedDrop');
  const picked = new Set();
  let boxes = [];
  let mark = null;
  let original = '';
  let opened = '';
  let working = false;

  // Remarks about what is in the field now. The button changes only the field; saving is up to the user.
  const notes = view.querySelector('#fileNotes');
  function remarks() {
    const r = opened === 'crontab' ? review(f.text.value) : { notes: [] };
    if (!r.notes.length) { notes.replaceChildren(); return; }
    const fix = el('button', { type: 'button' }, t('Popraw w edytorze'));
    fix.onclick = () => { f.text.value = r.fixed; remarks(); info.textContent = t('Poprawione w polu poniżej. Przejrzyj i kliknij „Zapisz na serwerze”.'); info.scrollIntoView({ block: 'center' }); };
    notes.replaceChildren(...r.notes.map((x) => el('p', {}, x)), fix);
  }
  f.text.addEventListener('change', remarks);

  async function open() {
    mark = null;
    view.querySelector('#fileHint').textContent = HINTS[f.file.value];
    try {
      const r = await api('/api/file', { file: f.file.value });
      ({ mark } = r);
      opened = f.file.value;
      original = r.text;
      f.text.value = r.text;
      info.textContent = mark === 'brak' ? t('Tego pliku jeszcze nie ma. Powstanie po zapisaniu.') : '';
    } catch (e) { f.text.value = ''; info.textContent = message(e); }
    remarks();
  }

  function count() {
    dropPicked.textContent = t`Usuń zaznaczone${picked.size ? ` (${picked.size})` : ''}`;
    dropPicked.disabled = !picked.size;
    every.disabled = !boxes.length;
    every.textContent = boxes.length && picked.size === boxes.length ? t('Odznacz wszystkie') : t('Zaznacz wszystkie');
  }
  // Changing the selection cancels a question that may already be on the screen.
  function pick(box, name, on) {
    box.checked = on;
    if (on) picked.add(name); else picked.delete(name);
    question.replaceChildren();
    count();
  }
  every.onclick = () => { const on = picked.size < boxes.length; boxes.forEach(([box, name]) => pick(box, name, on)); };
  dropPicked.onclick = () => send('/api/park-drop', { files: [...picked] });

  async function parked() {
    picked.clear();
    boxes = [];
    try {
      const { files } = await api('/api/parked', {});
      place.replaceChildren(files.length ? table(['', t('Plik'), t('Rozmiar'), t('Zmieniony'), ''], files.map((x) => {
        const back = el('button', { type: 'button', ariaLabel: t`Przywróć ${x.file}` }, t('Przywróć'));
        const drop = el('button', { type: 'button', ariaLabel: t`Skasuj ${x.file}` }, t('Skasuj'));
        back.onclick = () => send('/api/unpark', { file: x.file });
        drop.onclick = () => send('/api/park-drop', { files: [x.file] });
        const box = el('input', { type: 'checkbox', ariaLabel: t`Zaznacz ${x.file}` });
        box.onchange = () => pick(box, x.file, box.checked);
        boxes.push([box, x.file]);
        return el('tr', {}, el('td', {}, box), el('td', {}, x.file), el('td', {}, size(x.size)), el('td', {}, new Date(x.time).toLocaleString(locale())), el('td', { className: 'actions' }, back, drop));
      })) : el('p', {}, t('Nie ma odłożonych plików.')));
    } catch (e) { place.replaceChildren(el('p', {}, message(e))); }
    count();
  }

  async function send(path, input, confirmed = false) {
    if (working) return;
    working = true;
    info.textContent = '';
    try {
      const r = await api(path, { ...input, confirmed });
      if (r.confirm) { ask(question, r.confirm, () => send(path, input, true)); question.scrollIntoView({ block: 'center' }); }
      else {
        // After restoring from .bak the open file may be different; unsaved changes are left alone.
        if (path === '/api/file-save' || f.text.value === original) await open();
        await parked();
        info.textContent = r.text;
        info.scrollIntoView({ block: 'center' });
      }
    } catch (e) { info.textContent = message(e); info.scrollIntoView({ block: 'center' }); }
    working = false;
  }

  f.file.addEventListener('change', () => {
    if (f.text.value === original) return void open();
    const next = f.file.value;
    f.file.value = opened;
    ask(question, t('Masz niezapisane zmiany. Porzucić je i otworzyć drugi plik?'), () => { f.file.value = next; open(); });
  });
  form.addEventListener('submit', () => (mark ? send('/api/file-save', { file: opened, text: f.text.value, mark }) : open()));
  return { load: () => { question.replaceChildren(); if (!mark || f.text.value === original) open(); parked(); } };
}
