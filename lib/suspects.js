// Suspicious spots. These are only hints: a human always decides whether to block.
import { t } from '../public/i18n.js';
import { base } from './spots.js';

// Amateur bands in kHz, with the widest limits of all regions, so that nobody is accused over spots from other countries.
const BANDS = [[135.7, 137.8], [472, 479], [1800, 2000], [3500, 4000], [5250, 5450], [7000, 7300], [10100, 10150], [14000, 14350], [18068, 18168], [21000, 21450], [24890, 24990], [28000, 29700],
  [40000, 45000], [50000, 54000], [69900, 71000], [144000, 148000], [219000, 225000], [420000, 450000], [902000, 928000], [1240000, 1300000], [2300000, 2450000], [3300000, 3500000], [5650000, 5925000], [10000000, 10500000], [24000000, Infinity]];
export const inBand = (khz) => BANDS.some(([low, high]) => khz >= low && khz <= high);

const SELF = 3;
const SAME = 5;
const SAME_TIME = 1800;
const FLOOD = 20;
const FLOOD_TIME = 300;

// The largest number of spots in any time window; times ascending.
function densest(times, span) {
  let best = 0;
  for (let a = 0, b = 0; b < times.length; b++) {
    while (times[b] - times[a] > span) a++;
    best = Math.max(best, b - a + 1);
  }
  return best;
}

// SP0ABC/P, DL/SP0ABC and SP0ABC-1 are still the same person.
const isSelf = (call, dx) => dx.replace(/-\d+$/, '').split('/').includes(call);

export function suspects(spots) {
  const people = new Map();
  for (const s of spots) {
    // Automatic stations (RBN, skimmers) end with "-#" and send a lot by design.
    if (s.by.endsWith('#')) continue;
    const who = base(s.by);
    if (!people.has(who)) people.set(who, []);
    people.get(who).push(s);
  }
  const out = [];
  for (const [call, list] of people) {
    const times = (l) => l.map((s) => s.time).sort((a, b) => a - b);
    const reasons = [];
    const self = list.filter((s) => isSelf(call, s.dx));
    if (self.length >= SELF) reasons.push(t`spotuje sam siebie: ${self.length} razy`);
    const off = list.filter((s) => !inBand(s.freq));
    if (off.length) reasons.push(t`poza pasmami amatorskimi: ${[...new Set(off.map((s) => `${s.freq} kHz`))].slice(0, 3).join(', ')}${off.length > 1 ? t` (${off.length} razy)` : ''}`);
    const same = new Map();
    for (const s of list) if (!isSelf(call, s.dx)) same.set(s.dx, [...(same.get(s.dx) ?? []), s]);
    for (const [dx, l] of same) { const n = densest(times(l), SAME_TIME); if (n >= SAME) reasons.push(t`w kółko ${dx}: ${n} razy w pół godziny`); }
    const n = densest(times(list), FLOOD_TIME);
    if (n >= FLOOD) reasons.push(t`zalewa listę: ${n} spotów w 5 minut`);
    if (reasons.length) out.push({ call, count: list.length, last: Math.max(...list.map((s) => s.time)), reasons });
  }
  return out.sort((a, b) => b.reasons.length - a.reasons.length || b.last - a.last).slice(0, 30);
}
