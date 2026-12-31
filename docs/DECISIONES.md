# Decisiones

Escritas antes del código. Los números son metas; lo medido está en el README.

## Metas

| Qué                                      | Número                                                                                                                                                    | Por qué ese número                                                | Cómo se mide                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------- |
| Rapidez: lo que Peaje suma a cada pedido | p99 ≤ 20 ms más que ir directo, con 50 a la vez                                                                                                           | Quien llama no debe notar el portero                              | `npm run measure`                           |
| Rapidez: abrir el panel                  | ≤ 1 s con 1000 llaves y un mes de uso                                                                                                                     | Más de 1 s ya se siente como espera                               | `npm run measure`                           |
| Cantidad: pedidos y llaves               | ≥ 500 pedidos por segundo por Peaje, con 1000 llaves                                                                                                      | Sobra para una API que corre en una computadora                   | `npm run measure`                           |
| Disponibilidad: cuánto puede estar caído | Vuelve en ≤ 10 s si el proceso muere, con Docker                                                                                                          | Es un solo equipo: si se apaga, no hay respaldo en caliente       | `restart: unless-stopped` en `compose.yaml` |
| Datos que se pueden perder               | Si se corta la luz, los últimos segundos de conteo; 0 llaves creadas o apagadas. Si se daña el disco, lo posterior al último respaldo (24 h si es diario) | Un conteo de menos es tolerable; una llave apagada que revive, no | `npm run backup` y la prueba de restaurar   |
| Costo al mes                             | 0, con todo incluido                                                                                                                                      | Sin nube ni cuentas pagadas                                       | No hay servicios externos                   |

## Por qué así

| Decisión                                                                  | Qué se descartó                                                                           | De dónde sale                                                 | Qué se rompe primero con diez veces más                                         |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Node 24 y TypeScript sin dependencias al ejecutar                         | Express o Fastify: para un proxy, `node:http` basta y `npm start` corre sin instalar nada | Documentación de Node sobre TypeScript y `node:sqlite`        | Un proceso usa un solo núcleo; se prenden más                                   |
| SQLite en un archivo, en modo WAL                                         | Redis (otra pieza que instalar); contar en memoria (dos Peajes tendrían dos límites)      | sqlite.org: WAL exige que todos estén en la misma computadora | Hay un solo escritor a la vez; con varias computadoras haría falta otro almacén |
| Minuto deslizante exacto: en ningún tramo de 60 s pasan más que el límite | Minuto de reloj: deja pasar el doble en el cambio de minuto                               | Decisión propia                                               | Guarda una fila por pedido admitido del último minuto y por llave               |
| Mes y día de calendario en UTC                                            | Zona de cada computadora: dos Peajes podrían contar distinto                              | Decisión propia                                               | Nada                                                                            |
| Un pedido cuenta cuando Peaje lo admite, aunque la API de atrás falle     | Devolver el cupo: permitiría insistir sin límite contra una API caída                     | Decisión propia                                               | Nada                                                                            |
| La llave viaja en `X-API-Key`, que no llega a la API de atrás             | `Authorization`, que la API de atrás puede necesitar; la URL, que queda en registros      | OWASP REST Security                                           | Nada                                                                            |
| El panel va en otro puerto, solo local y con clave                        | Una ruta dentro del proxy: le quitaría rutas a la API de atrás                            | Decisión propia                                               | Nada                                                                            |
| La respuesta de la API de atrás no lleva cabeceras de Peaje               | Agregar `X-Request-Id` o el cupo restante: el pedido fue «sin cambiarlo»                  | El pedido                                                     | El número de pedido solo sale en el registro y en lo que recibe la API de atrás |
| Si la base no responde, no pasa nadie (503)                               | Dejar pasar: el límite dejaría de existir                                                 | Decisión propia                                               | Nada                                                                            |
| Guía de estilo: Biome recomendado                                         | ESLint y Prettier: dos herramientas                                                       | biomejs.dev                                                   | Nada                                                                            |

## Qué se protege

| Qué                  | De quién                                           | Por dónde entraría   | Qué lo frena                                                 | A quién podría dejar fuera                                   |
| -------------------- | -------------------------------------------------- | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| Las llaves           | De quien lea la base o un respaldo                 | El archivo           | Solo se guarda su SHA-256; son 256 bits al azar              | A quien pierde su llave: se crea otra                        |
| El panel             | De otro programa o página en la misma computadora  | El puerto del panel  | Clave, escucha local y rechazo de formularios de otro origen | A quien pierde la clave: está en `datos/panel.clave`         |
| La API de atrás      | De quien se pasa                                   | El proxy             | El límite por llave y un tope de pedidos a la vez            | Si hay demasiados a la vez, también a quien tiene cupo (503) |
| El cupo de una llave | De quien no la tiene                               | Probar llaves        | Sin llave válida no se cuenta ni se escribe nada             | A nadie                                                      |
| El conteo            | De pedidos con marcos ambiguos (request smuggling) | Cabeceras del pedido | Analizador estricto de Node y marco reescrito hacia la API   | A clientes HTTP mal formados                                 |

## Datos de personas

| Dato                                             | Para qué se pide         | Cuánto se guarda        | Cómo se corrige y se borra                                              |
| ------------------------------------------------ | ------------------------ | ----------------------- | ----------------------------------------------------------------------- |
| El nombre de la llave (puede ser de una persona) | Saber de quién es el uso | Mientras exista la base | No se edita ni se borra desde el panel; borrando `datos/` se borra todo |

No se guardan direcciones IP, cuerpos ni parámetros de la URL.

## Cómo se vuelve atrás

El código: `git revert` del commit. Los datos: con Peaje apagado, se reemplaza `datos/peaje.db` por un respaldo hecho con `npm run backup` (ver README). La prueba `test/respaldo.test.ts` lo ensaya.

## No aplica
