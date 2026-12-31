/** `npm run backup`: copia la base en caliente a `datos/respaldos/`, sin parar ningún Peaje. */
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { carpetaDeDatos } from '../src/config.ts';
import { rutaDeLaBase } from '../src/datos/base.ts';

const carpeta = carpetaDeDatos(process.env);
const destino = join(carpeta, 'respaldos', `peaje-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
mkdirSync(join(carpeta, 'respaldos'), { recursive: true, mode: 0o700 });
const base = new DatabaseSync(rutaDeLaBase(carpeta), { readOnly: true, timeout: 5000 });
base.prepare('VACUUM INTO ?').run(destino);
base.close();
chmodSync(destino, 0o600);
console.log(destino);
