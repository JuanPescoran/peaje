import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { type AddressInfo, createServer as servidorVacio } from 'node:net';
import { it, type TestContext } from 'node:test';
import { abrirBase } from '../src/datos/base.ts';
import { carpetaTemporal, escuchar, llamar } from './apoyo.ts';

const puertoLibre = (): Promise<number> =>
  new Promise((listo) => {
    const s = servidorVacio().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => listo(port));
    });
  });

const CLAVE = 'clave-de-prueba-larga';
const autorizado = {
  Authorization: `Basic ${Buffer.from(`yo:${CLAVE}`).toString('base64')}`,
  'Content-Type': 'application/x-www-form-urlencoded',
};

const prenderPeaje = async (t: TestContext, datos: string, api: string) => {
  const [puerto, panel] = [await puertoLibre(), await puertoLibre()];
  const hijo: ChildProcess = spawn(process.execPath, ['src/main.ts'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      PEAJE_DATOS: datos,
      PEAJE_API: api,
      PEAJE_CLAVE_PANEL: CLAVE,
      PEAJE_PUERTO: String(puerto),
      PEAJE_PUERTO_PANEL: String(panel),
    },
  });
  t.after(() => hijo.kill('SIGKILL'));
  await new Promise<void>((listo, falla) => {
    hijo.once('exit', (codigo) => falla(new Error(`Peaje salió con ${codigo}`)));
    hijo.stdout?.on('data', (trozo: Buffer) => {
      if (trozo.includes('"suceso":"listo"')) listo();
    });
  });
  return { url: `http://127.0.0.1:${puerto}`, panel: `http://127.0.0.1:${panel}`, hijo };
};

it('dos Peajes a la vez comparten un solo límite, y apagar en uno vale en el otro', { timeout: 30_000 }, async (t) => {
  const datos = carpetaTemporal(t);
  let llegaron = 0;
  const api = await escuchar(
    t,
    createServer((_, res) => {
      llegaron++;
      res.end('ok');
    }),
  );
  // Arrancan juntos sobre una carpeta vacía: la base se crea una sola vez.
  const [uno, dos] = await Promise.all([prenderPeaje(t, datos, api), prenderPeaje(t, datos, api)]);

  const creada = await llamar(`${uno.panel}/llaves`, {
    metodo: 'POST',
    cabeceras: autorizado,
    cuerpo: 'nombre=Ana&porMinuto=50&porMes=1000',
  });
  const cabeceras = { 'X-API-Key': /pj_[\w-]{43}/.exec(creada.cuerpo.toString())?.[0] ?? '' };

  const estados = await Promise.all(
    Array.from({ length: 200 }, (_, i) => llamar((i % 2 ? uno : dos).url, { cabeceras }).then((r) => r.estado)),
  );
  assert.equal(estados.filter((e) => e === 200).length, 50);
  assert.equal(estados.filter((e) => e === 429).length, 150);
  assert.equal(llegaron, 50);

  await llamar(`${uno.panel}/llaves/1/apagar`, { metodo: 'POST', cabeceras: autorizado });
  assert.equal((await llamar(dos.url, { cabeceras })).estado, 401);

  const salida = new Promise((listo) => dos.hijo.once('exit', listo));
  dos.hijo.kill('SIGTERM');
  assert.equal(await salida, 0);
});

it('/salud no dice «bien» si el Peaje no puede contar', { timeout: 30_000 }, async (t) => {
  const datos = carpetaTemporal(t);
  const { panel } = await prenderPeaje(t, datos, 'http://127.0.0.1:9');
  const base = abrirBase(datos);
  base.exec('DROP TABLE uso'); // Con esto, todo pedido con llave recibe 503.
  base.close();
  assert.equal((await llamar(`${panel}/salud`)).estado, 503);
});
