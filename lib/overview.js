// Overview of all partners: one query for scripts, crontab and history, then each partner is assessed separately.
import { t } from '../public/i18n.js';
import { sessions } from './history.js';

const YEAR_HALF = 180 * 24 * 3600;

export function overviewCommand(root) {
  const files = 'local_data/log/*/*.dat data/log/*/*.dat';
  return `cd ${root} && { grep -HiE '^[[:space:]]*co[a-z]*[[:space:]]+(telnet|ssh)[[:space:]]' connect/* 2>/dev/null; echo '=====CRON'; grep -hiE '^[^#]*start_connect' local_cmd/crontab 2>/dev/null; echo '=====HISTORIA'; LC_ALL=C nice grep -ahiE '\\^DXProt\\^[A-Z0-9-]+ +(connected from|disconnected)' ${files} 2>/dev/null | sort -n | uniq | tail -n 40000; echo '=====KONIEC'; }`;
}

export function overview(raw, { partners, links }) {
  if (!raw.includes('=====KONIEC')) return null;
  const [scripts, rest] = raw.split('=====CRON');
  const [cron, text] = rest.split('=====HISTORIA');
  const targets = new Map(scripts.split('\n').flatMap((l) => { const m = /^connect\/([^:]+):\s*co\w*\s+(telnet|ssh)\s+(\S+)(?:\s+(\d+))?/i.exec(l.trim()); return m ? [[m[1].toUpperCase(), `${m[2].toLowerCase() === 'ssh' ? 'ssh ' : ''}${[m[3], m[4]].filter(Boolean).join(':')}`]] : []; }));
  const auto = new Set([...cron.matchAll(/start_connect\s*\(\s*['"]([^'"]+)/gi)].map((m) => m[1].toUpperCase()));
  const past = sessions(text);
  return [...partners].sort().map((call) => {
    const last = past.get(call)?.at(-1);
    return { call, linked: links.some((l) => l.call === call), target: targets.get(call) ?? '', auto: auto.has(call), last: last ? (last.to ?? last.from) : null };
  }).sort((a, b) => a.linked - b.linked);
}

export function advise({ state, cause, script, auto, last }, now = Date.now() / 1000) {
  if (state === 'linked') return t('Nic, działa.');
  if (state === 'moved') return t('Działa pod innym adresem z katalogu. Potwierdź go z operatorem i zmień adres.');
  if (state === 'blocked') return t('Odpowiada, ale nie Twojemu serwerowi. Sprawdź zaporę albo zapytaj operatora o blokadę IP.');
  if (state === 'address') return t('Node działa, ale adres ze skryptu nie odpowiada. Zapytaj operatora o nowy.');
  if (state === 'up') {
    if (!script) return t('Działa, a to on łączy się do Ciebie. Zapytaj operatora, czy ma ustawiony link.');
    if (cause === 'rejected') return t('Działa, ale odrzuca logowanie. Sprawdź hasło i czy partner ma dodany Twój node.');
    if (cause === 'hostkey') return t('Działa, ale zmienił się jego odcisk SSH. Potwierdź nowy odcisk z operatorem, zanim cokolwiek zmienisz.');
    if (cause === 'local') return t('Działa, ale SSH na Twoim nodzie nie jest gotowe. Sprawdź u siebie nasłuch SSH.');
    if (cause === 'script') return t('Działa, ale skrypt nie rozpoznaje powitania. Popraw skrypt połączenia.');
    if (!auto) return t('Działa, ale automatyczne łączenie jest wyłączone.');
    return t('Działa. Spróbuj połączyć ręcznie: connect.');
  }
  const old = last && now - last > YEAR_HALF;
  if (state === 'down') return old ? t('Nie działa i dawno go nie było. Zapytaj operatora albo usuń.') : t('Nie odpowiada. Poczekaj albo napisz do operatora.');
  return old || !last ? t('Nie znam jego adresu i dawno go nie było. Zapytaj operatora albo usuń.') : t('Nie znam jego adresu, bo to on łączy się do Ciebie. Zapytaj operatora.');
}
