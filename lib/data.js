// Katalog danych programu na tym komputerze: dziennik, odciski serwerów, ustawienia.
// Program z instalatora trzyma go poza swoim katalogiem, żeby przetrwał aktualizację i odinstalowanie.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url));
export const dataFile = (name) => join(DATA, name);
export const makeData = () => mkdir(DATA, { recursive: true });
