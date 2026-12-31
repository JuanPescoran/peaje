import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const CLAVE = 'clave-de-prueba-larga';
test.use({ httpCredentials: { username: 'yo', password: CLAVE } });

let datos: string;
const procesos: ChildProcess[] = [];
let panel: string;
let peaje: string;

test.beforeAll(async ({ playwright }, info) => {
  const base = 18_000 + info.parallelIndex * 10;
  datos = mkdtempSync(join(tmpdir(), 'peaje-e2e-'));
  const env = {
    PEAJE_DATOS: datos,
    PEAJE_CLAVE_PANEL: CLAVE,
    PEAJE_EJEMPLO_PUERTO: String(base),
    PEAJE_API: `http://127.0.0.1:${base}`,
    PEAJE_PUERTO: String(base + 1),
    PEAJE_PUERTO_PANEL: String(base + 2),
  };
  for (const archivo of ['ejemplo/api.ts', 'src/main.ts']) procesos.push(spawn(process.execPath, [archivo], { env }));
  peaje = `http://127.0.0.1:${base + 1}`;
  panel = `http://127.0.0.1:${base + 2}`;
  const pedidos = await playwright.request.newContext();
  await expect(async () => expect((await pedidos.get(`${panel}/salud`)).ok()).toBe(true)).toPass();
  await pedidos.dispose();
});

test.afterAll(() => {
  for (const proceso of procesos.splice(0)) proceso.kill();
  rmSync(datos, { recursive: true, force: true });
});

const sinFallasDeAcceso = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

const sinDesborde = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('crear una llave, gastarla, verlo en el panel y apagarla', async ({ page, request }, info) => {
  const nombre = `Aplicación móvil ${info.project.name}`;
  const errores: string[] = [];
  page.on('console', (mensaje) => mensaje.type() === 'error' && errores.push(mensaje.text()));
  await page.goto(panel);
  await sinFallasDeAcceso(page);

  await page.getByLabel('Nombre').fill(nombre);
  await page.getByLabel('Pedidos por minuto').fill('2');
  await page.getByRole('button', { name: 'Crear llave' }).click();
  const llave = (await page.getByRole('status').locator('code').textContent()) ?? '';
  expect(llave).toMatch(/^pj_/);
  await sinFallasDeAcceso(page);
  await sinDesborde(page);

  const estados: number[] = [];
  for (let i = 0; i < 3; i++) estados.push((await request.get(peaje, { headers: { 'X-API-Key': llave } })).status());
  expect(estados).toEqual([200, 200, 429]);

  await page.getByRole('link', { name: 'Actualizar' }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
  const fila = page.getByRole('row').filter({ hasText: nombre });
  await expect(fila).toContainText('2 pasaron1 frenados');
  await sinFallasDeAcceso(page);
  await sinDesborde(page);

  // Solo con teclado.
  await fila.locator('summary').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: `Sí, apagar ${nombre}` })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('row').filter({ hasText: nombre })).toContainText('Apagada');
  expect((await request.get(peaje, { headers: { 'X-API-Key': llave } })).status()).toBe(401);
  expect(errores).toEqual([]);
});
