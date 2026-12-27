// The program's data directory on this computer: action log, server fingerprints, settings.
// The installed program keeps it outside its own directory, so that it survives updates and uninstalling.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url));
export const dataFile = (name) => join(DATA, name);
export const makeData = () => mkdir(DATA, { recursive: true });
