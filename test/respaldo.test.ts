import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, rmSync } from 'node:fs';
import { it } from 'node:test';
import { abrirBase, rutaDeLaBase } from '../src/datos/base.ts';
import { almacenDeLlaves } from '../src/datos/llaves.ts';
import { carpetaTemporal } from './apoyo.ts';

it('se respalda con Peaje abierto y al restaurar vuelven las llaves y el conteo', (t) => {
  const carpeta = carpetaTemporal(t);
  const base = abrirBase(carpeta);
  const llaves = almacenDeLlaves(base);
  const llave = llaves.crear({ nombre: 'Ana', porMinuto: 5, porMes: 5 }) ?? '';
  llaves.admitir(llave);

  const salida = execFileSync(process.execPath, ['scripts/respaldar.ts'], { env: { PEAJE_DATOS: carpeta } });
  llaves.apagar(1);
  base.close();
  for (const resto of ['-wal', '-shm']) rmSync(rutaDeLaBase(carpeta) + resto, { force: true });
  copyFileSync(salida.toString().trim(), rutaDeLaBase(carpeta));

  const restaurada = abrirBase(carpeta);
  t.after(() => restaurada.close());
  const [fila] = almacenDeLlaves(restaurada).listar();
  assert.equal(fila?.apagada, false);
  assert.equal(fila?.hoy.pasados, 1);
  assert.equal(almacenDeLlaves(restaurada).admitir(llave).tipo, 'pasa');
});
