import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fc from 'fast-check';
import { decidir, diaDe, inicioDelMesSiguiente, segundosDeEspera, VENTANA_MS } from '../src/reglas/cupo.ts';
import { MAXIMOS, revisarLlave } from '../src/reglas/llave.ts';

const libre = { porMinuto: 3, porMes: 100, usadosEnElMes: 0, marca: null };
const mediodia = Date.parse('2026-06-15T12:00:00Z');

describe('decidir', () => {
  it('deja pasar a quien tiene cupo', () => {
    assert.deepEqual(decidir(mediodia, libre), { entra: true });
  });

  it('frena por minuto hasta que la marca cumple 60 s', () => {
    const marca = mediodia - 45_000;
    assert.deepEqual(decidir(mediodia, { ...libre, marca }), {
      entra: false,
      limite: 'minuto',
      vuelve: marca + 60_000,
    });
    assert.deepEqual(decidir(marca + VENTANA_MS, { ...libre, marca }), { entra: true });
  });

  it('frena por mes hasta el primer instante del mes siguiente, también al cambiar de año', () => {
    const ahora = Date.parse('2026-12-31T15:00:00Z');
    assert.deepEqual(decidir(ahora, { ...libre, usadosEnElMes: 100 }), {
      entra: false,
      limite: 'mes',
      vuelve: Date.parse('2027-01-01T00:00:00Z'),
    });
  });

  it('si frenan los dos, avisa el que termina más tarde', () => {
    const casiAnoNuevo = Date.parse('2026-12-31T23:59:50Z');
    const decision = decidir(casiAnoNuevo, { ...libre, usadosEnElMes: 100, marca: casiAnoNuevo - 1000 });
    assert.deepEqual(decision, { entra: false, limite: 'minuto', vuelve: casiAnoNuevo + 59_000 });
  });

  it('no deja a nadie esperando horas si el reloj se atrasa', () => {
    assert.deepEqual(decidir(mediodia, { ...libre, marca: mediodia + 3_600_000 }), { entra: true });
    // Con un atraso corto se espera un poco más de 60 s: lo avisado tiene que alcanzar.
    const marca = mediodia + 500;
    assert.deepEqual(decidir(mediodia, { ...libre, marca }), {
      entra: false,
      limite: 'minuto',
      vuelve: marca + 60_000,
    });
  });

  it('con miles de llegadas al azar: nunca más que el límite en 60 s, y quien espera lo avisado entra', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.array(fc.integer({ min: 0, max: 90_000 }), { maxLength: 120 }),
        (porMinuto, saltos) => {
          const admitidos: number[] = [];
          const marca = () => admitidos.at(-porMinuto) ?? null;
          let ahora = mediodia;
          for (const salto of saltos) {
            ahora += salto;
            const consumo = { porMinuto, porMes: 1_000_000, usadosEnElMes: admitidos.length, marca: marca() };
            const decision = decidir(ahora, consumo);
            if (decision.entra) {
              admitidos.push(ahora);
              assert.ok(admitidos.filter((m) => m > ahora - VENTANA_MS).length <= porMinuto);
            } else {
              const despues = ahora + segundosDeEspera(ahora, decision.vuelve) * 1000;
              assert.equal(decidir(despues, consumo).entra, true);
              assert.equal(decidir(decision.vuelve - 1, consumo).entra, false);
            }
          }
        },
      ),
    );
  });
});

describe('calendario y espera', () => {
  it('cuenta el día en UTC', () => {
    assert.equal(diaDe(Date.parse('2026-12-31T23:59:59.999Z')), '2026-12-31');
    assert.equal(inicioDelMesSiguiente(Date.parse('2028-02-29T10:00:00Z')), Date.parse('2028-03-01T00:00:00Z'));
  });

  it('redondea la espera hacia arriba y nunca avisa cero', () => {
    assert.equal(segundosDeEspera(0, 1), 1);
    assert.equal(segundosDeEspera(0, 1001), 2);
    assert.equal(segundosDeEspera(0, 0), 1);
  });
});

describe('revisarLlave', () => {
  const buena = { nombre: ' Ana ', porMinuto: '10', porMes: '1000' };

  it('limpia y convierte lo que llega del formulario', () => {
    assert.deepEqual(revisarLlave(buena), { valida: true, llave: { nombre: 'Ana', porMinuto: 10, porMes: 1000 } });
  });

  it('rechaza nombres vacíos, largos o con caracteres de control, y números que no son enteros positivos', () => {
    for (const nombre of ['', '   ', 'a'.repeat(MAXIMOS.nombre + 1), 'a\nb']) {
      assert.equal(revisarLlave({ ...buena, nombre }).valida, false, JSON.stringify(nombre));
    }
    for (const numero of ['', '0', '-1', '1.5', '1e3', 'diez', String(MAXIMOS.porMinuto + 1)]) {
      assert.equal(revisarLlave({ ...buena, porMinuto: numero }).valida, false, numero);
    }
    assert.equal(revisarLlave({ ...buena, porMes: String(MAXIMOS.porMes + 1) }).valida, false);
  });

  it('no revienta con ningún texto', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), fc.string(), (nombre, porMinuto, porMes) => {
        const revision = revisarLlave({ nombre, porMinuto, porMes });
        if (revision.valida) assert.ok(revision.llave.porMinuto >= 1 && revision.llave.porMes >= 1);
        else assert.ok(revision.errores.length > 0);
      }),
    );
  });
});
