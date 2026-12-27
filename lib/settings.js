// Ustawienia programu na tym komputerze (settings.json w katalogu danych). Bez haseł.
import { readFile, writeFile } from 'node:fs/promises';
import { dataFile, makeData } from './data.js';

const file = () => process.env.SETTINGS || dataFile('settings.json');
export async function readSettings() {
  try { const s = JSON.parse(await readFile(file(), 'utf8')); return s && typeof s === 'object' ? s : {}; } catch { return {}; }
}
export async function changeSettings(change) {
  const s = await readSettings();
  change(s);
  await makeData();
  await writeFile(file(), JSON.stringify(s, null, 2));
}
