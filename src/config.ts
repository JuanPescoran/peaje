import { randomBytes, randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Config {
  api: URL;
  host: string;
  puerto: number;
  puertoDelPanel: number;
  datos: string;
  clave: string;
  esperaMs: number;
  maximoALaVez: number;
  zona: string;
}

export const API_DE_EJEMPLO = 'http://127.0.0.1:4000';
const LARGO_MINIMO_DE_LA_CLAVE = 12;

const entero = (env: NodeJS.ProcessEnv, nombre: string, defecto: number, maximo: number): number => {
  const texto = env[nombre] || String(defecto);
  const valor = Number(texto);
  if (!/^\d+$/.test(texto) || valor < 1 || valor > maximo) {
    throw new Error(`${nombre} debe ser un entero de 1 a ${maximo}, y es «${texto}».`);
  }
  return valor;
};

const direccionDeLaApi = (texto: string): URL => {
  const url = URL.canParse(texto) ? new URL(texto) : null;
  const soloOrigen = url && /^https?:$/.test(url.protocol) && url.href === `${url.origin}/`;
  if (!url || !soloOrigen) {
    throw new Error('PEAJE_API debe ser solo el origen, como http://127.0.0.1:4000, sin ruta ni usuario.');
  }
  return url;
};

/** La zona de la computadora, o la que se diga. En Docker la computadora está en UTC. */
const zonaHoraria = (texto = Intl.DateTimeFormat().resolvedOptions().timeZone): string => {
  try {
    return new Intl.DateTimeFormat('es', { timeZone: texto }).resolvedOptions().timeZone;
  } catch {
    throw new Error(`PEAJE_ZONA debe ser una zona como America/Lima, y es «${texto}».`);
  }
};

/** Lee la clave del panel o la crea. Dos Peajes que arrancan a la vez terminan con la misma. */
export const claveGuardada = (carpeta: string): string => {
  const ruta = join(carpeta, 'panel.clave');
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  // No basta el número de proceso: en Docker, cada Peaje es el proceso 1.
  const borrador = `${ruta}.${randomUUID()}`;
  writeFileSync(borrador, randomBytes(18).toString('base64url'), { mode: 0o600 });
  try {
    linkSync(borrador, ruta); // Falla si ya existe: gana el primero.
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    unlinkSync(borrador);
  }
  return readFileSync(ruta, 'utf8').trim();
};

export const carpetaDeDatos = (env: NodeJS.ProcessEnv): string => env.PEAJE_DATOS || 'datos';

export const leerConfig = (env: NodeJS.ProcessEnv): Config => {
  const datos = carpetaDeDatos(env);
  const clave = env.PEAJE_CLAVE_PANEL || claveGuardada(datos);
  if (clave.length < LARGO_MINIMO_DE_LA_CLAVE) {
    throw new Error(`PEAJE_CLAVE_PANEL (o datos/panel.clave) necesita ${LARGO_MINIMO_DE_LA_CLAVE} caracteres o más.`);
  }
  return {
    api: direccionDeLaApi(env.PEAJE_API || API_DE_EJEMPLO),
    host: env.PEAJE_HOST || '127.0.0.1',
    puerto: entero(env, 'PEAJE_PUERTO', 8080, 65_535),
    puertoDelPanel: entero(env, 'PEAJE_PUERTO_PANEL', 9090, 65_535),
    datos,
    clave,
    esperaMs: entero(env, 'PEAJE_ESPERA_MS', 30_000, 600_000),
    maximoALaVez: entero(env, 'PEAJE_MAXIMO_A_LA_VEZ', 500, 10_000),
    zona: zonaHoraria(env.PEAJE_ZONA || undefined),
  };
};
