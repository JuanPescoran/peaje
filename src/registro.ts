/** Una línea JSON por suceso. Nunca recibe llaves, cuerpos ni parámetros de la URL. */
export type Registrar = (suceso: Record<string, unknown>) => void;

export const registrarEnConsola: Registrar = (suceso) => {
  process.stdout.write(`${JSON.stringify({ fecha: new Date().toISOString(), ...suceso })}\n`);
};

export const motivoDe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
