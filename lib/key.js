// SSH private key from a file on this computer. Its content never reaches the action log, messages or the browser.
import { t } from '../public/i18n.js';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import ssh2 from 'ssh2';

export const knownKeys = () => ['id_ed25519', 'id_ecdsa', 'id_rsa'].map((f) => join(homedir(), '.ssh', f)).filter((f) => existsSync(f));

// Returns { key } or { error } with a sentence for the user.
export async function readKey(raw, passphrase) {
  const path = String(raw ?? '').trim().replace(/^"(.*)"$/, '$1').replace(/^~(?=[/\\])/, homedir());
  if (!path || !isAbsolute(path) || /^[/\\]{2}/.test(path)) return { error: t('Podaj pełną ścieżkę do pliku klucza na tym komputerze.') };
  let text;
  try {
    const s = await stat(path);
    if (!s.isFile() || s.size > 100000) return { error: t('To nie jest plik klucza SSH.') };
    text = await readFile(path, 'utf8');
  } catch { return { error: t('Nie mogę odczytać pliku klucza. Sprawdź ścieżkę.') }; }
  if (/^PuTTY-User-Key-File-3/.test(text)) return { error: t('To nowszy format PuTTY. Otwórz klucz w PuTTYgen i zapisz go przez Conversions, Export OpenSSH key.') };
  const parsed = [ssh2.utils.parseKey(text, passphrase || undefined)].flat()[0];
  if (parsed instanceof Error) {
    if (/no passphrase/i.test(parsed.message)) return { error: t('Ten klucz jest zaszyfrowany. Wpisz jego hasło.') };
    if (/passphrase|decrypt|integrity|MAC/i.test(parsed.message)) return { error: t('Złe hasło klucza.') };
    return { error: t('Nie rozpoznaję tego pliku jako klucza SSH.') };
  }
  if (!parsed?.isPrivateKey()) return { error: t('To klucz publiczny. Wskaż plik klucza prywatnego, zwykle bez końcówki .pub.') };
  return { key: text };
}
