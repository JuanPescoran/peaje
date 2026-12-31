import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type RequestListener, request } from 'node:http';
import { connect } from 'node:net';
import { describe, it, type TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { abrirBase } from '../src/datos/base.ts';
import { almacenDeLlaves } from '../src/datos/llaves.ts';
import { crearContadores } from '../src/http/contadores.ts';
import { crearPortero } from '../src/http/portero.ts';
import { carpetaTemporal, escuchar, llamar } from './apoyo.ts';

interface Recibido {
  req: IncomingMessage;
  cuerpo: string;
}

const eco: RequestListener = (_, res) => res.end('ok');

const montar = async (
  t: TestContext,
  api: RequestListener = eco,
  ajustes: { esperaMs?: number; maximo?: number; sinLeer?: boolean } = {},
) => {
  const base = abrirBase(carpetaTemporal(t));
  t.after(() => base.close());
  const llaves = almacenDeLlaves(base);
  const recibidos: Recibido[] = [];
  const registro: Record<string, unknown>[] = [];
  const atras = await escuchar(
    t,
    createServer((req, res) => {
      // Con `sinLeer`, la API contesta sin esperar el cuerpo.
      if (ajustes.sinLeer) return void api(req, res);
      let cuerpo = '';
      req.on('data', (trozo) => {
        cuerpo += trozo;
      });
      req.on('end', () => {
        recibidos.push({ req, cuerpo });
        api(req, res);
      });
    }),
  );
  const portero = await escuchar(
    t,
    crearPortero({
      llaves,
      api: new URL(atras),
      esperaMs: ajustes.esperaMs ?? 2000,
      maximoALaVez: ajustes.maximo ?? 50,
      contadores: crearContadores(),
      registrar: (suceso) => registro.push(suceso),
    }),
  );
  const llave = llaves.crear({ nombre: 'Ana', porMinuto: 100, porMes: 1000 }) ?? '';
  const usados = () => llaves.listar().find((f) => f.nombre === 'Ana')?.hoy.pasados;
  return { base, llaves, portero, llave, con: { 'X-API-Key': llave }, recibidos, registro, usados };
};

/** Manda bytes tal cual, para probar pedidos que un cliente normal no arma. */
const enCrudo = (url: string, texto: string): Promise<string> =>
  new Promise((listo, falla) => {
    const { port } = new URL(url);
    const conexion = connect(Number(port), '127.0.0.1', () => conexion.write(texto));
    let respuesta = '';
    conexion.on('data', (trozo) => {
      respuesta += trozo;
    });
    conexion.on('end', () => listo(respuesta));
    conexion.on('error', falla);
  });

describe('lo que vuelve de la API', () => {
  it('llega con el mismo estado, las mismas cabeceras y los mismos bytes', async (t) => {
    const comprimido = gzipSync('hola '.repeat(100));
    const { portero, con } = await montar(t, (_, res) => {
      res.sendDate = false;
      res.writeHead(418, 'Soy una tetera', [
        'Content-Encoding',
        'gzip',
        'Set-Cookie',
        'a=1',
        'Set-Cookie',
        'b=2',
        'X-MayusculaS',
        'Sí',
        'Content-Length',
        String(comprimido.length),
      ]);
      res.end(comprimido);
    });
    const r = await llamar(`${portero}/te`, { cabeceras: con });
    assert.equal(r.estado, 418);
    assert.deepEqual(r.cuerpo, comprimido);
    assert.deepEqual(r.cabeceras['set-cookie'], ['a=1', 'b=2']);
    assert.ok(r.crudas.includes('X-MayusculaS'));
    for (const propia of ['x-request-id', 'date', 'ratelimit', 'via'])
      assert.equal(r.cabeceras[propia], undefined, propia);
  });

  it('pasa igual los errores de la API y las respuestas sin cuerpo', async (t) => {
    const { portero, con } = await montar(t, (req, res) => {
      res.writeHead(req.url === '/roto' ? 500 : 204).end();
    });
    assert.equal((await llamar(`${portero}/roto`, { cabeceras: con })).estado, 500);
    assert.equal((await llamar(`${portero}/nada`, { cabeceras: con })).estado, 204);
  });
});

describe('lo que llega a la API', () => {
  it('recibe método, ruta, parámetros, cuerpo y cabeceras, pero nunca la llave', async (t) => {
    const { portero, con, recibidos } = await montar(t);
    await llamar(`${portero}/a/b%20c?x=1&x=2`, {
      metodo: 'PUT',
      cabeceras: {
        ...con,
        Authorization: 'Bearer de-la-api',
        Connection: 'x-solo-de-este-tramo',
        'X-Solo-De-Este-Tramo': '1',
      },
      cuerpo: 'contenido',
    });
    const [{ req, cuerpo } = {} as Recibido] = recibidos;
    assert.equal(req.method, 'PUT');
    assert.equal(req.url, '/a/b%20c?x=1&x=2');
    assert.equal(cuerpo, 'contenido');
    assert.equal(req.headers.authorization, 'Bearer de-la-api');
    assert.equal(req.headers['x-api-key'], undefined);
    assert.equal(req.headers['x-solo-de-este-tramo'], undefined);
    assert.match(String(req.headers['x-request-id']), /^[\w-]{36}$/);
  });

  it('no deja colar un segundo pedido en el cuerpo de un GET por trozos', async (t) => {
    const { portero, llave, recibidos, usados } = await montar(t);
    const escondido = 'GET /admin HTTP/1.1\r\nHost: x\r\n\r\n';
    await enCrudo(
      portero,
      `GET /uno HTTP/1.1\r\nHost: x\r\nX-API-Key: ${llave}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n` +
        `${escondido.length.toString(16)}\r\n${escondido}\r\n0\r\n\r\n`,
    );
    await llamar(`${portero}/dos`, { cabeceras: { 'X-API-Key': llave } });
    assert.deepEqual(
      recibidos.map((r) => r.req.url),
      ['/uno', '/dos'],
    );
    assert.equal(recibidos[0]?.cuerpo, escondido);
    assert.equal(usados(), 2);
  });

  it('rechaza rutas absolutas y codificaciones que no sabe reenviar, sin gastar cupo', async (t) => {
    const { portero, llave, recibidos, usados } = await montar(t);
    const cabeza = `Host: x\r\nX-API-Key: ${llave}\r\nConnection: close\r\n`;
    assert.match(await enCrudo(portero, `GET http://otro.example/ HTTP/1.1\r\n${cabeza}\r\n`), /^HTTP\/1.1 400/);
    const gzip = `POST / HTTP/1.1\r\n${cabeza}Transfer-Encoding: gzip, chunked\r\n\r\n0\r\n\r\n`;
    assert.match(await enCrudo(portero, gzip), /^HTTP\/1.1 501/);
    assert.equal(recibidos.length, 0);
    assert.equal(usados(), 0);
  });
});

describe('quién pasa', () => {
  it('sin llave, con una inventada o con una apagada responde 401 y la API no se entera', async (t) => {
    const { portero, con, llaves, recibidos } = await montar(t);
    const sinPermiso: Record<string, string>[] = [{}, { 'X-API-Key': 'pj_inventada' }];
    for (const cabeceras of sinPermiso) {
      const r = await llamar(portero, { cabeceras });
      assert.equal(r.estado, 401);
      assert.ok(r.cabeceras['www-authenticate']);
    }
    llaves.apagar(1);
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 401);
    assert.equal(recibidos.length, 0);
  });

  it('el que se pasa recibe 429 con el momento en que puede volver', async (t) => {
    const { portero, llaves, recibidos } = await montar(t);
    const corta = llaves.crear({ nombre: 'Corta', porMinuto: 1, porMes: 10 }) ?? '';
    await llamar(portero, { cabeceras: { 'X-API-Key': corta } });
    const r = await llamar(portero, { cabeceras: { 'X-API-Key': corta } });
    assert.equal(r.estado, 429);
    assert.equal(r.cabeceras['retry-after'], '60');
    const aviso = JSON.parse(r.cuerpo.toString());
    assert.equal(aviso.limite, 'minuto');
    assert.ok(Date.parse(aviso.puede_volver) - Date.now() > 58_000);
    assert.equal(recibidos.length, 1);
  });

  it('el registro no lleva la llave ni los parámetros', async (t) => {
    const { portero, con, llave, registro } = await montar(t);
    await llamar(`${portero}/ver?token=secreto`, { cabeceras: con });
    await new Promise((seguir) => setTimeout(seguir, 20));
    const escrito = JSON.stringify(registro);
    assert.ok(escrito.includes('"ruta":"/ver"'));
    assert.ok(!escrito.includes('secreto') && !escrito.includes(llave));
  });
});

describe('cuando algo falla', () => {
  it('502 si la API corta la conexión, y queda anotado por qué', async (t) => {
    const { portero, con, registro } = await montar(t, (req) => req.socket.destroy());
    const r = await llamar(portero, { cabeceras: con });
    assert.equal(r.estado, 502);
    assert.ok(r.cabeceras['x-request-id']);
    assert.ok(registro.some((s) => s.nivel === 'error' && s.intento === 'reenviar GET /' && s.motivo));
  });

  it('504 si la API no contesta a tiempo', async (t) => {
    const { portero, con } = await montar(t, () => {}, { esperaMs: 100 });
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 504);
  });

  it('503 sin gastar cupo cuando ya hay demasiados a la vez', async (t) => {
    let soltar = () => {};
    const { portero, con, usados } = await montar(
      t,
      (_, res) => {
        soltar = () => res.end('ok');
      },
      { maximo: 1 },
    );
    const primero = llamar(portero, { cabeceras: con });
    while (usados() !== 1) await new Promise((seguir) => setTimeout(seguir, 5));
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 503);
    assert.equal(usados(), 1);
    await new Promise((seguir) => setTimeout(seguir, 20));
    soltar();
    assert.equal((await primero).estado, 200);
  });

  it('una llave con pedidos lentos no deja sin puesto a las demás', async (t) => {
    const soltar: (() => void)[] = [];
    const { portero, con, llaves, usados } = await montar(
      t,
      (req, res) => {
        if (req.url === '/lento') soltar.push(() => res.end('ok'));
        else res.end('ok');
      },
      { maximo: 4 },
    );
    const lentos = [1, 2].map(() => llamar(`${portero}/lento`, { cabeceras: con }));
    while (soltar.length < 2) await new Promise((seguir) => setTimeout(seguir, 5));
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 503);
    assert.equal(usados(), 2, 'el que no encontró puesto no gasta cupo');
    const otra = llaves.crear({ nombre: 'Beto', porMinuto: 5, porMes: 50 }) ?? '';
    assert.equal((await llamar(portero, { cabeceras: { 'X-API-Key': otra } })).estado, 200);
    for (const terminar of soltar) terminar();
    for (const lento of lentos) assert.equal((await lento).estado, 200);
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 200);
  });

  it('503 y nadie pasa si no se puede contar', async (t) => {
    const { portero, con, base, recibidos } = await montar(t);
    base.exec('DROP TABLE uso');
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 503);
    assert.equal(recibidos.length, 0);
  });
});

const dormir = (ms: number) => new Promise((seguir) => setTimeout(seguir, ms));

const hasta = async (condicion: () => boolean) => {
  for (let i = 0; i < 400 && !condicion(); i++) await dormir(5);
  assert.ok(condicion(), 'no pasó en 2 s');
};

describe('la espera es para la API, no para quien llama', () => {
  it('quien sube su cuerpo despacio no recibe 504', async (t) => {
    const { portero, con } = await montar(t, eco, { esperaMs: 200 });
    const estado = await new Promise<number | undefined>((listo, falla) => {
      const pedido = request(
        portero,
        { method: 'POST', headers: { ...con, 'Content-Length': '6' }, agent: false },
        (r) => {
          r.resume();
          listo(r.statusCode);
        },
      );
      pedido.on('error', falla);
      pedido.write('abc');
      setTimeout(() => pedido.end('def'), 600);
    });
    assert.equal(estado, 200);
  });

  it('quien baja despacio recibe la respuesta entera', async (t) => {
    const grande = Buffer.alloc(64 * 1024 * 1024, 1);
    const { portero, con } = await montar(t, (_, res) => res.end(grande), { esperaMs: 200 });
    const recibidos = await new Promise<number>((listo, falla) => {
      const pedido = request(portero, { headers: con, agent: false }, (r) => {
        let bytes = 0;
        r.on('data', (trozo: Buffer) => {
          bytes += trozo.length;
        });
        r.on('error', () => {}); // Si se corta, lo dice la cuenta de bytes.
        r.on('close', () => listo(bytes));
        r.pause();
        setTimeout(() => r.resume(), 800);
      });
      pedido.on('error', falla);
      pedido.end();
    });
    assert.equal(recibidos, grande.length);
  });
});

describe('cuando la API contesta antes de leer el cuerpo', () => {
  it('su respuesta llega, no un 502 de Peaje', async (t) => {
    const { portero, con } = await montar(t, (_, res) => res.writeHead(413, { Connection: 'close' }).end('no'), {
      sinLeer: true,
    });
    const r = await llamar(portero, { metodo: 'POST', cabeceras: con, cuerpo: Buffer.alloc(16 * 1024 * 1024) });
    assert.equal(r.estado, 413);
  });
});

describe('quien se va antes de la respuesta', () => {
  it('no queda anotado como un 200', async (t) => {
    const { portero, con, recibidos, registro } = await montar(t, () => {});
    const pedido = request(portero, { headers: con, agent: false });
    pedido.on('error', () => {});
    pedido.end();
    await hasta(() => recibidos.length === 1);
    pedido.destroy();
    await hasta(() => registro.some((s) => s.estado !== undefined));
    assert.notEqual(registro.find((s) => s.estado !== undefined)?.estado, 200);
  });

  it('se cancela en la API y libera su puesto', async (t) => {
    let cancelados = 0;
    const { portero, con, recibidos } = await montar(
      t,
      (req, res) => {
        if (req.url === '/colgado') res.on('close', () => cancelados++);
        else res.end('ok');
      },
      { maximo: 1 },
    );
    const pedido = request(`${portero}/colgado`, { headers: con, agent: false });
    pedido.on('error', () => {});
    pedido.end();
    await hasta(() => recibidos.length === 1);
    pedido.destroy();
    await hasta(() => cancelados === 1);
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 200);
  });
});

describe('otros bordes del proxy', () => {
  it('no devuelve las cabeceras de un solo tramo que manda la API', async (t) => {
    const { portero, con } = await montar(t, (_, res) => {
      res.writeHead(200, {
        Connection: 'x-interna',
        'X-Interna': '1',
        'Proxy-Authenticate': 'Basic',
        'X-Publica': '1',
      });
      res.end('ok');
    });
    const r = await llamar(portero, { cabeceras: con });
    assert.equal(r.cabeceras['x-interna'], undefined);
    assert.equal(r.cabeceras['proxy-authenticate'], undefined);
    assert.equal(r.cabeceras['x-publica'], '1');
  });

  it('conserva un X-Request-Id razonable y cambia el que no lo es', async (t) => {
    const { portero, con, recibidos } = await montar(t);
    await llamar(portero, { cabeceras: { ...con, 'X-Request-Id': 'abc-123' } });
    await llamar(portero, { cabeceras: { ...con, 'X-Request-Id': 'con espacios' } });
    assert.equal(recibidos[0]?.req.headers['x-request-id'], 'abc-123');
    assert.match(String(recibidos[1]?.req.headers['x-request-id']), /^[\w-]{36}$/);
  });

  it('si la API corta a media respuesta, quien llama no la recibe como completa', async (t) => {
    const { portero, con } = await montar(t, (_, res) => {
      res.write('mitad', () => res.socket?.destroy());
    });
    await assert.rejects(llamar(portero, { cabeceras: con }));
  });

  it('502 si la API manda un estado que no se puede reenviar', async (t) => {
    const { portero, con } = await montar(t, (req) => {
      req.socket.end('HTTP/1.1 099 Raro\r\nContent-Length: 0\r\n\r\n');
    });
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 502);
  });
});

describe('cuando la API cierra una conexión que se iba a reutilizar', () => {
  /** Contesta el primer pedido de cada conexión y corta al recibir el segundo. */
  const montarCortante = async (t: TestContext) => {
    const usadas = new WeakSet<object>();
    const vistos: string[] = [];
    const montaje = await montar(t, (req, res) => {
      vistos.push(req.method ?? '');
      if (usadas.has(req.socket)) return void req.socket.destroy();
      usadas.add(req.socket);
      res.end('ok');
    });
    await llamar(montaje.portero, { cabeceras: montaje.con });
    await dormir(20);
    return { ...montaje, vistos };
  };

  it('repite en una conexión nueva lo que se puede repetir, contando un solo pedido', async (t) => {
    const { portero, con, usados } = await montarCortante(t);
    assert.equal((await llamar(portero, { cabeceras: con })).estado, 200);
    assert.equal(usados(), 2);
  });

  it('no repite un POST: la API pudo haberlo hecho', async (t) => {
    const { portero, con, vistos } = await montarCortante(t);
    assert.equal((await llamar(portero, { metodo: 'POST', cabeceras: con, cuerpo: 'x' })).estado, 502);
    assert.deepEqual(vistos, ['GET', 'POST']);
  });
});

it('probar llaves inventadas no espera el candado de escritura', async (t) => {
  const carpeta = carpetaTemporal(t);
  const base = abrirBase(carpeta);
  const otra = abrirBase(carpeta);
  t.after(() => {
    otra.exec('ROLLBACK');
    otra.close();
    base.close();
  });
  otra.exec('BEGIN IMMEDIATE');
  assert.equal(almacenDeLlaves(base).admitir('pj_inventada').tipo, 'desconocida');
});
