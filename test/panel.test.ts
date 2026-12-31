import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { leerConfig } from '../src/config.ts';
import { abrirBase, transaccion } from '../src/datos/base.ts';
import { almacenDeLlaves } from '../src/datos/llaves.ts';
import { crearContadores } from '../src/http/contadores.ts';
import { crearPanel } from '../src/panel/servidor.ts';
import { carpetaTemporal, escuchar, llamar } from './apoyo.ts';

const CLAVE = 'clave-de-prueba-larga';
const autorizado = { Authorization: `Basic ${Buffer.from(`yo:${CLAVE}`).toString('base64')}` };
const formulario = { ...autorizado, 'Content-Type': 'application/x-www-form-urlencoded' };

const montar = async (t: TestContext) => {
  const base = abrirBase(carpetaTemporal(t));
  t.after(() => base.close());
  const llaves = almacenDeLlaves(base);
  const url = await escuchar(
    t,
    crearPanel({
      llaves,
      clave: CLAVE,
      contadores: crearContadores(),
      comprobarBase: () => transaccion(base, () => undefined),
      registrar: () => {},
    }),
  );
  const enviar = (ruta: string, cuerpo = '', cabeceras: Record<string, string> = formulario) =>
    llamar(url + ruta, { metodo: 'POST', cabeceras, cuerpo });
  return { url, llaves, enviar, base };
};

describe('panel', () => {
  it('pide la clave para ver y para cambiar', async (t) => {
    const { url, enviar, llaves } = await montar(t);
    const mala = `Basic ${Buffer.from('yo:otra').toString('base64')}`;
    const sinPermiso: Record<string, string>[] = [{}, { Authorization: mala }, { Authorization: 'Bearer x' }];
    for (const cabeceras of sinPermiso) {
      assert.equal((await llamar(url, { cabeceras })).estado, 401);
    }
    assert.equal((await enviar('/llaves', 'nombre=a&porMinuto=1&porMes=1', {})).estado, 401);
    assert.equal(llaves.listar().length, 0);
  });

  it('muestra la llave una sola vez', async (t) => {
    const { url, enviar } = await montar(t);
    const creada = await enviar('/llaves', 'nombre=Ana&porMinuto=5&porMes=50');
    assert.equal(creada.estado, 201);
    const llave = /pj_[\w-]{43}/.exec(creada.cuerpo.toString())?.[0];
    assert.ok(llave);
    assert.equal(creada.cabeceras['cache-control'], 'no-store');
    const despues = (await llamar(url, { cabeceras: autorizado })).cuerpo.toString();
    assert.ok(despues.includes('Ana') && !despues.includes(llave));
    assert.equal((await enviar('/llaves', 'nombre=Ana&porMinuto=5&porMes=50')).estado, 409);
  });

  it('explica qué está mal y no deja meter HTML por el nombre', async (t) => {
    const { enviar } = await montar(t);
    const mala = await enviar('/llaves', 'nombre=&porMinuto=0&porMes=x');
    assert.equal(mala.estado, 400);
    assert.equal(mala.cuerpo.toString().match(/<p>(El nombre|Por minuto|Por mes)/g)?.length, 3);
    const rara = await enviar('/llaves', `nombre=${encodeURIComponent('<script>"x"</script>')}&porMinuto=1&porMes=1`);
    assert.ok(!rara.cuerpo.toString().includes('<script>'));
    assert.ok(rara.cuerpo.toString().includes('&lt;script&gt;'));
    assert.equal((await enviar('/llaves', `nombre=${'a'.repeat(5000)}`)).estado, 413);
  });

  it('rechaza formularios de otra página aunque el navegador mande la clave', async (t) => {
    const { url, enviar, llaves } = await montar(t);
    const datos = 'nombre=Ana&porMinuto=5&porMes=50';
    const ajenos: Record<string, string>[] = [
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'same-site' },
      { Origin: 'http://otro.example' },
      { Origin: 'null' },
    ];
    for (const extra of ajenos) {
      assert.equal((await enviar('/llaves', datos, { ...formulario, ...extra })).estado, 403, JSON.stringify(extra));
    }
    assert.equal(llaves.listar().length, 0);
    assert.equal((await enviar('/llaves', datos, { ...formulario, Origin: url })).estado, 201);
  });

  it('apaga una llave y vuelve a la lista', async (t) => {
    const { enviar, llaves } = await montar(t);
    await enviar('/llaves', 'nombre=Ana&porMinuto=5&porMes=50');
    const r = await enviar('/llaves/1/apagar');
    assert.equal(r.estado, 303);
    assert.equal(r.cabeceras.location, '/');
    assert.equal(llaves.listar()[0]?.apagada, true);
    assert.equal((await enviar('/otra')).estado, 404);
  });

  it('/salud responde sin clave y dice si la base no sirve', async (t) => {
    const { url, base } = await montar(t);
    const bien = await llamar(`${url}/salud`);
    assert.equal(bien.estado, 200);
    assert.equal(JSON.parse(bien.cuerpo.toString()).estado, 'bien');
    base.close();
    const mal = await llamar(`${url}/salud`);
    assert.equal(mal.estado, 503);
    base.open();
  });
});

describe('configuración', () => {
  it('nombra la variable que está mal', (t) => {
    const datos = carpetaTemporal(t);
    const con = (env: Record<string, string>) => () => leerConfig({ PEAJE_DATOS: datos, ...env });
    assert.throws(con({ PEAJE_PUERTO: 'abc' }), /PEAJE_PUERTO/);
    assert.throws(con({ PEAJE_API: 'http://x/ruta' }), /PEAJE_API/);
    assert.throws(con({ PEAJE_API: 'ftp://x' }), /PEAJE_API/);
    assert.throws(con({ PEAJE_CLAVE_PANEL: 'corta' }), /PEAJE_CLAVE_PANEL/);
  });

  it('crea la clave del panel una vez y la reutiliza', (t) => {
    const env = { PEAJE_DATOS: carpetaTemporal(t) };
    const primera = leerConfig(env).clave;
    assert.equal(primera.length, 24);
    assert.equal(leerConfig(env).clave, primera);
  });
});
