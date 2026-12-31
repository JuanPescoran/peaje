/** Lo que este Peaje ha atendido desde que arrancó, para `/salud`. */
export const crearContadores = () => {
  let pedidos = 0;
  let errores = 0;
  let msTotal = 0;
  let msMaximo = 0;
  let enCurso = 0;
  return {
    entra: () => void enCurso++,
    sale: () => void enCurso--,
    enCurso: () => enCurso,
    anotar(estado: number, ms: number): void {
      pedidos++;
      if (estado >= 500) errores++;
      msTotal += ms;
      msMaximo = Math.max(msMaximo, ms);
    },
    leer: () => ({
      pedidos,
      errores,
      en_curso: enCurso,
      demora_media_ms: pedidos ? Math.round((msTotal / pedidos) * 10) / 10 : 0,
      demora_maxima_ms: msMaximo,
    }),
  };
};

export type Contadores = ReturnType<typeof crearContadores>;
