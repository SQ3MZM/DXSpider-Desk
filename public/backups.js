// Settings backups: the list, clean-up and restoring single files. Loads only when the tab is opened.
import { locale, t } from './i18n.js';
import { api, ask as askIn, el, message, size, table } from './api.js';

const STATES = { TAKI: t('taki sam jak teraz'), INNY: t('inny niż teraz'), BRAK: t('teraz go nie ma') };
const label = (file) => (file === 'local_cmd/crontab' ? t('crontab (automatyczne łączenie)') : t`skrypt połączenia ${file.slice(8).toUpperCase()}`);

export function startBackups({ view }) {
  const info = view.querySelector('#backupsInfo');
  const place = view.querySelector('#backupsTable');
  const ask = view.querySelector('#backupsAsk');
  const files = view.querySelector('#backupsFiles');
  const [make, clean, drop] = view.querySelectorAll('.head button');
  const auto = view.querySelector('#autoBackup');
  let old = [];
  let items = [];
  const picked = new Set();

  const buttons = (off) => view.querySelectorAll('button').forEach((b) => { b.disabled = off || b.className === 'done'; });
  // One thing at a time: buttons are disabled while work is in progress.
  async function work(text, job) {
    buttons(true);
    info.textContent = text;
    info.className = '';
    try { await job(); } catch (e) { info.textContent = message(e); info.className = 'bad'; }
    buttons(false);
    clean.disabled = !old.length;
    count();
  }
  function count() {
    drop.textContent = t`Usuń zaznaczone${picked.size ? ` (${picked.size})` : ''}`;
    drop.disabled = !picked.size;
  }
  const confirm = (question, yes) => askIn(ask, question, yes);

  async function refresh(done = '') {
    const r = await api('/api/backups', {});
    items = r.items;
    view.querySelector('#backupsWhere').textContent = t`Leżą na serwerze w ${r.where}.`;
    auto.checked = r.auto.on;
    view.querySelector('#autoInfo').textContent = t`Działa tylko, gdy program jest włączony i połączony z tym nodem. Starych kopii nie kasuje. ${r.auto.last ? t`Ostatnio pobrana: ${new Date(r.auto.last).toLocaleString(locale())}.` : t('Nic jeszcze nie pobrano.')}${r.auto.error ? t` Ostatnia próba się nie udała: ${r.auto.error}` : ''}`;
    old = items.slice(r.keep);
    picked.clear();
    const total = r.items.reduce((s, x) => s + x.size, 0);
    info.textContent = t`${done}${done && ' '}Kopii: ${r.items.length}, razem ${size(total)}. Wolne miejsce na serwerze: ${size(r.free)}. Na tym komputerze: ${r.items.filter((x) => x.here).length}, w katalogu ${r.folder}.`;
    clean.textContent = t`Usuń starsze niż ${r.keep} najnowszych${old.length ? ` (${old.length})` : ''}`;
    place.replaceChildren(r.items.length ? table(['', t('Data'), t('Rozmiar'), t('Zrobiona przed'), ''], r.items.map((x) => {
      const b = el('button', { type: 'button', ariaLabel: t`Pokaż kopię z ${new Date(x.time).toLocaleString(locale())}` }, t('Pokaż'));
      b.onclick = () => open(x);
      const get = el('button', { type: 'button', disabled: x.here, className: x.here ? 'done' : '', ariaLabel: t`Pobierz kopię z ${new Date(x.time).toLocaleString(locale())}` }, x.here ? t('Pobrana') : t('Pobierz'));
      get.onclick = () => work(t('Pobieram kopię…'), async () => { const done = await api('/api/backup-get', { name: x.name }); await refresh(done.text); });
      const box = el('input', { type: 'checkbox', ariaLabel: t`Zaznacz kopię z ${new Date(x.time).toLocaleString(locale())}` });
      // Changing the selection cancels a question that may already be on the screen.
      box.onchange = () => { if (box.checked) picked.add(x.name); else picked.delete(x.name); ask.replaceChildren(); count(); };
      return el('tr', {}, el('td', {}, box), el('td', {}, new Date(x.time).toLocaleString(locale())), el('td', {}, size(x.size)), el('td', {}, x.reason), el('td', { className: 'actions' }, b, get));
    })) : el('p', {}, t('Nie ma jeszcze żadnej kopii.')));
  }

  const open = (x) => work(t('Zaglądam do kopii…'), async () => {
    ask.replaceChildren();
    const { files: list } = await api('/api/backup-files', { name: x.name });
    files.replaceChildren(el('h4', {}, t`Kopia z ${new Date(x.time).toLocaleString(locale())}`), list.length ? table([t('Plik'), t('Porównanie'), ''], list.map((f) => {
      const cells = [el('td', {}, label(f.file)), el('td', {}, STATES[f.state]), el('td', {})];
      if (f.state !== 'TAKI') {
        const b = el('button', { type: 'button', ariaLabel: t`Przywróć ${label(f.file)}` }, t('Przywróć'));
        b.onclick = () => confirm(t`Przywrócić ${label(f.file)} z kopii z ${new Date(x.time).toLocaleString(locale())}? ${f.file === 'local_cmd/crontab' ? t('Cofnie to wszystkie zmiany w crontabie zrobione po tej kopii, także ręczne.') : t('Wraca tylko skrypt. Konta noda w bazie ani wpisu w crontabie to nie przywraca.')} Przedtem program zrobi nową kopię, a obecny plik zostanie jako .bak.`,
          () => work(t('Przywracam…'), async () => { const r = await api('/api/restore', { name: x.name, file: f.file, confirmed: true }); files.replaceChildren(); await refresh(r.text); }));
        cells[2].append(b);
      }
      return el('tr', {}, ...cells);
    })) : el('p', {}, t('W tej kopii nie ma skryptów połączeń ani crontaba.')), el('p', { className: 'hint' }, t('Bazy użytkowników nie przywraca się stąd, bo trzeba do tego zatrzymać DXSpidera. Instrukcja jest w środku kopii.')));
    info.textContent = '';
    files.scrollIntoView({ block: 'nearest' });
  });

  auto.onchange = () => work(t('Zapisuję…'), async () => { const r = await api('/api/auto-backup', { on: auto.checked }); await refresh(r.text); });
  make.onclick = () => work(t('Robię kopię…'), async () => { await api('/api/backup', {}); await refresh(t('Kopia gotowa.')); });
  clean.onclick = () => {
    const going = old;
    confirm(t`Usunąć na zawsze najstarsze kopie? Liczba: ${going.length}, razem ${size(going.reduce((s, x) => s + x.size, 0))}, z dni od ${new Date(going.at(-1).time).toLocaleString(locale())} do ${new Date(going[0].time).toLocaleString(locale())}. Tego nie da się cofnąć.`,
      () => work(t('Usuwam…'), async () => { const r = await api('/api/backup-clean', { names: going.map((x) => x.name), confirmed: true }); files.replaceChildren(); await refresh(r.text); }));
  };
  drop.onclick = () => {
    const going = items.filter((x) => picked.has(x.name));
    const warn = going.length === items.length ? t(' UWAGA: to wszystkie kopie, nie zostanie żadna.') : going.includes(items[0]) ? t(' UWAGA: jest wśród nich najnowsza kopia.') : '';
    confirm(t`Usunąć na zawsze zaznaczone kopie? Liczba: ${going.length}, razem ${size(going.reduce((s, x) => s + x.size, 0))}: ${going.slice(0, 10).map((x) => new Date(x.time).toLocaleString(locale())).join('; ')}${going.length > 10 ? t` i ${going.length - 10} starszych` : ''}. Tego nie da się cofnąć.${warn}`,
      () => work(t('Usuwam…'), async () => { const r = await api('/api/backup-clean', { names: going.map((x) => x.name), confirmed: true, chosen: true }); files.replaceChildren(); await refresh(r.text); }));
  };
  return { load: () => work(t('Czytam listę kopii…'), async () => { ask.replaceChildren(); files.replaceChildren(); await refresh(); }) };
}
