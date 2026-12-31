import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { describe, it, type TestContext } from 'node:test';
import { abrirBase, rutaDeLaBase } from '../src/datos/base.ts';
import { almacenDeLlaves } from '../src/datos/llaves.ts';
import { segundosDeEspera } from '../src/reglas/cupo.ts';
import { carpetaTemporal } from './apoyo.ts';

const montar = (t: TestContext, desde = '2026-06-15T12:00:00Z') => {
  const carpeta = carpetaTemporal(t);
  const base = abrirBase(carpeta);
  t.after(() => base.close());
  const reloj = { ahora: Date.parse(desde) };
  const llaves = almacenDeLlaves(base, () => reloj.ahora);
  const crear = (porMinuto: number, porMes = 1000, nombre = 'Ana') => llaves.crear({ nombre, porMinuto, porMes }) ?? '';
  return { carpeta, base, reloj, llaves, crear };
};

describe('llaves guardadas', () => {
  it('no guarda la llave en claro y el archivo solo lo lee su dueño', (t) => {
    const { carpeta, base, crear } = montar(t);
    const llave = crear(5);
    assert.match(llave, /^pj_[\w-]{43}$/);
    base.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    assert.equal(readFileSync(rutaDeLaBase(carpeta)).includes(llave.slice(8)), false);
    assert.equal(statSync(rutaDeLaBase(carpeta)).mode & 0o777, 0o600);
  });

  it('no repite nombres', (t) => {
    const { llaves, crear } = montar(t);
    crear(5);
    assert.equal(llaves.crear({ nombre: 'Ana', porMinuto: 1, porMes: 1 }), null);
  });

  it('frena al pasarse y deja entrar cuando cumple la espera', (t) => {
    const { reloj, llaves, crear } = montar(t);
    const llave = crear(2);
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
    reloj.ahora += 10_000;
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
    const freno = llaves.admitir(llave);
    assert.equal(freno.tipo === 'frenada' && freno.vuelve - reloj.ahora, 50_000);
    reloj.ahora += 49_999;
    assert.equal(llaves.admitir(llave).tipo, 'frenada');
    reloj.ahora += 1;
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
    assert.equal(llaves.admitir(llave).tipo, 'frenada');
  });

  it('los pedidos frenados no alargan la espera', (t) => {
    const { reloj, llaves, crear } = montar(t);
    const llave = crear(1);
    llaves.admitir(llave);
    for (let i = 0; i < 20; i++) {
      reloj.ahora += 2000;
      llaves.admitir(llave);
    }
    reloj.ahora += 20_000;
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
  });

  it('corta por mes y vuelve a abrir el mes siguiente', (t) => {
    const { reloj, llaves, crear } = montar(t, '2026-12-31T20:00:00Z');
    const llave = crear(100, 2);
    llaves.admitir(llave);
    llaves.admitir(llave);
    const freno = llaves.admitir(llave);
    assert.equal(freno.tipo === 'frenada' && freno.limite, 'mes');
    reloj.ahora = Date.parse('2027-01-01T00:00:00Z');
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
    assert.deepEqual(llaves.listar()[0]?.mes, { pasados: 1, frenados: 0 });
  });

  it('separa lo de hoy de lo del mes', (t) => {
    const { reloj, llaves, crear } = montar(t);
    const llave = crear(1);
    llaves.admitir(llave);
    llaves.admitir(llave);
    reloj.ahora += 86_400_000;
    llaves.admitir(llave);
    const [fila] = llaves.listar();
    assert.deepEqual(fila?.hoy, { pasados: 1, frenados: 0 });
    assert.deepEqual(fila?.mes, { pasados: 2, frenados: 1 });
  });

  it('cada llave tiene su propio cupo', (t) => {
    const { llaves, crear } = montar(t);
    const ana = crear(1);
    const beto = crear(1, 1000, 'Beto');
    assert.equal(llaves.admitir(ana).tipo, 'pasa');
    assert.equal(llaves.admitir(beto).tipo, 'pasa');
    assert.equal(llaves.admitir(ana).tipo, 'frenada');
  });

  it('una llave apagada o inventada no pasa ni cuenta', (t) => {
    const { llaves, crear } = montar(t);
    const llave = crear(5);
    const id = llaves.listar()[0]?.id ?? 0;
    assert.equal(llaves.apagar(id), true);
    assert.equal(llaves.apagar(id), false);
    assert.equal(llaves.admitir(llave).tipo, 'desconocida');
    assert.equal(llaves.admitir('pj_inventada').tipo, 'desconocida');
    assert.deepEqual(llaves.listar()[0]?.mes, { pasados: 0, frenados: 0 });
  });

  it('guarda de la ventana solo lo que necesita', (t) => {
    const { base, reloj, llaves, crear } = montar(t);
    const llave = crear(3);
    for (let i = 0; i < 50; i++) {
      reloj.ahora += 60_000;
      llaves.admitir(llave);
    }
    assert.equal(base.prepare('SELECT COUNT(*) AS n FROM ventana').get()?.n, 3);
  });

  it('anota la versión del esquema y no abre una base más nueva', (t) => {
    const { carpeta, base } = montar(t);
    assert.equal(base.prepare('PRAGMA user_version').get()?.user_version, 1);
    base.exec('PRAGMA user_version = 99');
    assert.throws(() => abrirBase(carpeta), /más nuevo/);
  });
});

describe('si falla a mitad de la cuenta', () => {
  it('no queda nada contado y la base sigue sirviendo', (t) => {
    const { base, llaves, crear } = montar(t);
    const llave = crear(5);
    base.exec("CREATE TRIGGER rompe BEFORE INSERT ON ventana BEGIN SELECT RAISE(ABORT, 'roto'); END");
    assert.throws(() => llaves.admitir(llave), /roto/);
    assert.deepEqual(llaves.listar()[0]?.hoy, { pasados: 0, frenados: 0 });
    base.exec('DROP TRIGGER rompe');
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
  });
});

describe('reloj que se atrasa un poco', () => {
  it('quien espera lo avisado entra', (t) => {
    const { reloj, llaves, crear } = montar(t);
    const llave = crear(1);
    llaves.admitir(llave);
    reloj.ahora -= 500; // Un ajuste de hora de medio segundo.
    const freno = llaves.admitir(llave);
    assert.ok(freno.tipo === 'frenada');
    reloj.ahora += segundosDeEspera(freno.ahora, freno.vuelve) * 1000;
    assert.equal(llaves.admitir(llave).tipo, 'pasa');
  });
});
