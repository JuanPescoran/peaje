/**
 * `npm run measure`: mide contra las metas de docs/DECISIONES.md y sale con 1 si alguna no se cumple.
 * `node scripts/medir.ts admitir <n>` y `panel <n>` miden una sola operación con `n` datos guardados.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBase, transaccion } from '../src/datos/base.ts';
import { almacenDeLlaves } from '../src/datos/llaves.ts';
import { pagina } from '../src/panel/vista.ts';

const METAS = { sumaP99Ms: 20, porSegundo: 500, panelSegundos: 1 };
const LLAVES = 1000;
const PEDIDOS = 5000;
const A_LA_VEZ = 50;

/** `n` llaves con 30 días de uso cada una y una ventana de `n` pedidos en la primera. */
const sembrar = (carpeta: string, llaves: number, ventana = 0) => {
  const base = abrirBase(carpeta);
  const almacen = almacenDeLlaves(base);
  const claves: string[] = [];
  for (let i = 0; i < llaves; i++) {
    claves.push(almacen.crear({ nombre: `llave ${i}`, porMinuto: 100_000, porMes: 1_000_000_000 }) ?? '');
  }
  const mes = new Date().toISOString().slice(0, 7);
  const uso = base.prepare('INSERT INTO uso VALUES (?, ?, 100, 1)');
  const marca = base.prepare('INSERT INTO ventana VALUES (1, ?, ?)');
  transaccion(base, () => {
    for (let id = 1; id <= llaves; id++) {
      for (let dia = 1; dia <= 30; dia++) uso.run(id, `${mes}-${String(dia).padStart(2, '0')}`);
    }
    for (let n = 1; n <= ventana; n++) marca.run(n, Date.now());
  });
  return { base, almacen, claves };
};

const unaOperacion = (cual: string, n: number) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'peaje-medir-'));
  const { base, almacen, claves } = cual === 'admitir' ? sembrar(carpeta, 1, n) : sembrar(carpeta, n);
  const inicio = performance.now();
  if (cual === 'admitir') for (let i = 0; i < 1000; i++) almacen.admitir(claves[0] ?? '');
  else pagina(almacen.listar(), 'UTC');
  console.log(`medida: ${(performance.now() - inicio) / 1000}`);
  base.close();
  rmSync(carpeta, { recursive: true, force: true });
};

const agente = new Agent({ keepAlive: true, maxSockets: A_LA_VEZ });

const pedir = (url: string, cabeceras: Record<string, string>): Promise<void> =>
  new Promise((listo, falla) => {
    request(url, { agent: agente, headers: cabeceras }, (r) => {
      r.resume();
      r.on('end', () => (r.statusCode === 200 ? listo() : falla(new Error(`${url}: ${r.statusCode}`))));
    })
      .on('error', falla)
      .end();
  });

/**
 * Sin `ritmo`, cada uno pide apenas le contestan (satura). Con `ritmo`, los pedidos salen a esa cantidad por
 * segundo y la demora se cuenta desde la hora en que debían salir, así una pausa no se esconde.
 */
const cargar = async (url: string, claves: string[], ritmo?: number) => {
  const demoras: number[] = [];
  let siguiente = 0;
  const inicio = performance.now();
  await Promise.all(
    Array.from({ length: A_LA_VEZ }, async () => {
      while (siguiente < PEDIDOS) {
        const i = siguiente++;
        const debido = ritmo ? inicio + (i * 1000) / ritmo : performance.now();
        const falta = debido - performance.now();
        if (falta > 0) await new Promise((seguir) => setTimeout(seguir, falta));
        await pedir(url, { 'X-API-Key': claves[i % claves.length] ?? '' });
        demoras.push(performance.now() - debido);
      }
    }),
  );
  const segundos = (performance.now() - inicio) / 1000;
  demoras.sort((a, b) => a - b);
  return { p99: demoras[Math.floor(demoras.length * 0.99)] ?? 0, porSegundo: PEDIDOS / segundos };
};

const prender = async (archivo: string, variables: Record<string, string>, salud: string): Promise<ChildProcess> => {
  const hijo = spawn(process.execPath, [archivo], { env: variables, stdio: 'ignore' });
  for (let intento = 0; intento < 100; intento++) {
    if (
      await fetch(salud).then(
        () => true,
        () => false,
      )
    )
      return hijo;
    await new Promise((seguir) => setTimeout(seguir, 100));
  }
  hijo.kill();
  throw new Error(`${archivo} no arrancó`);
};

const todo = async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'peaje-medir-'));
  const { base, claves } = sembrar(carpeta, LLAVES);
  base.close();
  const env = {
    PEAJE_DATOS: carpeta,
    PEAJE_CLAVE_PANEL: 'clave-para-medir',
    PEAJE_EJEMPLO_PUERTO: '14000',
    PEAJE_API: 'http://127.0.0.1:14000',
    PEAJE_PUERTO: '14001',
    PEAJE_PUERTO_PANEL: '14002',
  };
  const hijos: ChildProcess[] = [];
  try {
    hijos.push(await prender('ejemplo/api.ts', env, env.PEAJE_API));
    hijos.push(await prender('src/main.ts', env, 'http://127.0.0.1:14002/salud'));
    await cargar('http://127.0.0.1:14001/', claves); // calentamiento
    const URL_DEL_PEAJE = 'http://127.0.0.1:14001/';
    const directo = await cargar(env.PEAJE_API, claves, METAS.porSegundo);
    const conPeaje = await cargar(URL_DEL_PEAJE, claves, METAS.porSegundo);
    const directoAlTope = await cargar(env.PEAJE_API, claves);
    const alTope = await cargar(URL_DEL_PEAJE, claves);
    const inicio = performance.now();
    const panel = await fetch('http://127.0.0.1:14002/', {
      headers: { Authorization: `Basic ${Buffer.from(`x:${env.PEAJE_CLAVE_PANEL}`).toString('base64')}` },
    });
    await panel.text();
    const segundosDelPanel = (performance.now() - inicio) / 1000;
    const suma = conPeaje.p99 - directo.p99;

    const sumaAlTope = alTope.p99 - directoAlTope.p99;
    console.log(`${PEDIDOS} pedidos por tanda, ${A_LA_VEZ} a la vez, ${LLAVES} llaves
a ${METAS.porSegundo} por segundo: p99 directo ${directo.p99.toFixed(1)} ms, con Peaje ${conPeaje.p99.toFixed(1)} ms
  Peaje suma al p99: ${suma.toFixed(1)} ms (meta ≤ ${METAS.sumaP99Ms})
al tope: Peaje atiende ${alTope.porSegundo.toFixed(0)} por segundo (meta ≥ ${METAS.porSegundo}); directo, ${directoAlTope.porSegundo.toFixed(0)}
  Peaje suma al p99, saturado: ${sumaAlTope.toFixed(1)} ms (informativo: aquí casi todo es cola)
panel: ${segundosDelPanel.toFixed(3)} s (meta ≤ ${METAS.panelSegundos})`);
    const cumple =
      suma <= METAS.sumaP99Ms && alTope.porSegundo >= METAS.porSegundo && segundosDelPanel <= METAS.panelSegundos;
    console.log(cumple ? 'CUMPLE' : 'NO CUMPLE');
    process.exitCode = cumple ? 0 : 1;
  } finally {
    for (const hijo of hijos) hijo.kill();
    agente.destroy();
    rmSync(carpeta, { recursive: true, force: true });
  }
};

const [cual, n] = process.argv.slice(2);
if (cual) unaOperacion(cual, Number(n));
else await todo();
