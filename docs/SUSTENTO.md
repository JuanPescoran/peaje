# Sustento

Qué se aplicó, dónde, y la frase de la guía que lo sostiene. Se comprueba con el script `sustento.py` de la skill, que abre cada enlace y busca la frase.

## Límite y proxy

| Qué se aplicó                                                                | Archivo                 | Guía                                                    | Frase                                                                                        |
| ---------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 429 para quien se pasa                                                       | `src/http/avisos.ts`    | [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html) | «The 429 status code indicates that the user has sent too many requests»                     |
| `Retry-After` en segundos, redondeado hacia arriba                           | `src/reglas/cupo.ts`    | [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html) | «how long the user agent ought to wait before making a follow-up request»                    |
| `WWW-Authenticate` en cada 401                                               | `src/http/avisos.ts`    | [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html) | «MUST send a WWW-Authenticate header field»                                                  |
| Avisos propios como `application/problem+json`                               | `src/http/avisos.ts`    | [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) | «Problem details can be used with any HTTP status code»                                      |
| No se reenvían las cabeceras de un solo tramo ni las que nombra `Connection` | `src/http/cabeceras.ts` | [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html) | «Intermediaries MUST parse a received Connection header field before a message is forwarded» |
| El marco del cuerpo lo declara Peaje, para que no se cuele un segundo pedido | `src/http/portero.ts`   | [RFC 9112](https://www.rfc-editor.org/rfc/rfc9112.html) | «is a technique that exploits differences in protocol parsing among various recipients»      |
| Minuto deslizante exacto, guardando solo las últimas N admisiones            | `src/datos/llaves.ts`   | decisión propia                                         |                                                                                              |
| La respuesta de la API no recibe cabeceras de Peaje, ni el número de pedido  | `src/http/portero.ts`   | decisión propia: el pedido fue «sin cambiarlo»          |                                                                                              |

## Datos

| Qué se aplicó                                                                       | Archivo                | Guía                                                                         | Frase                                                                              |
| ----------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `BEGIN IMMEDIATE`: el candado se toma antes de leer el conteo                       | `src/datos/base.ts`    | [SQLite, transacciones](https://www.sqlite.org/lang_transaction.html)        | «causes the database connection to start a new write immediately»                  |
| Modo WAL, con todos los Peajes en la misma computadora                              | `src/datos/base.ts`    | [SQLite, WAL](https://www.sqlite.org/wal.html)                               | «All processes using a database must be on the same host computer»                 |
| Versión del esquema en `user_version`                                               | `src/datos/base.ts`    | [SQLite, pragmas](https://www.sqlite.org/pragma.html)                        | «The user_version pragma will get or set the value of the user-version integer»    |
| Respaldo en caliente con `VACUUM INTO`                                              | `scripts/respaldar.ts` | [SQLite, VACUUM](https://www.sqlite.org/lang_vacuum.html)                    | «an alternative to the backup API for generating backup copies of a live database» |
| `node:sqlite`, sin paquetes. Es síncrono: cada decisión ocupa el proceso un momento | `src/datos/llaves.ts`  | [Node, SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)         | «All APIs exposed by this class execute synchronously.»                            |
| TypeScript sin compilar; los tipos se revisan aparte con `tsc`                      | `tsconfig.json`        | [Node, TypeScript](https://nodejs.org/docs/latest-v24.x/api/typescript.html) | «replace TypeScript syntax with whitespace, and no type checking is performed»     |

## Seguridad

| Qué se aplicó                                                                               | Archivo                 | Guía                                                                                                                | Frase                                                                               |
| ------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| La llave va en una cabecera, nunca en la URL                                                | `src/http/portero.ts`   | [OWASP REST](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)                         | «Passwords, security tokens, and API keys should not appear in the URL»             |
| Solo se guarda el SHA-256. Sin hash lento: la llave son 256 bits al azar, no una contraseña | `src/datos/llaves.ts`   | decisión propia                                                                                                     |                                                                                     |
| El registro no lleva llaves ni parámetros                                                   | `src/registro.ts`       | [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)                            | «should usually not be recorded directly in the logs»                               |
| Los formularios de otro origen se rechazan                                                  | `src/panel/servidor.ts` | [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) | «If the Origin header is present, verify that its value matches the target origin.» |
| `Cache-Control: no-store` en el panel, que muestra la llave nueva                           | `src/panel/servidor.ts` | [OWASP cabeceras](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)                     | «for sensitive responses to prohibit storage in compliant HTTP caches»              |
| HTTP Basic para el panel, sin HTTPS: solo escucha en `127.0.0.1`                            | `src/panel/servidor.ts` | decisión propia                                                                                                     |                                                                                     |

## Entrega

| Qué se aplicó                                                                        | Archivo                    | Guía                                                                       | Frase                                                          |
| ------------------------------------------------------------------------------------ | -------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| El contenedor no corre como root                                                     | `Dockerfile`               | [Docker](https://docs.docker.com/build/building/best-practices/)           | «use USER to change to a non-root user»                        |
| Imagen base fijada por su huella                                                     | `Dockerfile`               | [Docker](https://docs.docker.com/build/building/best-practices/)           | «you can pin the image version to a specific digest»           |
| Acciones del CI fijadas por commit                                                   | `.github/workflows/ci.yml` | [GitHub](https://docs.github.com/en/actions/reference/security/secure-use) | «Pin actions to a full-length commit SHA»                      |
| La pantalla se revisa con axe en el navegador                                        | `e2e/panel.spec.ts`        | [Playwright](https://playwright.dev/docs/accessibility-testing)            | «test your application for many types of accessibility issues» |
| Ajustes por variables de entorno                                                     | `src/config.ts`            | [12factor](https://12factor.net/config)                                    | «The twelve-factor app stores config in environment variables» |
| La medición de carga no está en el CI: en un equipo compartido falla por la latencia | `scripts/medir.ts`         | decisión propia                                                            |                                                                |
