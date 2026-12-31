export const VENTANA_MS = 60_000;

export interface Consumo {
  porMinuto: number;
  porMes: number;
  usadosEnElMes: number;
  /** Cuándo empieza el mes que sigue, en la zona de este Peaje. */
  mesSiguiente: number;
  /** Momento del pedido admitido que ocupa el puesto `porMinuto` contando desde el último, si ya hubo tantos. */
  marca: number | null;
}

export type Limite = 'minuto' | 'mes';

export type Decision = { entra: true } | { entra: false; limite: Limite; vuelve: number };

export interface Calendario {
  /** El día de calendario en esa zona, como `2026-12-31`. */
  diaDe(momento: number): string;
  inicioDelMesSiguiente(momento: number): number;
}

/** Los días y los meses de una zona horaria, como `America/Lima`. */
export const calendarioDe = (zona: string): Calendario => {
  const formato = new Intl.DateTimeFormat('sv-SE', { timeZone: zona, dateStyle: 'short', timeStyle: 'medium' });
  /** La hora de pared de la zona, leída como si fuera UTC. */
  const enPared = (momento: number): number => Date.parse(`${formato.format(momento).replace(' ', 'T')}Z`);
  return {
    diaDe: (momento) => formato.format(momento).slice(0, 10),
    inicioDelMesSiguiente: (momento) => {
      const hoy = new Date(enPared(momento));
      const buscado = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1);
      // Dos vueltas: la diferencia con UTC puede cambiar entre hoy y el día 1.
      const cerca = buscado - (enPared(buscado) - buscado);
      return cerca - (enPared(cerca) - buscado);
    },
  };
};

/**
 * En ningún tramo de 60 s pasan más de `porMinuto` pedidos, ni en un mes más de `porMes`.
 * Si frenan los dos, manda el que termina más tarde: antes de ese momento no se puede volver.
 */
export const decidir = (ahora: number, consumo: Consumo): Decision => {
  const frenos: { limite: Limite; vuelve: number }[] = [];
  if (consumo.usadosEnElMes >= consumo.porMes) {
    frenos.push({ limite: 'mes', vuelve: consumo.mesSiguiente });
  }
  // Una marca a más de una ventana en el futuro solo sale de un reloj que se atrasó: no frena.
  if (consumo.marca !== null && Math.abs(ahora - consumo.marca) < VENTANA_MS) {
    frenos.push({ limite: 'minuto', vuelve: consumo.marca + VENTANA_MS });
  }
  const [peor] = frenos.sort((a, b) => b.vuelve - a.vuelve);
  return peor ? { entra: false, ...peor } : { entra: true };
};

/** Segundos enteros para `Retry-After`: se redondea hacia arriba, para que al volver sí entre. */
export const segundosDeEspera = (ahora: number, vuelve: number): number =>
  Math.max(1, Math.ceil((vuelve - ahora) / 1000));
