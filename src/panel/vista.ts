import { createHash } from 'node:crypto';
import type { Resumen } from '../datos/llaves.ts';
import { MAXIMOS } from '../reglas/llave.ts';

const ESTILO = `
:root{color-scheme:light dark;--borde:#8886;--suave:#8881}
*{box-sizing:border-box}
body{font:16px/1.5 system-ui,sans-serif;max-width:64rem;margin:0 auto;padding:1rem}
h1{margin:0}h2{margin-top:2rem}
form.nueva{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));align-items:end}
label{display:grid;gap:.25rem}
input,button,summary{font:inherit;padding:.5rem .75rem;border:1px solid var(--borde);border-radius:.4rem}
input{width:100%}
button,summary{cursor:pointer;background:var(--suave)}
.aviso{border:2px solid;border-radius:.5rem;padding:0 1rem;margin:1rem 0;overflow-wrap:anywhere}
code{font-size:1.05em;user-select:all}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:.5rem;border-bottom:1px solid var(--borde);overflow-wrap:anywhere}
small{display:block;opacity:.8}
@media (max-width:40rem){
thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
table,tbody,tr,th,td{display:block}
tr{border:1px solid var(--borde);border-radius:.5rem;margin-bottom:.75rem;padding:.25rem}
th,td{border:0;padding:.25rem .5rem}
td::before{content:attr(data-titulo) ": ";font-weight:600}
}`;

export const POLITICA = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(ESTILO).digest('base64')}'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;

const ENTIDADES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapar = (texto: string): string => texto.replace(/[&<>"']/g, (c) => ENTIDADES[c] ?? c);

const numero = new Intl.NumberFormat('es-PE');

const fila = (llave: Resumen): string => {
  const nombre = escapar(llave.nombre);
  const uso = ({ pasados, frenados }: Resumen['hoy']) =>
    `${numero.format(pasados)} pasaron<small>${numero.format(frenados)} frenados</small>`;
  const accion = llave.apagada
    ? 'Apagada'
    : `<details><summary aria-label="Apagar ${nombre}">Apagar</summary>
<form method="post" action="/llaves/${llave.id}/apagar"><p>No se puede volver a prender.</p>
<button aria-label="Sí, apagar ${nombre}">Sí, apagar</button></form></details>`;
  return `<tr><th scope="row">${nombre}<small>${escapar(llave.pista)}…</small></th>
<td data-titulo="Límite">${numero.format(llave.porMinuto)} por minuto<small>${numero.format(llave.porMes)} por mes</small></td>
<td data-titulo="Hoy"><div>${uso(llave.hoy)}</div></td>
<td data-titulo="Este mes"><div>${uso(llave.mes)}</div></td>
<td data-titulo="Estado">${accion}</td></tr>`;
};

const tabla = (llaves: Resumen[]): string =>
  llaves.length === 0
    ? '<p>Todavía no hay llaves. Crea la primera arriba.</p>'
    : `<table><thead><tr><th scope="col">Llave</th><th scope="col">Límite</th><th scope="col">Hoy</th>
<th scope="col">Este mes</th><th scope="col">Estado</th></tr></thead><tbody>${llaves.map(fila).join('')}</tbody></table>`;

/** Lo que se escribió en el formulario, para no perderlo si algo está mal. */
export interface Escrito {
  nombre: string;
  porMinuto: string;
  porMes: string;
}

export interface Aviso {
  errores?: string[];
  escrito?: Escrito;
  nueva?: { nombre: string; llave: string };
}

const avisoDe = ({ errores, nueva }: Aviso): string => {
  if (errores) return `<div class="aviso" role="alert">${errores.map((e) => `<p>${escapar(e)}</p>`).join('')}</div>`;
  if (!nueva) return '';
  return `<div class="aviso" role="status"><p><strong>Llave de ${escapar(nueva.nombre)}.</strong>
Cópiala ahora: no se vuelve a mostrar.</p><p><code>${nueva.llave}</code></p></div>`;
};

const ICONO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 14V3h3v11zM5 5h9v3H5z" fill="#c2410c"/></svg>')}`;
const VACIO: Escrito = { nombre: '', porMinuto: '60', porMes: '10000' };

const formularioDe = ({
  nombre,
  porMinuto,
  porMes,
}: Escrito): string => `<form class="nueva" method="post" action="/llaves">
<label>Nombre<input name="nombre" required maxlength="${MAXIMOS.nombre}" autocomplete="off" value="${escapar(nombre)}"></label>
<label>Pedidos por minuto<input name="porMinuto" type="number" required min="1" max="${MAXIMOS.porMinuto}" value="${escapar(porMinuto)}"></label>
<label>Pedidos por mes<input name="porMes" type="number" required min="1" max="${MAXIMOS.porMes}" value="${escapar(porMes)}"></label>
<button>Crear llave</button></form>`;

export const pagina = (llaves: Resumen[], zona: string, aviso: Aviso = {}): string => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Peaje</title><link rel="icon" href="${ICONO}"><style>${ESTILO}</style></head><body><main>
<h1>Peaje</h1><p>Quién usa tu API y cuánto. Los días y los meses van con la hora de ${escapar(zona)}.</p>
${avisoDe(aviso)}
<h2>Nueva llave</h2>
${formularioDe(aviso.escrito ?? VACIO)}
<h2>Llaves</h2><p><a href="/">Actualizar</a></p>
${tabla(llaves)}
</main></body></html>`;
