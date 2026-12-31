export const VENTANA_MS = 60_000;

export interface Consumo {
  porMinuto: number;
  porMes: number;
  usadosEnElMes: number;
  /** Momento del pedido admitido que ocupa el puesto `porMinuto` contando desde el último, si ya hubo tantos. */
  marca: number | null;
}

export type Limite = 'minuto' | 'mes';

export type Decision = { entra: true } | { entra: false; limite: Limite; vuelve: number };

/** El día de calendario en UTC, como `2026-12-31`. */
export const diaDe = (momento: number): string => new Date(momento).toISOString().slice(0, 10);

export const inicioDelMesSiguiente = (momento: number): number => {
  const fecha = new Date(momento);
  return Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth() + 1, 1);
};

/**
 * En ningún tramo de 60 s pasan más de `porMinuto` pedidos, ni en un mes más de `porMes`.
 * Si frenan los dos, manda el que termina más tarde: antes de ese momento no se puede volver.
 */
export const decidir = (ahora: number, consumo: Consumo): Decision => {
  const frenos: { limite: Limite; vuelve: number }[] = [];
  if (consumo.usadosEnElMes >= consumo.porMes) {
    frenos.push({ limite: 'mes', vuelve: inicioDelMesSiguiente(ahora) });
  }
  // Una marca a más de una ventana en el futuro solo sale de un reloj que se atrasó: no frena.
  if (consumo.marca !== null && Math.abs(ahora - consumo.marca) < VENTANA_MS) {
    frenos.push({ limite: 'minuto', vuelve: Math.min(consumo.marca, ahora) + VENTANA_MS });
  }
  const [peor] = frenos.sort((a, b) => b.vuelve - a.vuelve);
  return peor ? { entra: false, ...peor } : { entra: true };
};

/** Segundos enteros para `Retry-After`: se redondea hacia arriba, para que al volver sí entre. */
export const segundosDeEspera = (ahora: number, vuelve: number): number =>
  Math.max(1, Math.ceil((vuelve - ahora) / 1000));
