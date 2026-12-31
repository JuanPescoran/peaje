export const MAXIMOS = { nombre: 60, porMinuto: 100_000, porMes: 1_000_000_000 } as const;

/** Se pegan sin verse desde una web o un chat, y harían dos nombres iguales a la vista. */
const SIN_ANCHO = /[\u200B\u2060\uFEFF]/g;

export interface LlaveNueva {
  nombre: string;
  porMinuto: number;
  porMes: number;
}

export type Revision = { valida: true; llave: LlaveNueva } | { valida: false; errores: string[] };

const entero = (texto: string, maximo: number): number | null => {
  const numero = /^\d{1,10}$/.test(texto.trim()) ? Number(texto) : 0;
  return numero >= 1 && numero <= maximo ? numero : null;
};

/** Convierte lo que llega de un formulario en una llave válida, o dice qué está mal. */
export const revisarLlave = (datos: { nombre: string; porMinuto: string; porMes: string }): Revision => {
  const nombre = datos.nombre.replace(SIN_ANCHO, '').trim();
  const porMinuto = entero(datos.porMinuto, MAXIMOS.porMinuto);
  const porMes = entero(datos.porMes, MAXIMOS.porMes);
  const errores: string[] = [];
  if (!nombre || nombre.length > MAXIMOS.nombre || /\p{Cc}/u.test(nombre)) {
    errores.push(`El nombre lleva de 1 a ${MAXIMOS.nombre} caracteres.`);
  }
  if (porMinuto === null) errores.push(`Por minuto va un entero de 1 a ${MAXIMOS.porMinuto}.`);
  if (porMes === null) errores.push(`Por mes va un entero de 1 a ${MAXIMOS.porMes}.`);
  if (errores.length > 0 || porMinuto === null || porMes === null) return { valida: false, errores };
  return { valida: true, llave: { nombre, porMinuto, porMes } };
};
