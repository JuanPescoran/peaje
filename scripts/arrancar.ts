/** `npm start`: la API de mentira y dos Peajes que comparten la misma base. */
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { leerConfig } from '../src/config.ts';
import { motivoDe } from '../src/registro.ts';

const hijos: ChildProcess[] = [];
let saliendo = false;

const salir = (codigo: number) => {
  if (saliendo) return;
  saliendo = true;
  process.exitCode = codigo;
  for (const hijo of hijos) hijo.kill('SIGTERM');
};

const lanzar = (archivo: string, variables: Record<string, string> = {}) => {
  const hijo = spawn(process.execPath, [archivo], { stdio: 'inherit', env: { ...process.env, ...variables } });
  hijo.on('exit', (codigo) => salir(codigo ?? 1));
  hijos.push(hijo);
};

/** Falla antes de prender nada si otro programa (u otro `npm start`) ya usa el puerto. */
const comprobarLibre = (puerto: number, host: string) =>
  new Promise<void>((listo, falla) => {
    const prueba = createServer();
    prueba.once('error', (error) => falla(new Error(`No pude usar el puerto ${puerto}: ${error.message}`)));
    prueba.listen(puerto, host, () => prueba.close(() => listo()));
  });

/** La dirección con la que esta misma computadora llega a un Peaje que escucha en `host`. */
const direccion = (host: string): string => {
  if (host === '0.0.0.0' || host === '::') return '127.0.0.1';
  return host.includes(':') ? `[${host}]` : host;
};

const esperarListo = async (host: string, puerto: number): Promise<void> => {
  for (let intento = 0; intento < 100 && !saliendo; intento++) {
    const listo = await fetch(`http://${direccion(host)}:${puerto}/salud`).then(
      (r) => r.ok,
      () => false,
    );
    if (listo) return;
    await new Promise((seguir) => setTimeout(seguir, 100));
  }
  throw new Error('Peaje no llegó a estar listo. Mira los errores de arriba.');
};

try {
  const conEjemplo = !process.env.PEAJE_API;
  const puertoDelEjemplo = Number(process.env.PEAJE_EJEMPLO_PUERTO || 4000);
  // Los dos Peajes heredan esta dirección: así siguen a la API de mentira si cambia de puerto.
  if (conEjemplo) process.env.PEAJE_API = `http://127.0.0.1:${puertoDelEjemplo}`;
  const config = leerConfig(process.env);
  const { host, puerto, puertoDelPanel: panel } = config;
  if (puerto >= 65_535 || panel >= 65_535)
    throw new Error('npm start usa también el puerto siguiente: elige uno menor que 65535.');
  for (const libre of [puerto, puerto + 1, panel, panel + 1]) await comprobarLibre(libre, host);
  if (conEjemplo) {
    await comprobarLibre(puertoDelEjemplo, '127.0.0.1');
    // La API de mentira se queda en local aunque Peaje escuche en otra dirección.
    lanzar('ejemplo/api.ts', { PEAJE_HOST: '127.0.0.1' });
  }
  lanzar('src/main.ts');
  lanzar('src/main.ts', { PEAJE_PUERTO: String(puerto + 1), PEAJE_PUERTO_PANEL: String(panel + 1) });
  process.once('SIGINT', () => salir(0));
  process.once('SIGTERM', () => salir(0));
  await esperarListo(host, panel);
  await esperarListo(host, panel + 1);
  const origen = process.env.PEAJE_CLAVE_PANEL ? 'la de PEAJE_CLAVE_PANEL' : config.clave;
  const base = `http://${direccion(host)}`;
  console.log(`
  Panel:    ${base}:${panel}   (usuario: cualquiera · clave: ${origen})
  Peajes:   ${base}:${puerto}  y  ${base}:${puerto + 1}   → ${config.api.origin}

  1. Crea una llave en el panel.
  2. curl -i -H "X-API-Key: TU_LLAVE" ${base}:${puerto}/hola
`);
} catch (error) {
  console.error(motivoDe(error));
  salir(1);
}
