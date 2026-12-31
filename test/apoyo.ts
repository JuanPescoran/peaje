import { mkdtempSync, rmSync } from 'node:fs';
import { request as pedir, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

export const carpetaTemporal = (t: TestContext): string => {
  const carpeta = mkdtempSync(join(tmpdir(), 'peaje-'));
  t.after(() => rmSync(carpeta, { recursive: true, force: true }));
  return carpeta;
};

export const escuchar = async (t: TestContext, servidor: Server): Promise<string> => {
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  t.after(() => {
    servidor.closeAllConnections();
    servidor.close();
  });
  return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
};

export interface Respuesta {
  estado: number;
  cabeceras: Record<string, string | string[] | undefined>;
  crudas: string[];
  cuerpo: Buffer;
}

/** `fetch` esconde y reescribe cabeceras; aquí se necesita ver lo que viaja de verdad. */
export const llamar = (
  url: string,
  opciones: { metodo?: string; cabeceras?: Record<string, string>; cuerpo?: string | Buffer } = {},
): Promise<Respuesta> =>
  new Promise((listo, falla) => {
    const pedido = pedir(url, { method: opciones.metodo ?? 'GET', headers: opciones.cabeceras, agent: false }, (r) => {
      const trozos: Buffer[] = [];
      r.on('data', (trozo) => trozos.push(trozo));
      r.on('error', falla);
      r.on('end', () =>
        listo({ estado: r.statusCode ?? 0, cabeceras: r.headers, crudas: r.rawHeaders, cuerpo: Buffer.concat(trozos) }),
      );
    });
    pedido.on('error', falla);
    pedido.end(opciones.cuerpo);
  });
