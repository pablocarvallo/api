// GET /api/vista-previa?url=<link de un producto> → { titulo, tienda, precio, precioOtraMoneda, foto, url }
// Para Regalos: al pegar el link de un producto se traen su nombre, la tienda, el precio en pesos y la foto (como
// data URL, para que la app la achique y la guarde). Si la tienda no deja leer la página responde 502 con el motivo.
import { preparar, responder, manejar } from '../lib/http.js';
import { autorizar } from '../lib/llaves.js';
import { vistaPrevia } from '../lib/vista-previa.js';

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET'])) return;
  await manejar(res, async () => {
    await autorizar(req, 'vista-previa');
    responder(res, 200, await vistaPrevia((req.query || {}).url));
  });
}
