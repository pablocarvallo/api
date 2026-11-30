// Regalos compartido (Pablo, Flor, Piti y Emi). Cada llave sabe de quién es: el link personal de Regalos (tipo
// «regalos», con su persona) o la llave de dispositivo de Pablo, que además administra los links.
//
// GET    /api/regalos → { yo, admin, comun: { contenido, sha }, mios: { contenido, sha }, deseos: [...] }
// PUT    /api/regalos?archivo=mios|comun con { contenido, sha, mensaje } → { sha }. 409 si cambió entretanto.
// GET    /api/regalos?foto=<id>&autor=<persona> → { tipo, datos }: una foto propia o de una lista de deseos
// PUT    /api/regalos?foto=<id> con { contenido: { tipo, datos } } → { existia }. Se crea una vez y no cambia.
// DELETE /api/regalos?foto=<id> → { borrado }: solo las fotos propias
// GET    /api/regalos?enlaces=1 → { enlaces: { flor: { llave, creado }, … } } (solo Pablo)
// POST   /api/regalos?enlace=<persona> → { persona, llave }: crea o cambia el link personal (solo Pablo)
import { preparar, responder, cuerpo, manejar, error } from '../lib/http.js';
import { autorizar, llaveRegalos } from '../lib/llaves.js';
import { leerArchivo, escribirArchivo, borrarArchivo, crearArchivo } from '../lib/github.js';
import * as R from '../lib/regalos.js';

const MAX_FOTO = 600000;

async function quien(req) {
  const l = await autorizar(req, 'regalos');
  const yo = l.tipo === 'regalos' ? l.persona : 'pablo';
  if (!R.PERSONAS.includes(yo)) throw error(403, 'Esta llave no es de ninguna persona de Regalos');
  return { yo, admin: l.tipo === 'dispositivo', nombre: l.nombre };
}

async function leerFoto(autor, id) {
  let { contenido } = await leerArchivo(R.rutaFoto(autor, id));
  if (!contenido && autor === 'pablo') contenido = (await leerArchivo(R.rutaFotoAntigua(id))).contenido;   // de la versión 1.0
  return contenido;
}

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET', 'PUT', 'DELETE', 'POST'])) return;
  await manejar(res, async () => {
    const q = req.query || {};
    const { yo, admin, nombre } = await quien(req);

    /* Links personales (solo Pablo) */
    if (q.enlaces || q.enlace) {
      if (!admin) throw error(403, 'Solo Pablo administra los links');
      if (req.method === 'GET') return responder(res, 200, { enlaces: (await leerArchivo(R.RUTA_ENLACES)).contenido || {} });
      if (req.method !== 'POST' || !R.PERSONAS.includes(q.enlace)) throw error(400, 'Indica de quién es el link');
      const { llave } = await llaveRegalos(q.enlace, R.NOMBRES[q.enlace]);
      for (let intento = 0; intento < 3; intento++) {
        const { contenido, sha } = await leerArchivo(R.RUTA_ENLACES);
        const e = contenido || {};
        e[q.enlace] = { llave, creado: new Date().toISOString() };
        try { await escribirArchivo(R.RUTA_ENLACES, e, sha, 'Regalos: link de ' + R.NOMBRES[q.enlace]); break; }
        catch (err) { if (err.github !== 409 || intento === 2) throw err; }
      }
      return responder(res, 200, { persona: q.enlace, llave });
    }

    /* Fotos */
    if (q.foto) {
      if (!R.ID.test(String(q.foto))) throw error(400, 'Foto no válida');
      if (req.method === 'GET') {
        const autor = q.autor || yo;
        if (!R.PERSONAS.includes(autor)) throw error(400, 'Persona no válida');
        if (autor !== yo && !R.fotoVisible(yo, autor, q.foto, (await leerArchivo(R.rutaDe(autor))).contenido || R.archivoVacio())) throw error(404, 'Foto no encontrada');
        const f = await leerFoto(autor, q.foto);
        if (!f) throw error(404, 'Foto no encontrada');
        return responder(res, 200, { tipo: f.tipo, datos: f.datos });
      }
      if (req.method === 'DELETE') {
        let borrado = await borrarArchivo(R.rutaFoto(yo, q.foto), `Regalos · ${nombre}: borra una foto`);
        if (!borrado && yo === 'pablo') borrado = await borrarArchivo(R.rutaFotoAntigua(q.foto), `Regalos · ${nombre}: borra una foto`);
        return responder(res, 200, { borrado });
      }
      if (req.method !== 'PUT') throw error(405, 'Método no permitido');
      const c = cuerpo(req).contenido || {};
      if (!/^image\/(?:jpeg|png|webp)$/.test(String(c.tipo)) || typeof c.datos !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(c.datos)) throw error(400, 'La foto debe tener { tipo, datos } en base64');
      if (Buffer.byteLength(JSON.stringify(c)) > MAX_FOTO) throw error(413, 'La foto es demasiado grande');
      const r = await crearArchivo(R.rutaFoto(yo, q.foto), { tipo: c.tipo, datos: c.datos }, `Regalos · ${nombre}: foto`);
      return responder(res, 200, { existia: r.existia });
    }

    /* Vista y archivos */
    if (req.method === 'GET') return responder(res, 200, Object.assign({ admin }, R.vista(yo, await R.leerTodo())));
    if (req.method !== 'PUT') throw error(405, 'Método no permitido');
    const b = cuerpo(req);
    const mensaje = `Regalos · ${R.NOMBRES[yo]}: ${String(b.mensaje || 'actualiza').replace(/\s+/g, ' ').slice(0, 120)}`;
    if (q.archivo === 'mios') {
      R.revisarArchivo(yo, b.contenido);
      return responder(res, 200, { sha: await escribirArchivo(R.rutaDe(yo), b.contenido, b.sha || null, mensaje) });
    }
    if (q.archivo === 'comun') {
      R.revisarComun(b.contenido);
      return responder(res, 200, { sha: await escribirArchivo(R.RUTA_COMUN, b.contenido, b.sha || null, mensaje) });
    }
    throw error(400, 'Archivo no permitido');
  });
}
