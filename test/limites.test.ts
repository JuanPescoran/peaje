import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { it } from 'node:test';

it('las reglas no conocen la base, la red, la pantalla, el reloj ni el azar', () => {
  for (const archivo of readdirSync('src/reglas')) {
    const codigo = readFileSync(`src/reglas/${archivo}`, 'utf8');
    const ajenos = [...codigo.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    assert.deepEqual(
      ajenos.filter((ruta) => !ruta.startsWith('./')),
      [],
      archivo,
    );
    assert.doesNotMatch(codigo, /Date\.now|new Date\(\)|Math\.random|process\.|console\./, archivo);
  }
});
