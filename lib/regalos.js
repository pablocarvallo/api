// Regalos compartido entre Pablo, Flor, Piti y Emi. Cada persona tiene su archivo con sus ideas y compras
// (regalos/<persona>.json) y todos comparten los cumpleaños y las ocasiones (regalos/comun.json). Cada una ve:
// todo lo suyo, y de las demás solo sus listas de deseos (las ideas que cada una anota para sí misma), marcadas como
// «tomada» cuando otra persona ya decidió regalarla. Lo que alguien anota para otra persona solo lo ve quien lo anotó.
import { leerArchivo, crearArchivo } from './github.js';
import { error } from './http.js';

export const PERSONAS = ['pablo', 'flor', 'piti', 'emi'];
export const NOMBRES = { pablo: 'Pablo', flor: 'Flor', piti: 'Piti', emi: 'Emi' };
export const RUTA_COMUN = 'regalos/comun.json';
export const RUTA_ENLACES = 'regalos/enlaces.json';
export const rutaDe = (p) => 'regalos/' + p + '.json';
export const rutaFoto = (autor, id) => 'regalos/fotos/' + autor + '/' + id + '.json';
export const rutaFotoAntigua = (id) => 'regalos/fotos/' + id + '.json';   // versión 1.0, solo de Pablo
export const ID = /^[a-z0-9-]{4,40}$/;                 // fotos y ocasiones (las fotos son nombres de archivo)
const ID_REGALO = /^[A-Za-z0-9_-]{1,60}$/;
const ESTADOS = ['idea', 'comprado', 'entregado', 'recibido'];
const MAX_BYTES = 900000;

export const OCASIONES = [
  { id: 'cumple', nombre: 'Cumpleaños', fecha: { tipo: 'cumple' }, para: null },
  { id: 'navidad', nombre: 'Navidad', fecha: { tipo: 'fija', dia: 25, mes: 12 }, para: null },
  { id: 'aniversario', nombre: 'Aniversario', fecha: { tipo: 'ninguna' }, para: ['flor', 'pablo'] },
  { id: 'madre', nombre: 'Día de la Madre', fecha: { tipo: 'semana', n: 2, dia: 0, mes: 5 }, para: ['flor'] },
  { id: 'ninguna', nombre: 'Sin ocasión', fecha: { tipo: 'ninguna' }, para: null },
];
export const comunVacio = () => ({ version: 2, personas: PERSONAS.map((id) => ({ id, cumple: null })), ocasiones: JSON.parse(JSON.stringify(OCASIONES)) });
export const archivoVacio = () => ({ version: 2, regalos: [], presupuestos: {} });

/* ---------- De la versión 1.0 (regalos.json, solo de Pablo) a la compartida ---------- */
const yoAPablo = (id) => (id === 'yo' ? 'pablo' : id);
export function desdeVersion1(viejo) {
  const comun = comunVacio(), pablo = archivoVacio();
  if (!viejo || typeof viejo !== 'object') return { comun, pablo };
  for (const p of viejo.personas || []) {
    const id = yoAPablo(p.id), destino = comun.personas.find((x) => x.id === id);
    if (destino && p.cumple) destino.cumple = p.cumple;
    if (id !== 'pablo' && PERSONAS.includes(id) && p.presupuesto) pablo.presupuestos[id] = p.presupuesto;
  }
  if (Array.isArray(viejo.ocasiones) && viejo.ocasiones.length) {
    comun.ocasiones = viejo.ocasiones.map((o) => {
      const base = OCASIONES.find((x) => x.id === o.id);
      const para = o.para && o.para.length ? o.para.map(yoAPablo).filter((x) => PERSONAS.includes(x)) : base ? base.para : null;
      return { id: o.id, nombre: o.nombre, fecha: o.fecha || { tipo: 'ninguna' }, para: para && para.length ? para : null };
    });
  }
  pablo.regalos = (viejo.regalos || []).map((r) => Object.assign({}, r, { persona: yoAPablo(r.persona), origen: null }))
    .filter((r) => PERSONAS.includes(r.persona));
  return { comun, pablo };
}

/* ---------- Lectura ---------- */
// Lee el archivo común y los de las cuatro personas. La primera vez arma el común (y el de Pablo) desde regalos.json.
export async function leerTodo() {
  let comun = await leerArchivo(RUTA_COMUN);
  if (!comun.contenido) {
    const { contenido: viejo } = await leerArchivo('regalos.json');
    const m = desdeVersion1(viejo);
    if (!(await leerArchivo(rutaDe('pablo'))).contenido) await crearArchivo(rutaDe('pablo'), m.pablo, 'Regalos: pasa a la versión compartida (archivo de Pablo)');
    await crearArchivo(RUTA_COMUN, m.comun, 'Regalos: pasa a la versión compartida (cumpleaños y ocasiones)');
    comun = await leerArchivo(RUTA_COMUN);
  }
  const lecturas = await Promise.all(PERSONAS.map((p) => leerArchivo(rutaDe(p))));
  const archivos = {}, shas = {};
  PERSONAS.forEach((p, i) => { archivos[p] = lecturas[i].contenido || archivoVacio(); shas[p] = lecturas[i].sha; });
  return { comun: comun.contenido, shaComun: comun.sha, archivos, shas };
}

// Lo que ve una persona. «tomada»: otra persona (que no es el dueño ni quien mira) ya decidió regalar esa idea.
export function vista(yo, todo) {
  const deseos = [];
  const tomaron = (autor, id) => PERSONAS.filter((q) => q !== autor && (todo.archivos[q].regalos || []).some((x) => x.origen && x.origen.autor === autor && x.origen.id === id));
  for (const p of PERSONAS) {
    if (p === yo) continue;
    for (const r of todo.archivos[p].regalos || []) {
      if (r.persona !== p || r.estado !== 'idea') continue;
      deseos.push({
        id: r.id, autor: p, persona: p, titulo: r.titulo || '', tienda: r.tienda || '', url: r.url || '', precio: Number.isFinite(r.precio) ? r.precio : null,
        foto: r.foto || null, ocasion: r.ocasion || 'ninguna', anio: r.anio || null, nota: r.nota || '', creado: r.creado || null,
        tomada: tomaron(p, r.id).some((q) => q !== yo),
      });
    }
  }
  return {
    yo,
    comun: { contenido: todo.comun, sha: todo.shaComun },
    mios: { contenido: todo.archivos[yo], sha: todo.shas[yo] },
    deseos,
  };
}

// Una foto se puede ver si es propia o si es de una idea de la lista de deseos de otra persona
export function fotoVisible(yo, autor, id, archivoAutor) {
  if (autor === yo) return true;
  return (archivoAutor.regalos || []).some((r) => r.persona === autor && r.estado === 'idea' && r.foto === id);
}

/* ---------- Revisión de lo que se guarda ---------- */
const esDiaMes = (dm) => /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(dm));
export function revisarComun(c) {
  if (!c || typeof c !== 'object' || !Array.isArray(c.personas) || !Array.isArray(c.ocasiones)) throw error(400, 'Faltan las personas o las ocasiones');
  const ids = c.personas.map((p) => p && p.id).sort().join();
  if (ids !== PERSONAS.slice().sort().join()) throw error(400, 'Las personas son siempre Pablo, Flor, Piti y Emi');
  if (c.personas.some((p) => p.cumple != null && !esDiaMes(p.cumple))) throw error(400, 'Revisa las fechas de cumpleaños');
  if (c.ocasiones.length > 40) throw error(400, 'Demasiadas ocasiones');
  for (const o of c.ocasiones) {
    if (!o || !ID_REGALO.test(String(o.id)) || !String(o.nombre || '').trim() || !o.fecha || !['cumple', 'fija', 'semana', 'ninguna'].includes(o.fecha.tipo)) throw error(400, 'Revisa las ocasiones');
    if (o.para != null && (!Array.isArray(o.para) || o.para.some((x) => !PERSONAS.includes(x)))) throw error(400, 'Revisa para quién es cada ocasión');
  }
  if (!c.ocasiones.some((o) => o.id === 'cumple') || !c.ocasiones.some((o) => o.id === 'ninguna')) throw error(400, 'Faltan Cumpleaños o Sin ocasión');
}
export function revisarArchivo(yo, a) {
  if (!a || typeof a !== 'object' || !Array.isArray(a.regalos)) throw error(400, 'Faltan los regalos');
  if (a.regalos.length > 3000) throw error(413, 'Demasiados regalos');
  for (const r of a.regalos) {
    if (!r || !ID_REGALO.test(String(r.id)) || !PERSONAS.includes(r.persona) || !ESTADOS.includes(r.estado)) throw error(400, 'Revisa los regalos: cada uno con id, persona y estado');
    if (r.foto != null && !ID.test(String(r.foto))) throw error(400, 'Revisa las fotos de los regalos');
    if (r.persona === yo ? !['idea', 'recibido'].includes(r.estado) : r.estado === 'recibido') throw error(400, 'Estado no válido para ' + r.persona);
    if (r.origen != null && (r.persona === yo || !r.origen || r.origen.autor !== r.persona || !ID_REGALO.test(String(r.origen.id)))) throw error(400, 'Revisa el origen de los regalos');
  }
  if (a.presupuestos != null && typeof a.presupuestos !== 'object') throw error(400, 'Revisa los presupuestos');
  if (Buffer.byteLength(JSON.stringify(a)) > MAX_BYTES) throw error(413, 'El archivo es demasiado grande');
}
