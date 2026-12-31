import { randomUUID } from 'node:crypto';
import {
  Agent,
  type ClientRequest,
  createServer,
  type IncomingMessage,
  request,
  type Server,
  type ServerResponse,
} from 'node:http';
import { Agent as AgenteSeguro, request as pedirSeguro } from 'node:https';
import { pipeline } from 'node:stream';
import type { Admision, Llaves } from '../datos/llaves.ts';
import { motivoDe, type Registrar } from '../registro.ts';
import { avisos, CABECERA_LLAVE } from './avisos.ts';
import { deExtremoAExtremo } from './cabeceras.ts';
import { leerAunqueFalleAlEscribir, limitarSilencioDeLaApi } from './conexion.ts';
import type { Contadores } from './contadores.ts';

export interface OpcionesDelPortero {
  llaves: Llaves;
  api: URL;
  esperaMs: number;
  maximoALaVez: number;
  registrar: Registrar;
  contadores: Contadores;
}

interface Revision {
  llaveId?: number;
  rechazo?: (res: ServerResponse) => void;
}

const IDEMPOTENTES = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE', 'PUT', 'DELETE']);
const NUMERO_DE_PEDIDO = /^[\w.-]{1,64}$/;

const numeroDe = (req: IncomingMessage): string => {
  const recibido = req.headers['x-request-id'];
  return typeof recibido === 'string' && NUMERO_DE_PEDIDO.test(recibido) ? recibido : randomUUID();
};

/** Las cabeceras que salen hacia la API: sin la llave y con el tamaño del cuerpo declarado por Peaje. */
const cabecerasHaciaLaApi = (req: IncomingMessage, api: URL, numero: string): string[] => {
  const propias = [CABECERA_LLAVE, 'host', 'expect', 'x-request-id'];
  const cabeceras = deExtremoAExtremo(req.rawHeaders, req.headers.connection, propias);
  cabeceras.push('Host', api.host, 'X-Request-Id', numero);
  // Sin esto, Node manda el cuerpo de un GET sin marco y la API lo leería como otro pedido.
  if (req.headers['transfer-encoding']) cabeceras.push('Transfer-Encoding', 'chunked');
  return cabeceras;
};

const sinCuerpo = (req: IncomingMessage): boolean =>
  !req.headers['transfer-encoding'] && !Number(req.headers['content-length']);

/** RFC 9110 §9.2.2: solo lo idempotente se repite solo. Con cuerpo no, porque ya se consumió. */
const sePuedeRepetir = (req: IncomingMessage): boolean => IDEMPOTENTES.has(req.method ?? '') && sinCuerpo(req);

const cerroAlReutilizar = (pedido: ClientRequest, error: NodeJS.ErrnoException): boolean =>
  pedido.reusedSocket && error.code === 'ECONNRESET';

export const crearPortero = (opciones: OpcionesDelPortero): Server => {
  const { llaves, api, registrar, contadores } = opciones;
  const seguro = api.protocol === 'https:';
  const agente = seguro ? new AgenteSeguro({ keepAlive: true }) : new Agent({ keepAlive: true });
  const enviar = seguro ? pedirSeguro : request;
  /** Una sola llave no ocupa más de la mitad de los puestos: así una API lenta no deja fuera a las demás. */
  const maximoPorLlave = Math.ceil(opciones.maximoALaVez / 2);
  const enCurso = new Map<string, number>();

  const reenviar = (
    req: IncomingMessage,
    res: ServerResponse,
    numero: string,
    ruta: string,
    repetido = false,
  ): void => {
    const haciaLaApi = enviar({
      // El segundo intento va por una conexión nueva.
      agent: repetido ? false : agente,
      hostname: api.hostname.replace(/^\[|\]$/g, ''),
      port: api.port,
      method: req.method,
      path: req.url,
      headers: cabecerasHaciaLaApi(req, api, numero),
    });
    const fallar = (motivo: string, responder: (r: ServerResponse) => void) => {
      registrar({ nivel: 'error', numero, intento: `reenviar ${req.method} ${ruta}`, motivo });
      req.unpipe(haciaLaApi);
      req.resume();
      if (res.headersSent) res.destroy();
      else {
        res.setHeader('X-Request-Id', numero);
        responder(res);
      }
    };
    let tardo = false;
    haciaLaApi.on('socket', leerAunqueFalleAlEscribir);
    limitarSilencioDeLaApi(haciaLaApi, req, res, opciones.esperaMs, () => {
      tardo = true;
      haciaLaApi.destroy(new Error(`sin actividad en ${opciones.esperaMs} ms`));
    });
    haciaLaApi.on('error', (error) => {
      if (!repetido && !tardo && !res.destroyed && cerroAlReutilizar(haciaLaApi, error) && sePuedeRepetir(req)) {
        reenviar(req, res, numero, ruta, true);
        return;
      }
      // Si fue quien llamaba quien se fue, no es una falla de la API. Si la respuesta ya empezó, `pipeline` la cierra.
      if (!res.destroyed && !(res.headersSent && !tardo))
        fallar(motivoDe(error), tardo ? avisos.apiTardo : avisos.apiSinRespuesta);
    });
    haciaLaApi.on('response', (deLaApi) => {
      res.sendDate = false;
      const cabeceras = deExtremoAExtremo(deLaApi.rawHeaders, deLaApi.headers.connection);
      try {
        res.writeHead(deLaApi.statusCode ?? 502, deLaApi.statusMessage, cabeceras);
      } catch (error) {
        deLaApi.destroy();
        res.sendDate = true;
        fallar(motivoDe(error), avisos.apiSinRespuesta);
        return;
      }
      pipeline(deLaApi, res, (error) => {
        if (error) registrar({ nivel: 'error', numero, intento: `devolver ${ruta}`, motivo: motivoDe(error) });
      });
    });
    res.on('close', () => {
      if (!res.writableFinished) haciaLaApi.destroy();
    });
    // Sin cuerpo no hay nada que pasar, y así se puede volver a enviar.
    if (sinCuerpo(req)) haciaLaApi.end();
    else req.pipe(haciaLaApi);
  };

  /** Decide si el pedido sigue. Si no sigue, dice qué se le contesta. */
  const revisar = (req: IncomingMessage, numero: string): Revision => {
    if (!req.url?.startsWith('/')) return { rechazo: avisos.pedidoInvalido };
    const codificacion = req.headers['transfer-encoding'];
    if (codificacion && codificacion.toLowerCase() !== 'chunked') return { rechazo: avisos.codificacionNoAdmitida };
    const llave = req.headers[CABECERA_LLAVE];
    if (typeof llave !== 'string' || !llave) return { rechazo: avisos.sinLlave };
    // Antes de admitir: quien recibe «intenta luego» no gasta cupo.
    const lleno = contadores.enCurso() >= opciones.maximoALaVez;
    if (lleno || (enCurso.get(llave) ?? 0) >= maximoPorLlave) return { rechazo: avisos.intentaLuego };

    let admision: Admision;
    try {
      admision = llaves.admitir(llave);
    } catch (error) {
      registrar({ nivel: 'error', numero, intento: 'contar el pedido', motivo: motivoDe(error) });
      return { rechazo: avisos.intentaLuego };
    }
    if (admision.tipo === 'desconocida') return { rechazo: avisos.sinLlave };
    if (admision.tipo === 'pasa') return { llaveId: admision.id };
    const freno = admision;
    return { llaveId: freno.id, rechazo: (res) => avisos.frenado(res, freno) };
  };

  const atender = (req: IncomingMessage, res: ServerResponse): void => {
    const inicio = performance.now();
    const numero = numeroDe(req);
    const ruta = (req.url ?? '').split('?', 1)[0] ?? '';
    const { llaveId, rechazo } = revisar(req, numero);
    res.on('close', () => {
      const ms = Math.round((performance.now() - inicio) * 10) / 10;
      // 499: quien llamaba se fue antes de que hubiera respuesta.
      const estado = res.headersSent ? res.statusCode : 499;
      const cortado = res.writableFinished ? undefined : true;
      contadores.anotar(estado, ms);
      registrar({ nivel: 'info', numero, llave: llaveId, metodo: req.method, ruta, estado, cortado, ms });
    });
    if (rechazo) {
      res.setHeader('X-Request-Id', numero);
      rechazo(res);
      return;
    }
    const llave = String(req.headers[CABECERA_LLAVE]);
    contadores.entra();
    enCurso.set(llave, (enCurso.get(llave) ?? 0) + 1);
    res.on('close', () => {
      contadores.sale();
      const quedan = (enCurso.get(llave) ?? 1) - 1;
      if (quedan > 0) enCurso.set(llave, quedan);
      else enCurso.delete(llave);
    });
    reenviar(req, res, numero, ruta);
  };

  const servidor = createServer(atender);
  servidor.on('close', () => agente.destroy());
  return servidor;
};
