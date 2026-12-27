// Builds spot filter rules from the form fields. Used both by the page and by the program before sending.
import { t } from './i18n.js';
export const BANDS = ['160m', '80m', '60m', '40m', '30m', '20m', '17m', '15m', '12m', '10m', '6m', '4m', '2m', '70cm'];
export const MODES = { get ft() { return t('FT8 i FT4'); }, cw: 'CW', ssb: 'SSB', rtty: 'RTTY' };
// CQ zones, so the continent borders are approximate.
export const AREAS = { get any() { return [t('Cały świat'), '']; }, get eu() { return [t('Europa'), '14,15,16,20,40']; }, get na() { return [t('Ameryka Północna'), '1-8']; }, get sa() { return [t('Ameryka Południowa'), '9-13']; }, get as() { return [t('Azja'), '17-26']; }, get af() { return [t('Afryka'), '33-39']; }, get oc() { return [t('Oceania'), '27-32']; } };
const FT = 'on all/ft8,all/ft4 or info ft8,ft4';
const picked = (x, allowed) => (Array.isArray(x) ? [...new Set(x)].filter((v) => allowed.includes(v)) : []);

export function rules(input) {
  const modes = picked(input.modes, Object.keys(MODES));
  const bands = picked(input.bands, BANDS);
  const area = Object.hasOwn(AREAS, input.area) ? input.area : 'any';
  const countries = String(input.countries ?? '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (countries.length > 30 || countries.some((c) => !/^(?=.*[A-Z])[A-Z0-9]{1,4}$/.test(c))) return { error: t('Kraje podaj jako początki znaków, np. SP, DL, 9A.') };
  const others = modes.filter((m) => m !== 'ft').map((m) => `all/${m}`);
  const reject = [...(modes.includes('ft') ? [FT] : []), ...(others.length ? [`on ${others.join(',')}`] : [])].join(' or ');
  const zones = AREAS[area][1].replace(/(\d+)-(\d+)/g, (_, a, b) => Array.from({ length: b - a + 1 }, (_x, i) => +a + i).join(','));
  const accept = [bands.length && bands.length < BANDS.length ? `on ${bands.join(',')}` : '', zones && `by_zone ${zones}`, countries.length ? `call_dxcc ${countries.join(',')}` : ''].filter(Boolean).join(' and ');
  return { reject, accept, countries };
}

// Who and in which direction; returns null for bad input.
export function filterTarget({ call: raw, direction }) {
  const text = String(raw ?? '').trim();
  const call = /^(node|user)_default$/i.test(text) ? text.toLowerCase() : text.toUpperCase();
  if (!/^(\d?[A-Z]{1,2}\d{1,5}[A-Z]{1,8}(-[1-9]\d?)?|(node|user)_default)$/.test(call) || !['out', 'in'].includes(direction)) return null;
  return { call, input: direction === 'in' ? ' input' : '' };
}
