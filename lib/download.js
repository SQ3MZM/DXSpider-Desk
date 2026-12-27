// Pobranie kopii ustawień z serwera na ten komputer. W kopii są hasła, więc leży w katalogu domowym, a nie w Dokumentach, które Windows często wysyła do OneDrive.
import { t } from '../public/i18n.js';
import { NAME, folderOf } from './backup.js';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Kto pobierał kopie przed zmianą nazwy programu, ma je dalej w tym samym miejscu.
const EARLIER = join(homedir(), 'Cluster Agent kopie');
export const FOLDER = process.env.BACKUP_DIR || (existsSync(EARLIER) ? EARLIER : join(homedir(), 'DXSpider Desk kopie'));

export const place = (node) => join(FOLDER, node);
// Najpierw pliki z katalogu noda; starsza wersja programu zapisywała wszystko razem.
export const localBackups = async (node) => new Set((await Promise.all([place(node), FOLDER].map((d) => readdir(d).catch(() => [])))).flat());
// Kiedy ostatnio coś pobrano dla tego noda (ms) albo 0.
export async function lastDownload(node) {
  const names = (await readdir(place(node)).catch(() => [])).filter((n) => NAME.test(n));
  const times = await Promise.all(names.map(async (n) => (await stat(join(place(node), n))).mtimeMs));
  return Math.max(0, ...times);
}
// Nazwa musi być wcześniej sprawdzona (NAME w lib/backup.js).
export const sendCommand = (root, name) => `cat "$HOME/${folderOf(root)}/${name}"`;
export const sumCommand = (root, name) => `sha256sum "$HOME/${folderOf(root)}/${name}" | cut -c1-64`;

// Zapis pod roboczą nazwą i dopiero po zgodności sumy pod właściwą: urwane pobranie nie udaje dobrej kopii.
export async function save(stream, node, name, sum) {
  const folder = place(node);
  await mkdir(folder, { recursive: true });
  const temporary = join(folder, `${name}.pobieranie`);
  const hash = createHash('sha256');
  let size = 0;
  try {
    await pipeline(stream, new Transform({ transform(d, _e, next) { hash.update(d); size += d.length; next(null, d); } }), createWriteStream(temporary, { mode: 0o600 }));
    if (!size || hash.digest('hex') !== sum) throw new Error(t('Pobrany plik różni się od tego na serwerze.'));
    await rename(temporary, join(folder, name));
  } catch (e) { await rm(temporary, { force: true }); throw e; }
  return { path: join(folder, name), size };
}
