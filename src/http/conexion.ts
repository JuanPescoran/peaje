import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

const MARGEN_PARA_LEER_MS = 50;
const preparados = new WeakSet<Socket>();

type Aviso = (error?: NodeJS.ErrnoException | null) => void;

const conMargen =
  (aviso: Aviso): Aviso =>
  (error) => {
    if (error?.code === 'EPIPE' || error?.code === 'ECONNRESET') setTimeout(aviso, MARGEN_PARA_LEER_MS, error);
    else aviso(error);
  };

/**
 * Una API puede contestar (un 413, un 401) y cerrar sin leer el cuerpo. Node tira la conexión al fallar la
 * escritura, antes de leer esa respuesta. Aquí el fallo se entrega un momento después, para que se lea.
 */
export const leerAunqueFalleAlEscribir = (socket: Socket): void => {
  if (preparados.has(socket)) return;
  preparados.add(socket);
  const escribir = socket._write.bind(socket);
  socket._write = (trozo, codificacion, aviso) => escribir(trozo, codificacion, conMargen(aviso));
  const escribirVarios = socket._writev?.bind(socket);
  if (escribirVarios) socket._writev = (trozos, aviso) => escribirVarios(trozos, conMargen(aviso));
};

/**
 * Corta solo si quien está callada es la API. Mientras se espera a quien llama (todavía sube su cuerpo, o
 * baja la respuesta despacio), el plazo vuelve a empezar.
 */
export const limitarSilencioDeLaApi = (
  haciaLaApi: ClientRequest,
  req: IncomingMessage,
  res: ServerResponse,
  esperaMs: number,
  cortar: () => void,
): void => {
  haciaLaApi.setTimeout(esperaMs);
  haciaLaApi.on('timeout', () => {
    const faltaSubir = !req.complete && !haciaLaApi.writableNeedDrain;
    if (faltaSubir || res.writableNeedDrain) haciaLaApi.socket?.setTimeout(esperaMs);
    else cortar();
  });
};
