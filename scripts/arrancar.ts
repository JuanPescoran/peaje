/** `npm start`: la API de mentira y dos Peajes que comparten la misma base. */
import { type ChildProcess, spawn } from 'node:child_process';
import { API_DE_EJEMPLO, leerConfig } from '../src/config.ts';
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

const esperarListo = async (puerto: number): Promise<void> => {
  for (let intento = 0; intento < 100 && !saliendo; intento++) {
    const listo = await fetch(`http://127.0.0.1:${puerto}/salud`).then(
      (r) => r.ok,
      () => false,
    );
    if (listo) return;
    await new Promise((seguir) => setTimeout(seguir, 100));
  }
  throw new Error('Peaje no llegó a estar listo. Mira los errores de arriba.');
};

try {
  const config = leerConfig(process.env);
  const { puerto, puertoDelPanel: panel } = config;
  if (!process.env.PEAJE_API) lanzar('ejemplo/api.ts');
  lanzar('src/main.ts');
  lanzar('src/main.ts', { PEAJE_PUERTO: String(puerto + 1), PEAJE_PUERTO_PANEL: String(panel + 1) });
  process.once('SIGINT', () => salir(0));
  process.once('SIGTERM', () => salir(0));
  await esperarListo(panel);
  await esperarListo(panel + 1);
  const origen = process.env.PEAJE_CLAVE_PANEL ? 'la de PEAJE_CLAVE_PANEL' : config.clave;
  console.log(`
  Panel:    http://127.0.0.1:${panel}   (usuario: cualquiera · clave: ${origen})
  Peajes:   http://127.0.0.1:${puerto}  y  http://127.0.0.1:${puerto + 1}   → ${process.env.PEAJE_API || API_DE_EJEMPLO}

  1. Crea una llave en el panel.
  2. curl -i -H "X-API-Key: TU_LLAVE" http://127.0.0.1:${puerto}/hola
`);
} catch (error) {
  console.error(motivoDe(error));
  salir(1);
}
