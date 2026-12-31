import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Cada posición lleva el esquema de la versión anterior a la siguiente. No se editan: se agrega otra. */
const MIGRACIONES = [
  `CREATE TABLE llaves (
     id INTEGER PRIMARY KEY,
     nombre TEXT NOT NULL UNIQUE,
     huella BLOB NOT NULL UNIQUE,
     pista TEXT NOT NULL,
     por_minuto INTEGER NOT NULL CHECK (por_minuto > 0),
     por_mes INTEGER NOT NULL CHECK (por_mes > 0),
     apagada INTEGER
   ) STRICT;
   CREATE TABLE uso (
     llave_id INTEGER NOT NULL REFERENCES llaves,
     dia TEXT NOT NULL,
     pasados INTEGER NOT NULL,
     frenados INTEGER NOT NULL,
     PRIMARY KEY (llave_id, dia)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE ventana (
     llave_id INTEGER NOT NULL REFERENCES llaves,
     n INTEGER NOT NULL,
     momento INTEGER NOT NULL,
     PRIMARY KEY (llave_id, n)
   ) STRICT, WITHOUT ROWID;`,
];

export const rutaDeLaBase = (carpeta: string): string => join(carpeta, 'peaje.db');

/**
 * Corre `trabajo` con el candado de escritura tomado desde el principio, así dos Peajes
 * nunca deciden sobre el mismo conteo.
 */
export const transaccion = <T>(base: DatabaseSync, trabajo: () => T): T => {
  base.exec('BEGIN IMMEDIATE');
  try {
    const resultado = trabajo();
    base.exec('COMMIT');
    return resultado;
  } catch (error) {
    if (base.isTransaction) base.exec('ROLLBACK');
    throw error;
  }
};

const pausa = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Cambiar a WAL no espera el `busy_timeout`: si otro Peaje está arrancando, se reintenta. */
const activarWal = (base: DatabaseSync, intentos = 100): void => {
  try {
    base.exec('PRAGMA journal_mode = WAL');
  } catch (error) {
    if (intentos <= 1) throw error;
    pausa(50);
    activarWal(base, intentos - 1);
  }
};

const migrar = (base: DatabaseSync): void =>
  transaccion(base, () => {
    const version = Number(base.prepare('PRAGMA user_version').get()?.user_version);
    if (version > MIGRACIONES.length) throw new Error('La base es de un Peaje más nuevo. Actualiza este.');
    for (const sql of MIGRACIONES.slice(version)) base.exec(sql);
    base.exec(`PRAGMA user_version = ${MIGRACIONES.length}`);
  });

export const abrirBase = (carpeta: string): DatabaseSync => {
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  const base = new DatabaseSync(rutaDeLaBase(carpeta), { timeout: 5000 });
  chmodSync(rutaDeLaBase(carpeta), 0o600);
  activarWal(base);
  base.exec('PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
  migrar(base);
  return base;
};
