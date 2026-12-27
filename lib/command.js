// Any DXSpider command typed by the sysop.
// Read-only ones go through the viewer session, without asking. Any other needs consent and is sent under the sysop's callsign.
import { t } from '../public/i18n.js';
const READING = /^(sho?w?\/\w+(\/[\w-]+)?|links|who|apropos|help|uptime)( .*)?$/i;

export function readCommand(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { error: t('Wpisz komendę, np. show/node.') };
  if (text.length > 240 || /[\x00-\x1f\x7f]/.test(text)) return { error: t('Komenda musi być jednym wierszem, najwyżej 240 znaków.') };
  // DXSpider understands abbreviations and ignores repeated "/".
  const word = text.split(/\s+/)[0].replace(/\/+/g, '/').toLowerCase();
  if (/^shut/.test(word)) return { error: t('Do tego służy przycisk „Uruchom ponownie DXSpidera” w zakładce Stan serwera. Sprawdza najpierw, czy DXSpider sam wstanie.') };
  if (/^(se(nd?)?|s[pb]?|rep(ly?)?)(\/|$)/.test(word)) return { error: t('Ta komenda pyta o temat i treść. Wiadomości wyślesz w zakładce Wiadomości.') };
  if (/^(b|by|bye|q|qu|qui|quit|e|ex|exi|exit)$/.test(word)) return { error: t('Tu nie trzeba się wylogowywać. Program robi to sam.') };
  const reading = READING.test(text);
  const warning = /^export_/.test(word) ? t(' UWAGA: export_users kasuje przy okazji konta dawno nieaktywne.') : /^(delete|clear|kill|unset)/.test(word) ? t(' UWAGA: to może coś trwale usunąć.') : '';
  // A password in a command never reaches the action log.
  const safe = /pas/i.test(text) ? `${text.split(/\s+/).slice(0, 2).join(' ')} …` : text;
  return { text, reading, warning, safe };
}

export const notAllowed = (lines) => lines.some((l) => /^\W*Not Allowed\W*$/i.test(l));
export const hideAnswer = (line) => line.replace(/(pass(?:wd|word|phrase)?\w*['"]?\s*(?:=>|[:=])\s*).+/i, '$1***');
