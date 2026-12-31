import type { Server } from 'node:http';
import { leerConfig } from './config.ts';
import { abrirBase } from './datos/base.ts';
import { almacenDeLlaves } from './datos/llaves.ts';
import { crearContadores } from './http/contadores.ts';
import { crearPortero } from './http/portero.ts';
import { crearPanel } from './panel/servidor.ts';
import { motivoDe, registrarEnConsola as registrar } from './registro.ts';
import { calendarioDe } from './reglas/cupo.ts';

const escuchar = (servidor: Server, puerto: number, host: string, variable: string) =>
  new Promise<void>((listo, falla) => {
    servidor.once('error', (error) =>
      falla(new Error(`No pude usar el puerto ${puerto} (${variable}): ${error.message}`)),
    );
    servidor.listen(puerto, host, listo);
  });

const arrancar = async () => {
  const config = leerConfig(process.env);
  const base = abrirBase(config.datos);
  const llaves = almacenDeLlaves(base, Date.now, calendarioDe(config.zona));
  const contadores = crearContadores();
  const portero = crearPortero({ ...config, llaves, contadores, registrar });
  const panel = crearPanel({
    llaves,
    contadores,
    registrar,
    clave: config.clave,
    zona: config.zona,
    comprobarBase: llaves.comprobar,
  });
  await escuchar(portero, config.puerto, config.host, 'PEAJE_PUERTO');
  await escuchar(panel, config.puertoDelPanel, config.host, 'PEAJE_PUERTO_PANEL');
  registrar({
    nivel: 'info',
    suceso: 'listo',
    puerto: config.puerto,
    panel: config.puertoDelPanel,
    api: config.api.origin,
    zona: config.zona,
  });

  const parar = () => {
    let abiertos = 2;
    for (const servidor of [portero, panel]) {
      servidor.close(() => {
        if (--abiertos > 0) return;
        base.close();
        process.exit(0);
      });
    }
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGINT', parar);
  process.once('SIGTERM', parar);
};

arrancar().catch((error: unknown) => {
  registrar({ nivel: 'error', intento: 'arrancar', motivo: motivoDe(error) });
  process.exit(1);
});
