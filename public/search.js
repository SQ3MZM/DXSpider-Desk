// „Szukaj w internecie”: zwykły odnośnik, więc wyniki otwierają się w przeglądarce i nic nie wychodzi bez kliknięcia.
import { el } from './api.js';
import { t } from './i18n.js';

// Z treści błędu zostaje to, po czym da się coś znaleźć. Hasła, adresy, katalogi i znaki nie idą do wyszukiwarki.
export function searchable(text) {
  return text
    .replace(/(passw|passphrase|has[łl]o).*/is, ' ')
    .replace(/\S+@\S+/g, ' ')
    .replace(/(?<![\w/])\/(?:[^\s/]+\/)*/g, ' ')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b(:\d+)?/g, ' ')
    .replace(/(?<![\w:])(?=[\da-f]*:[\da-f]*:)[\da-f:.]{3,}(?![\w:])/gi, ' ')
    .replace(/\b[\w-]+(\.[\w-]+)*\.[a-z]{2,}\b(:\d+)?/gi, (all) => (/^\w+\.pm$|^(cluster|console)\.pl$/i.test(all) ? all : ' '))
    .replace(/\b\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-\d{1,2})?\b/gi, ' ')
    .replace(/\*{3,}|["'`|<>]+/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 150);
}
export const searchUrl = (words) => `https://www.google.com/search?q=${encodeURIComponent(words)}`;
const searchLink = (words) => el('a', { href: searchUrl(words), target: '_blank', rel: 'noreferrer', className: 'search' }, t('Szukaj w internecie'));
export const aboutNode = (call) => searchLink(`"${call}" DX cluster node`);
export const aboutError = (text) => searchLink(`DXSpider ${searchable(text)}`);
