import type { ServerResponse } from 'node:http';
import type { Admision } from '../datos/llaves.ts';
import { segundosDeEspera } from '../reglas/cupo.ts';

export const CABECERA_LLAVE = 'x-api-key';

/** Respuestas que escribe Peaje, no la API de atrás (RFC 9457). */
const avisar = (
  res: ServerResponse,
  estado: number,
  titulo: string,
  detalle: string,
  cabeceras: Record<string, string> = {},
  extra: Record<string, unknown> = {},
): void => {
  const cuerpo = JSON.stringify({ type: 'about:blank', title: titulo, status: estado, detail: detalle, ...extra });
  res.writeHead(estado, {
    'Content-Type': 'application/problem+json; charset=utf-8',
    'Content-Length': Buffer.byteLength(cuerpo),
    'Cache-Control': 'no-store',
    ...cabeceras,
  });
  res.end(cuerpo);
};

export const avisos = {
  pedidoInvalido: (res: ServerResponse) => avisar(res, 400, 'Pedido no válido', 'La ruta debe empezar con «/».'),

  sinLlave: (res: ServerResponse) =>
    avisar(res, 401, 'Falta una llave válida', 'Envía tu llave en la cabecera X-API-Key.', {
      'WWW-Authenticate': 'ApiKey header="X-API-Key"',
    }),

  frenado: (res: ServerResponse, { limite, vuelve, ahora }: Extract<Admision, { tipo: 'frenada' }>) => {
    const segundos = segundosDeEspera(ahora, vuelve);
    const cuando = new Date(ahora + segundos * 1000).toISOString();
    avisar(
      res,
      429,
      `Llegaste al límite por ${limite}`,
      `Puedes volver en ${segundos} s, desde ${cuando}.`,
      { 'Retry-After': String(segundos) },
      { limite, puede_volver: cuando },
    );
  },

  codificacionNoAdmitida: (res: ServerResponse) =>
    avisar(res, 501, 'Codificación no admitida', 'Transfer-Encoding solo puede ser «chunked».'),

  apiSinRespuesta: (res: ServerResponse) =>
    avisar(res, 502, 'La API de atrás no responde', 'Peaje no pudo completar el pedido con ella.'),

  apiTardo: (res: ServerResponse) => avisar(res, 504, 'La API de atrás tardó demasiado', 'Peaje dejó de esperarla.'),

  intentaLuego: (res: ServerResponse) =>
    avisar(res, 503, 'Intenta luego', 'Peaje no puede atender este pedido ahora.', { 'Retry-After': '1' }),
};
