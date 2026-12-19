// /api/push · GET: la clave pública VAPID (para suscribirse). POST { suscripcion, app }: guarda una suscripción de
// notificaciones del dispositivo en suscripciones.json de datos. DELETE { endpoint, app }: la quita.
// Una suscripción por dispositivo y app (finanzas o casa): si se vuelve a suscribir, reemplaza la anterior.
import { createHash } from 'node:crypto';
import { preparar, responder, cuerpo, manejar, error } from '../lib/http.js';
import { autorizar } from '../lib/llaves.js';
import { leerArchivo, escribirArchivo } from '../lib/github.js';
import { suscripcionValida } from '../lib/push.js';

const ARCHIVO = 'suscripciones.json';
const APPS = ['finanzas', 'casa'];
const huella = (texto) => createHash('sha256').update(String(texto)).digest('hex').slice(0, 24);

// Deja la lista sin las suscripciones de esta llave y app, y agrega la nueva (si se da)
export function actualizarSuscripciones(lista, llave, app, nueva = null) {
  const sin = lista.filter((s) => !(s.llave === llave.id && s.app === app));
  if (!nueva) return sin;
  return sin.concat({ id: huella(nueva.endpoint), app, llave: llave.id, nombre: llave.nombre, endpoint: nueva.endpoint, keys: { p256dh: nueva.keys.p256dh, auth: nueva.keys.auth }, creada: new Date().toISOString() });
}

// Quita la suscripción de esta llave y app que tenga ese endpoint
export function quitarSuscripcion(lista, llave, app, endpoint) {
  return lista.filter((s) => !(s.llave === llave.id && s.app === app && s.endpoint === endpoint));
}

// Escribe la lista con control de versión; repite si otro cambio llegó al mismo tiempo
async function guardar(cambiar) {
  for (let intento = 1; ; intento++) {
    const { contenido, sha } = await leerArchivo(ARCHIVO);
    const datos = contenido || { suscripciones: [] };
    datos.suscripciones = cambiar(datos.suscripciones || []);
    try {
      await escribirArchivo(ARCHIVO, datos, sha, 'Notificaciones: suscripciones actualizadas');
      return;
    } catch (e) {
      if (e.github !== 409 || intento >= 3) throw e;
    }
  }
}

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET', 'POST', 'DELETE'])) return;
  await manejar(res, async () => {
    if (req.method === 'GET') {
      if (!process.env.VAPID_PUBLIC) throw error(503, 'Las notificaciones todavía no están configuradas');
      return responder(res, 200, { clave: process.env.VAPID_PUBLIC });
    }
    const llave = await autorizar(req, 'push');
    const b = cuerpo(req);
    const app = APPS.includes(b.app) ? b.app : null;
    if (!app) throw error(400, 'App de notificaciones no válida');
    if (req.method === 'POST') {
      if (!suscripcionValida(b.suscripcion)) throw error(400, 'Suscripción no válida');
      await guardar((lista) => actualizarSuscripciones(lista, llave, app, b.suscripcion));
      return responder(res, 200, { ok: true });
    }
    if (typeof b.endpoint !== 'string') throw error(400, 'Falta el endpoint');
    await guardar((lista) => quitarSuscripcion(lista, llave, app, b.endpoint));
    responder(res, 200, { ok: true });
  });
}
