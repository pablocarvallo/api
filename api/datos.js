// GET /api/datos?archivo=movimientos/2026-11.json → { contenido, sha }
// GET /api/datos?carpeta=movimientos → { contenido: ["2026-11.json", …] }
// PUT /api/datos?archivo=… con { contenido, sha, mensaje } → { sha }. Con el sha leído antes: si otro dispositivo
// cambió el archivo mientras tanto, responde 409 y hay que volver a leerlo.
// Fotos de Regalos: PUT /api/datos?archivo=regalos/fotos/<id>.json con { contenido: { tipo, datos } } las crea (sin
// sha; si ya existía, responde { existia: true } y no la cambia) y DELETE las borra → { borrado }.
import { preparar, responder, cuerpo, manejar, error } from '../lib/http.js';
import { autorizar } from '../lib/llaves.js';
import { leerArchivo, escribirArchivo, borrarArchivo, crearArchivo } from '../lib/github.js';

const ARCHIVOS = /^(?:cuentas|pagos|creditos|gastos-medicos|mesadas|ciclos|rutinas|maletas|cartelera|regalos|ahorro|resumen|salud)\.json$|^movimientos\/\d{4}-(?:0[1-9]|1[0-2])\.json$|^regalos\/fotos\/[a-z0-9-]{4,40}\.json$/;
const SOLO_LECTURA = /^(?:resumen|salud)\.json$/;   // los calculan las tareas
const FOTO = /^regalos\/fotos\//;                     // una foto por archivo: { tipo, datos } en base64
const CARPETAS = ['movimientos'];
const MAX_BYTES = 900000;
const MAX_FOTO = 600000;

export function archivoPermitido(a) { return ARCHIVOS.test(String(a || '')); }

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET', 'PUT', 'DELETE'])) return;
  await manejar(res, async () => {
    const q = req.query || {};
    if (req.method === 'GET') {
      await autorizar(req, 'leer');
      if (q.carpeta) {
        if (!CARPETAS.includes(q.carpeta)) throw error(400, 'Carpeta no permitida');
        const { contenido } = await leerArchivo(q.carpeta);
        return responder(res, 200, { contenido: (contenido || []).filter((n) => /\.json$/.test(n)).sort() });
      }
      if (!archivoPermitido(q.archivo)) throw error(400, 'Archivo no permitido');
      return responder(res, 200, await leerArchivo(q.archivo));
    }
    const llave = await autorizar(req, 'escribir');
    if (!archivoPermitido(q.archivo)) throw error(400, 'Archivo no permitido');
    if (SOLO_LECTURA.test(q.archivo)) throw error(403, 'Este archivo lo calculan las tareas y no se escribe desde las apps');
    if (req.method === 'DELETE') {
      if (!FOTO.test(q.archivo)) throw error(403, 'Solo se pueden borrar las fotos de Regalos');
      return responder(res, 200, { borrado: await borrarArchivo(q.archivo, `${llave.nombre}: borra ${q.archivo}`) });
    }
    const b = cuerpo(req);
    if (!b.contenido || typeof b.contenido !== 'object') throw error(400, 'Falta el contenido');
    const bytes = Buffer.byteLength(JSON.stringify(b.contenido));
    if (bytes > MAX_BYTES) throw error(413, 'El archivo es demasiado grande');
    if (FOTO.test(q.archivo)) {
      const c = b.contenido;
      if (!/^image\/(?:jpeg|png|webp)$/.test(String(c.tipo)) || typeof c.datos !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(c.datos)) throw error(400, 'La foto debe tener { tipo, datos } en base64');
      if (bytes > MAX_FOTO) throw error(413, 'La foto es demasiado grande');
      // Cada foto tiene su propio id y no cambia: si ya estaba (un envío repetido sin señal), queda la que había
      const r = await crearArchivo(q.archivo, c, `${llave.nombre}: foto ${q.archivo.replace(FOTO, '')}`);
      return responder(res, 200, { existia: r.existia });
    }
    const mensaje = `${llave.nombre}: ${String(b.mensaje || 'actualiza ' + q.archivo).replace(/\s+/g, ' ').slice(0, 120)}`;
    const sha = await escribirArchivo(q.archivo, b.contenido, b.sha || null, mensaje);
    responder(res, 200, { sha });
  });
}
