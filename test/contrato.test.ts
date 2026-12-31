import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { it } from 'node:test';
import { avisos } from '../src/http/avisos.ts';
import { escuchar, llamar } from './apoyo.ts';

const contrato = JSON.parse(readFileSync('docs/openapi.json', 'utf8'));

it('cada aviso que escribe Peaje está en el contrato y cumple su forma', async (t) => {
  const freno = { tipo: 'frenada', id: 1, limite: 'mes', ahora: 0, vuelve: 5000 } as const;
  const todos: ((res: ServerResponse) => void)[] = Object.entries(avisos).map(([nombre, aviso]) =>
    nombre === 'frenado' ? (res) => avisos.frenado(res, freno) : (aviso as (res: ServerResponse) => void),
  );
  const url = await escuchar(
    t,
    createServer((req, res) => todos[Number(req.url?.slice(1))]?.(res)),
  );
  const declaradas = contrato.paths['/{ruta}'].get.responses;
  const vistos = new Set<string>();

  for (const i of todos.keys()) {
    const r = await llamar(`${url}/${i}`);
    const estado = String(r.estado);
    vistos.add(estado);
    assert.ok(declaradas[estado], `${estado} no está en el contrato`);
    assert.match(String(r.cabeceras['content-type']), /^application\/problem\+json/);
    const esquema = contrato.components.schemas[r.estado === 429 ? 'Freno' : 'Aviso'];
    const cuerpo = JSON.parse(r.cuerpo.toString());
    assert.deepEqual(Object.keys(cuerpo).sort(), [...esquema.required].sort());
    assert.equal(cuerpo.status, r.estado);
  }
  assert.deepEqual(
    [...vistos].sort(),
    Object.keys(declaradas)
      .filter((e) => e !== 'default')
      .sort(),
  );
});
