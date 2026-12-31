# Peaje

Un portero delante de tu API: le das a cada persona o programa una llave con su límite, y el que se pasa espera.

Sirve cuando compartes una API y uno solo puede gastársela a todos. Lo difícil fueron dos cosas: que dos Peajes prendidos a la vez nunca dejen pasar uno de más, y que la respuesta llegue igual aunque quien llama suba lento, baje lento o la API corte la conexión.

> **In short (English):** Peaje is a small rate-limiting reverse proxy. Each API key has a per-minute (exact sliding window) and per-month quota. Several instances on the same machine share one limit through SQLite transactions. Over-limit requests get `429` with `Retry-After`; keys can be revoked instantly; a web panel shows usage. Node 24 + TypeScript, no runtime dependencies. Run it with `npm start`.

![Panel de Peaje con tres llaves, su uso de hoy y del mes](docs/panel.png)

## Probarlo

Necesitas [Node 24](https://nodejs.org) o más nuevo. No hay nada que instalar.

```sh
npm start
```

Prende una API de mentira y **dos Peajes** (8080 y 8081) con un solo límite, y muestra la dirección y la clave del panel.

1. Abre `http://127.0.0.1:9090`, con cualquier usuario y esa clave, y crea una llave con 2 pedidos por minuto. Cópiala: se muestra una sola vez.
2. Pide tres veces, alternando los dos Peajes:

```sh
curl -i -H "X-API-Key: TU_LLAVE" http://127.0.0.1:8080/hola   # 200
curl -i -H "X-API-Key: TU_LLAVE" http://127.0.0.1:8081/hola   # 200
curl -i -H "X-API-Key: TU_LLAVE" http://127.0.0.1:8080/hola   # 429
```

El tercero recibe cuándo volver:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 60
Content-Type: application/problem+json; charset=utf-8

{"title":"Llegaste al límite por minuto","status":429,"limite":"minuto","puede_volver":"2026-12-31T20:43:31.876Z", ...}
```

### Con Docker

```sh
docker compose up --build
docker compose exec peaje1 cat /datos/panel.clave   # la clave del panel
```

Si un puerto está ocupado: `PUERTO_1=28080 PUERTO_2=28081 PANEL_1=29090 PANEL_2=29091 docker compose up`.

## Qué hace

- **Dos límites por llave.** Por minuto: en ningún tramo de 60 segundos pasan más. Por mes: mes de calendario en tu zona horaria.
- **No toca la respuesta.** Estado, cabeceras y bytes de tu API llegan iguales (las cabeceras propias de cada conexión, como `Connection`, no se reenvían).
- **Un solo límite entre varios Peajes** de la misma computadora: cada decisión se toma y se anota en una transacción de SQLite.
- **Apagar una llave** vale en el siguiente pedido, en todos los Peajes. Los pedidos que ya estaban en curso terminan.
- **Panel** con lo que pasó y lo que se frenó, hoy y en el mes.

A la API de atrás le llega todo menos `X-API-Key` y `Host`, más un `X-Request-Id` para seguir el pedido en los registros.

| Respuesta de Peaje | Cuándo                                                                       |
| ------------------ | ---------------------------------------------------------------------------- |
| 401                | Sin llave, o la llave no existe o está apagada                               |
| 429                | Se pasó de su límite; `Retry-After` dice en cuántos segundos vuelve          |
| 502 / 504          | Tu API no contestó, o tardó demasiado                                        |
| 503                | Demasiados pedidos a la vez, o no se pudo contar: ante la duda no pasa nadie |

El contrato está en [`docs/openapi.json`](docs/openapi.json).

## Con tu API

```sh
PEAJE_API=http://127.0.0.1:3000 npm start
```

| Variable                | Por defecto             | Qué es                                                                    |
| ----------------------- | ----------------------- | ------------------------------------------------------------------------- |
| `PEAJE_API`             | `http://127.0.0.1:4000` | Tu API: solo el origen, sin ruta. Si la pones, no se prende la de mentira |
| `PEAJE_PUERTO`          | `8080`                  | Puerto de los pedidos (`npm start` usa también el siguiente)              |
| `PEAJE_PUERTO_PANEL`    | `9090`                  | Puerto del panel y de `/salud` (y el siguiente)                           |
| `PEAJE_HOST`            | `127.0.0.1`             | Dónde escucha. Con `0.0.0.0` queda visible en tu red, sin HTTPS           |
| `PEAJE_DATOS`           | `datos`                 | Carpeta de la base y de la clave del panel                                |
| `PEAJE_CLAVE_PANEL`     | se genera               | Clave del panel, de 12 caracteres o más                                   |
| `PEAJE_ESPERA_MS`       | `30000`                 | Cuánto puede estar callada tu API antes del 504                           |
| `PEAJE_MAXIMO_A_LA_VEZ` | `500`                   | Pedidos en curso por Peaje antes del 503; una llave ocupa hasta la mitad  |
| `PEAJE_EJEMPLO_PUERTO`  | `4000`                  | Puerto de la API de mentira                                               |
| `PEAJE_ZONA`            | la de tu computadora    | Cuándo empiezan el día y el mes; igual en todos los Peajes                |

Un solo Peaje: `node src/main.ts`. `GET /salud` en el puerto del panel dice si puede contar, y cuántos pedidos, errores, demora y pedidos en curso lleva.

## Respaldar y recuperar

```sh
npm run backup                 # copia en caliente a datos/respaldos/
```

Para recuperar, apaga todos los Peajes y:

```sh
rm -f datos/peaje.db-wal datos/peaje.db-shm
cp datos/respaldos/EL_QUE_QUIERAS.db datos/peaje.db
```

Con Docker los datos están en un volumen, así que los mismos pasos van dentro del contenedor:

```sh
docker compose exec peaje1 node scripts/respaldar.ts
docker compose stop peaje1 peaje2
docker compose run --rm peaje1 sh -c 'rm -f /datos/peaje.db-wal /datos/peaje.db-shm && cp /datos/respaldos/EL_QUE_QUIERAS.db /datos/peaje.db'
docker compose start peaje1 peaje2
```

Al restaurar se vuelve al estado de la copia: **apaga otra vez las llaves que hayas apagado después** de hacerla.

Ese respaldo queda en el mismo volumen: sácalo con `docker compose cp peaje1:/datos/respaldos .`. `docker compose down -v` borra el volumen.

## Cómo está hecho

```
src/reglas/   decide quién pasa: funciones puras, sin base, red ni reloj
src/datos/    SQLite: esquema con versión y la transacción que cuenta
src/http/     el proxy y los avisos
src/panel/    la pantalla, HTML del servidor sin JavaScript
```

Las llaves son 256 bits al azar y solo se guarda su SHA-256. El panel pide clave, escucha solo en tu computadora y rechaza formularios de otras páginas. Los registros no llevan llaves ni parámetros de la URL.

Más: [decisiones y metas](docs/DECISIONES.md) · [sustento: qué se aplicó y con qué guía](docs/SUSTENTO.md)

## Comprobarlo

```sh
npm ci
npm run typecheck && npm run lint
npm test                                  # o npm run coverage
npx playwright install chromium && npm run test:e2e
npm run measure                           # carga contra las metas
```

## Lo que no hace

- Es para **una** computadora: la base es un archivo y no se comparte por red.
- No da HTTPS. Para exponerlo fuera, ponle delante algo que lo dé.
- No reenvía WebSocket ni los trailers de una respuesta.
- No se editan límites ni se vuelve a prender una llave: se crea otra, con otro nombre (el de la apagada sigue en la lista).
- Cada 429 también se anota en la base: una llave que insiste a toda velocidad, ya frenada, consume CPU y escrituras y hace más lentas a las demás.
- Si tu API cierra una conexión justo cuando se iba a reutilizar, los pedidos repetibles sin cuerpo se reintentan; un `POST` recibe 502 y gasta cupo.
- No corta a quien deja de leer su respuesta: ocupa uno de los puestos a la vez hasta que se va.
- La latencia que agrega es de pocos milisegundos con la máquina quieta, pero con la máquina cargada pasó de la meta: ver [lo medido](docs/DECISIONES.md#lo-medido).

Licencia [MIT](LICENSE).
