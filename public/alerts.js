// Notifications when a link goes down. Short drops are skipped, because links often come back by themselves after a moment.
import { locale, t } from './i18n.js';
import { el } from './api.js';

const read = () => { try { return localStorage.getItem('alerts') === 'on'; } catch { return false; } };
const clock = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

export function startAlerts({ box, open, delay = 120000, comeback = 900000 }) {
  const button = box.querySelector('button');
  const info = box.querySelector('#alertsInfo');
  const list = box.querySelector('#alertsList');
  const waiting = box.querySelector('#alertsWaiting');
  const told = new Map();
  let wasOn = false;
  let on = read() && globalThis.Notification?.permission === 'granted';

  const label = () => {
    button.textContent = on ? t('Wyłącz powiadomienia') : t('Włącz powiadomienia');
    if (on) info.textContent = t('Dam znać, gdy linku nie będzie od 2 minut i gdy wróci. Działa tylko przy włączonym programie, otwartej karcie i połączeniu z serwerem.');
    else if (globalThis.Notification?.permission === 'denied') info.textContent = t('Przeglądarka blokuje powiadomienia. Odblokujesz je ikoną po lewej stronie adresu.');
    else info.textContent = t('Zerwane linki zobaczysz poniżej. Włącz powiadomienia, żeby Windows pokazał je także wtedy, gdy patrzysz na coś innego.');
  };
  const say = (title, body) => {
    if (!on) return;
    const n = new Notification(title, { body, tag: title });
    n.onclick = () => { window.focus(); n.close(); };
  };
  button.onclick = async () => {
    if (on) on = false;
    else if (globalThis.Notification) on = await Notification.requestPermission() === 'granted';
    try { localStorage.setItem('alerts', on ? 'on' : 'off'); } catch { /* not saved: lasts only until the tab is closed */ }
    label();
  };
  label();

  return (s) => {
    if (s.state !== 'on') {
      if (wasOn && s.reason) say(t('Utracono połączenie z serwerem'), s.reason);
      wasOn = false;
      told.clear();
      list.replaceChildren();
      waiting.textContent = '';
      return;
    }
    wasOn = true;
    const now = Date.now();
    const down = new Map((s.lost ?? []).filter((x) => now - x.since >= delay).map((x) => [x.call, x.since]));
    // After a DXSpider restart partners connect every few minutes or every dozen or so, depending on the crontab.
    const back = s.returning ?? [];
    const missing = new Map(back.filter((x) => now - x.since >= comeback).map((x) => [x.call, x.since]));
    const soon = back.filter((x) => !missing.has(x.call));
    waiting.textContent = soon.length ? t`Po restarcie DXSpidera czekam jeszcze na: ${soon.map((x) => x.call).join(', ')}. O ${clock(Math.max(...soon.map((x) => x.since)) + comeback)} pokażę, kto nie wrócił.` : '';
    for (const [call, since] of down) if (told.get(call) !== since) { told.set(call, since); say(t`Link padł: ${call}`, t`Brak połączenia od ${clock(since)}.`); }
    for (const [call, since] of missing) { down.set(call, since); if (told.get(call) !== since) { told.set(call, since); say(t`Nie wrócił po restarcie: ${call}`, t`DXSpider działa ponownie od ${clock(since)}.`); } }
    for (const call of [...told.keys()]) if (!down.has(call)) { told.delete(call); if (s.links.some((l) => l.call === call)) say(t`Link wrócił: ${call}`, t('Znowu połączony.')); }
    list.replaceChildren(...[...down].map(([call, since]) => {
      const b = el('button', { type: 'button', className: 'link' }, call);
      b.onclick = () => open(call);
      return el('li', { className: 'bad' }, b, missing.has(call) ? t` nie wrócił po restarcie o ${clock(since)}` : t` bez połączenia od ${clock(since)}`);
    }));
  };
}
