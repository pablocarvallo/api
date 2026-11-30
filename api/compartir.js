// GET /api/compartir?t=<enlace> → lista de deseos «Yo» de Regalos, de solo lectura, para la página lista.html.
// GET /api/compartir?t=<enlace>&foto=<id> → { tipo, datos } de la foto de una de esas ideas.
// No usa llave de dispositivo: el enlace (t) es la llave. Se crea, se cambia y se desactiva en Regalos → Ajustes →
// Compartir mis ideas, y vive en «compartir» de regalos.json. Solo entrega las ideas de «Yo» aún no recibidas, sin
// notas ni nada de las demás personas.
import { timingSafeEqual, createHash } from 'node:crypto';
import { preparar, responder, manejar, error } from '../lib/http.js';
import { leerArchivo } from '../lib/github.js';

let copia = null, copiaHora = 0;
async function regalos(nueva) {
  if (!nueva && copia && Date.now() - copiaHora < 60000) return copia;
  copia = (await leerArchivo('regalos.json')).contenido || {};
  copiaHora = Date.now();
  return copia;
}
export function olvidarCopia() { copia = null; }

const h = (t) => createHash('sha256').update(String(t)).digest();
function enlaceValido(c, t) {
  if (!c || !c.activo || typeof c.token !== 'string' || c.token.length < 16) return false;
  return timingSafeEqual(h(c.token), h(t));
}

// Las ideas que se muestran: de la persona «yo», en estado «idea»
export function ideasCompartidas(d) {
  const yo = (d.personas || []).find((p) => p.tipo === 'yo');
  if (!yo) return [];
  const ocasiones = new Map((d.ocasiones || []).map((o) => [o.id, o.nombre]));
  return (d.regalos || []).filter((r) => r.persona === yo.id && r.estado === 'idea').map((r) => ({
    id: r.id, titulo: r.titulo || '', tienda: r.tienda || '', url: /^https?:\/\//.test(r.url || '') ? r.url : '',
    precio: Number.isFinite(r.precio) ? r.precio : null, ocasion: r.ocasion && r.ocasion !== 'ninguna' ? ocasiones.get(r.ocasion) || '' : '',
    foto: !!r.foto, creado: r.creado || null,
  }));
}

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET'])) return;
  await manejar(res, async () => {
    const q = req.query || {};
    const t = String(q.t || '');
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(t)) throw error(404, 'Este enlace no existe o ya no está activo.');
    let d = await regalos(false);
    if (!enlaceValido(d.compartir, t) && Date.now() - copiaHora > 5000) d = await regalos(true);   // un enlace recién creado
    if (!enlaceValido(d.compartir, t)) throw error(404, 'Este enlace no existe o ya no está activo.');
    const ideas = ideasCompartidas(d);
    if (q.foto) {
      const idea = ideas.find((x) => x.id === q.foto);
      const r = idea && (d.regalos || []).find((x) => x.id === idea.id);
      if (!r || !r.foto || !/^[a-z0-9-]{4,40}$/.test(r.foto)) throw error(404, 'Foto no encontrada');
      const { contenido } = await leerArchivo('regalos/fotos/' + r.foto + '.json');
      if (!contenido) throw error(404, 'Foto no encontrada');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      return res.status(200).json({ tipo: contenido.tipo, datos: contenido.datos });
    }
    responder(res, 200, { nombre: String(d.compartir.nombre || 'Pablo').slice(0, 40), ideas });
  });
}
