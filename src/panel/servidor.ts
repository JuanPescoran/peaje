import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Llaves } from '../datos/llaves.ts';
import type { Contadores } from '../http/contadores.ts';
import { huellaDe } from '../huella.ts';
import { motivoDe, type Registrar } from '../registro.ts';
import { revisarLlave } from '../reglas/llave.ts';
import { type Aviso, POLITICA, pagina } from './vista.ts';

export interface OpcionesDelPanel {
  llaves: Llaves;
  clave: string;
  zona: string;
  contadores: Contadores;
  comprobarBase: () => void;
  registrar: Registrar;
}

const MAXIMO_DEL_FORMULARIO = 4096;

/** Cualquier usuario; la clave va como contraseña de HTTP Basic. */
const tieneLaClave = (req: IncomingMessage, esperada: Buffer): boolean => {
  const [tipo, datos] = (req.headers.authorization ?? '').split(' ');
  if (tipo?.toLowerCase() !== 'basic' || !datos) return false;
  const par = Buffer.from(datos, 'base64').toString();
  return timingSafeEqual(huellaDe(par.slice(par.indexOf(':') + 1)), esperada);
};

/** Un formulario de otra página llevaría la clave que el navegador recuerda: solo se aceptan los propios. */
const vieneDelPanel = (req: IncomingMessage): boolean => {
  const sitio = req.headers['sec-fetch-site'];
  if (sitio) return sitio === 'same-origin';
  const { origin, host } = req.headers;
  return !origin || origin === `http://${host}`;
};

const leerFormulario = async (req: IncomingMessage): Promise<URLSearchParams | null> => {
  const trozos: Buffer[] = [];
  let largo = 0;
  for await (const trozo of req) {
    largo += (trozo as Buffer).length;
    if (largo <= MAXIMO_DEL_FORMULARIO) trozos.push(trozo as Buffer);
  }
  return largo <= MAXIMO_DEL_FORMULARIO ? new URLSearchParams(Buffer.concat(trozos).toString()) : null;
};

const responder = (res: ServerResponse, estado: number, tipo: string, cuerpo: string) => {
  res.writeHead(estado, { 'Content-Type': `${tipo}; charset=utf-8`, 'Content-Length': Buffer.byteLength(cuerpo) });
  res.end(cuerpo);
};
const texto = (res: ServerResponse, estado: number, cuerpo: string) => responder(res, estado, 'text/plain', cuerpo);

export const crearPanel = ({ llaves, clave, zona, contadores, comprobarBase, registrar }: OpcionesDelPanel): Server => {
  const esperada = huellaDe(clave);
  const mostrar = (res: ServerResponse, estado: number, aviso?: Aviso) =>
    responder(res, estado, 'text/html', pagina(llaves.listar(), zona, aviso));

  const salud = (res: ServerResponse) => {
    let puede = true;
    try {
      comprobarBase();
    } catch (error) {
      puede = false;
      registrar({ nivel: 'error', intento: 'comprobar la base', motivo: motivoDe(error) });
    }
    const cuerpo = JSON.stringify({ estado: puede ? 'bien' : 'mal', ...contadores.leer() });
    responder(res, puede ? 200 : 503, 'application/json', cuerpo);
  };

  const crear = async (req: IncomingMessage, res: ServerResponse) => {
    const datos = await leerFormulario(req);
    if (!datos) return texto(res, 413, 'El formulario es demasiado grande.');
    const escrito = {
      nombre: datos.get('nombre') ?? '',
      porMinuto: datos.get('porMinuto') ?? '',
      porMes: datos.get('porMes') ?? '',
    };
    const revision = revisarLlave(escrito);
    if (!revision.valida) return mostrar(res, 400, { errores: revision.errores, escrito });
    const { nombre } = revision.llave;
    const llave = llaves.crear(revision.llave);
    if (!llave) return mostrar(res, 409, { errores: [`Ya existe una llave llamada «${nombre}».`], escrito });
    return mostrar(res, 201, { nueva: { nombre, llave } });
  };

  const atender = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', POLITICA);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    const ruta = `${req.method} ${(req.url ?? '').split('?', 1)[0]}`;
    if (ruta === 'GET /salud') return salud(res);
    if (!tieneLaClave(req, esperada)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Peaje", charset="UTF-8"');
      return texto(res, 401, 'Hace falta la clave del panel.');
    }
    if (ruta === 'GET /') return mostrar(res, 200);
    if (req.method !== 'POST') return texto(res, 404, 'No existe.');
    if (!vieneDelPanel(req)) return texto(res, 403, 'El formulario no salió de este panel.');
    if (ruta === 'POST /llaves') return crear(req, res);
    const id = /^POST \/llaves\/(\d{1,15})\/apagar$/.exec(ruta)?.[1];
    if (!id) return texto(res, 404, 'No existe.');
    llaves.apagar(Number(id));
    res.writeHead(303, { Location: '/' }).end();
  };

  return createServer((req, res) => {
    atender(req, res).catch((error: unknown) => {
      const ruta = (req.url ?? '').split('?', 1)[0];
      registrar({ nivel: 'error', intento: `panel: ${req.method} ${ruta}`, motivo: motivoDe(error) });
      if (res.headersSent) res.destroy();
      else texto(res, 500, 'No se pudo completar. El motivo quedó en el registro.');
    });
  });
};
