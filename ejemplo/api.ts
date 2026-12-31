/** API de mentira para probar Peaje. Con `?estado=418` responde ese estado; con `?demora=500`, tarda. */
import { createServer } from 'node:http';

const puerto = Number(process.env.PEAJE_EJEMPLO_PUERTO || 4000);
const host = process.env.PEAJE_HOST || '127.0.0.1';

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://ejemplo');
  const pedido = Number(url.searchParams.get('estado') ?? 200);
  const estado = Number.isInteger(pedido) && pedido >= 200 && pedido <= 599 ? pedido : 400;
  const demora = Math.min(Number(url.searchParams.get('demora')) || 0, 60_000);
  let recibidos = 0;
  req.on('data', (trozo: Buffer) => {
    recibidos += trozo.length;
  });
  req.on('end', () => {
    setTimeout(() => {
      res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        `${JSON.stringify({ saludo: 'Hola desde la API de mentira', metodo: req.method, ruta: url.pathname, bytes: recibidos })}\n`,
      );
    }, demora);
  });
}).listen(puerto, host, () => console.log(`API de mentira en http://${host}:${puerto}`));
