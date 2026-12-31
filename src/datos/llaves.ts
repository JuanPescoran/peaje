import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { huellaDe } from '../huella.ts';
import { type Calendario, calendarioDe, decidir, type Limite } from '../reglas/cupo.ts';
import type { LlaveNueva } from '../reglas/llave.ts';
import { transaccion } from './base.ts';

export interface Resumen {
  id: number;
  nombre: string;
  pista: string;
  porMinuto: number;
  porMes: number;
  apagada: boolean;
  hoy: { pasados: number; frenados: number };
  mes: { pasados: number; frenados: number };
}

export type Admision =
  | { tipo: 'desconocida' }
  | { tipo: 'pasa'; id: number }
  | { tipo: 'frenada'; id: number; limite: Limite; vuelve: number; ahora: number };

const rangoDelMes = (dia: string): [string, string] => {
  const mes = dia.slice(0, 7);
  return [`${mes}-01`, `${mes}-31`];
};

/** Todo lo que se guarda de las llaves. El reloj llega de afuera para poder probar el paso del tiempo. */
export const almacenDeLlaves = (
  base: DatabaseSync,
  reloj: () => number = Date.now,
  calendario: Calendario = calendarioDe('UTC'),
) => {
  const buscar = base.prepare('SELECT id, por_minuto, por_mes FROM llaves WHERE huella = ? AND apagada IS NULL');
  const usadosEnElMes = base.prepare(
    'SELECT COALESCE(SUM(pasados), 0) AS total FROM uso WHERE llave_id = ? AND dia BETWEEN ? AND ?',
  );
  const ultimo = base.prepare('SELECT n FROM ventana WHERE llave_id = ? ORDER BY n DESC LIMIT 1');
  const marcaDe = base.prepare('SELECT momento FROM ventana WHERE llave_id = ? AND n = ?');
  const anotar = base.prepare('INSERT INTO ventana (llave_id, n, momento) VALUES (?, ?, ?)');
  const olvidar = base.prepare('DELETE FROM ventana WHERE llave_id = ? AND n <= ?');
  const contar = base.prepare(
    `INSERT INTO uso (llave_id, dia, pasados, frenados) VALUES (?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET pasados = pasados + excluded.pasados, frenados = frenados + excluded.frenados`,
  );
  const insertar = base.prepare(
    `INSERT INTO llaves (nombre, huella, pista, por_minuto, por_mes) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (nombre) DO NOTHING`,
  );
  const apagar = base.prepare('UPDATE llaves SET apagada = ? WHERE id = ? AND apagada IS NULL');
  const listar = base.prepare(
    `SELECT l.id, l.nombre, l.pista, l.por_minuto, l.por_mes, l.apagada,
            COALESCE(SUM(u.pasados), 0) AS mes_pasados,
            COALESCE(SUM(u.frenados), 0) AS mes_frenados,
            COALESCE(SUM(u.pasados) FILTER (WHERE u.dia = ?), 0) AS hoy_pasados,
            COALESCE(SUM(u.frenados) FILTER (WHERE u.dia = ?), 0) AS hoy_frenados
     FROM llaves l LEFT JOIN uso u ON u.llave_id = l.id AND u.dia BETWEEN ? AND ?
     GROUP BY l.id ORDER BY l.id DESC`,
  );

  /** Crear y apagar se escriben a disco antes de responder: una llave apagada no revive tras un corte de luz. */
  const duradera = <T>(trabajo: () => T): T => {
    base.exec('PRAGMA synchronous = FULL');
    try {
      return transaccion(base, trabajo);
    } finally {
      base.exec('PRAGMA synchronous = NORMAL');
    }
  };

  return {
    /** Devuelve la llave en claro, que no se guarda y no se puede volver a pedir; `null` si el nombre ya existe. */
    crear({ nombre, porMinuto, porMes }: LlaveNueva): string | null {
      const llave = `pj_${randomBytes(32).toString('base64url')}`;
      const { changes } = duradera(() => insertar.run(nombre, huellaDe(llave), llave.slice(0, 7), porMinuto, porMes));
      return changes ? llave : null;
    },

    /** Para `/salud`: toma el candado de escritura y mira las tablas que hacen falta para contar. */
    comprobar(): void {
      transaccion(base, () => {
        base
          .prepare('SELECT EXISTS (SELECT 1 FROM llaves), EXISTS (SELECT 1 FROM uso), EXISTS (SELECT 1 FROM ventana)')
          .get();
      });
    },

    apagar(id: number): boolean {
      return duradera(() => apagar.run(reloj(), id).changes) > 0;
    },

    /** Decide si el pedido pasa y lo deja contado, todo en la misma transacción. */
    admitir(llave: string): Admision {
      const huella = huellaDe(llave);
      // Lectura sin candado: probar llaves inventadas no frena a quien sí tiene una.
      if (!buscar.get(huella)) return { tipo: 'desconocida' };
      return transaccion(base, (): Admision => {
        const fila = buscar.get(huella);
        if (!fila) return { tipo: 'desconocida' };
        const id = Number(fila.id);
        const porMinuto = Number(fila.por_minuto);
        const ahora = reloj();
        const dia = calendario.diaDe(ahora);
        const n = Number(ultimo.get(id)?.n ?? 0);
        const marca = marcaDe.get(id, n - porMinuto + 1);
        const decision = decidir(ahora, {
          porMinuto,
          porMes: Number(fila.por_mes),
          usadosEnElMes: Number(usadosEnElMes.get(id, ...rangoDelMes(dia))?.total),
          mesSiguiente: calendario.inicioDelMesSiguiente(ahora),
          marca: marca ? Number(marca.momento) : null,
        });
        contar.run(id, dia, decision.entra ? 1 : 0, decision.entra ? 0 : 1);
        if (!decision.entra) return { tipo: 'frenada', id, limite: decision.limite, vuelve: decision.vuelve, ahora };
        anotar.run(id, n + 1, ahora);
        olvidar.run(id, n + 1 - porMinuto);
        return { tipo: 'pasa', id };
      });
    },

    listar(): Resumen[] {
      const hoy = calendario.diaDe(reloj());
      return listar.all(hoy, hoy, ...rangoDelMes(hoy)).map((f) => ({
        id: Number(f.id),
        nombre: String(f.nombre),
        pista: String(f.pista),
        porMinuto: Number(f.por_minuto),
        porMes: Number(f.por_mes),
        apagada: f.apagada !== null,
        hoy: { pasados: Number(f.hoy_pasados), frenados: Number(f.hoy_frenados) },
        mes: { pasados: Number(f.mes_pasados), frenados: Number(f.mes_frenados) },
      }));
    },
  };
};

export type Llaves = ReturnType<typeof almacenDeLlaves>;
