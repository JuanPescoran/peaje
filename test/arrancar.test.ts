import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { type AddressInfo, createServer } from 'node:net';
import { it, type TestContext } from 'node:test';
import { carpetaTemporal } from './apoyo.ts';

const abrir = (puerto: number) =>
  new Promise<number | null>((listo) => {
    const s = createServer();
    s.once('error', () => listo(null));
    s.listen(puerto, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => listo(port));
    });
  });

/** `npm start` usa un puerto y el siguiente. */
const dosSeguidos = async (): Promise<number> => {
  for (;;) {
    const puerto = await abrir(0);
    if (puerto && puerto < 65_535 && (await abrir(puerto + 1))) return puerto;
  }
};

/** Corre `npm start` hasta que se declara listo o se rinde. */
const arrancar = async (t: TestContext, host: string): Promise<string> => {
  const [puerto, panel] = [await dosSeguidos(), await dosSeguidos()];
  const hijo = spawn(process.execPath, ['scripts/arrancar.ts'], {
    env: {
      PEAJE_DATOS: carpetaTemporal(t),
      PEAJE_HOST: host,
      PEAJE_API: 'http://127.0.0.1:9',
      PEAJE_PUERTO: String(puerto),
      PEAJE_PUERTO_PANEL: String(panel),
    },
  });
  const termino = new Promise((listo) => hijo.once('exit', listo));
  // SIGTERM y no SIGKILL: así apaga también a sus dos Peajes.
  t.after(async () => {
    hijo.kill('SIGTERM');
    await termino;
  });
  let salida = '';
  return new Promise((listo) => {
    const juntar = (trozo: Buffer) => {
      salida += trozo;
      if (salida.includes('Crea una llave')) listo(salida);
    };
    hijo.stdout.on('data', juntar);
    hijo.stderr.on('data', juntar);
    hijo.once('close', () => listo(salida));
  });
};

it('npm start prende los dos Peajes', { timeout: 30_000 }, async (t) => {
  assert.match(await arrancar(t, '127.0.0.1'), /Crea una llave/);
});

it('npm start también con PEAJE_HOST en otra dirección', { timeout: 30_000 }, async (t) => {
  assert.match(await arrancar(t, '127.0.0.2'), /Crea una llave/);
});
