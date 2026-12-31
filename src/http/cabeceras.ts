/** Valen solo para un tramo de la conexión (RFC 9110 §7.6.1). */
const DE_UN_TRAMO = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

/** Aunque `Connection` las nombre, sin ellas el mensaje pierde su destino o su tamaño. */
const NECESARIAS = new Set(['content-length', 'host']);

/**
 * Filtra cabeceras crudas (`[nombre, valor, nombre, valor…]`) conservando orden, mayúsculas y
 * repeticiones. `conexion` es el valor de la cabecera `Connection` del mismo mensaje.
 */
export const deExtremoAExtremo = (crudas: string[], conexion = '', ademas: string[] = []): string[] => {
  const fuera = new Set([...DE_UN_TRAMO, ...ademas]);
  for (const nombre of conexion.toLowerCase().split(',')) {
    if (!NECESARIAS.has(nombre.trim())) fuera.add(nombre.trim());
  }
  return crudas.filter((_, i) => !fuera.has((crudas[i - (i % 2)] ?? '').toLowerCase()));
};
