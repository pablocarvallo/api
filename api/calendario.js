// Calendario Casa para la app Calendario. El calendario se publica en el iPhone (Calendario → Calendarios → ⓘ junto a
// «Casa» → Calendario público) y su link queda solo en el repositorio privado de datos (calendario.json), nunca en la
// app ni en el código.
//   GET    /api/calendario?desde=AAAA-MM-DD&hasta=AAAA-MM-DD[&nuevo=1]
//          → { conectado, nombre, leido, eventos: [{ fecha, hora, fin, todoElDia, titulo, lugar }] }
//   PUT    /api/calendario con { url } → revisa que el link sea un calendario y lo guarda → { conectado, nombre, eventos }
//   DELETE /api/calendario → olvida el link → { conectado: false }
// El calendario leído se guarda 5 minutos en la memoria de la función; con nuevo=1 se lee de nuevo.
import { preparar, responder, cuerpo, manejar, error } from '../lib/http.js';
import { autorizar } from '../lib/llaves.js';
import { leerArchivo, escribirArchivo, borrarArchivo } from '../lib/github.js';
import { leerCalendario, eventosEntre, leerFecha, enZona, ZONA } from '../lib/ics.js';

const ARCHIVO = 'calendario.json';
const COPIA_MS = 5 * 60000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DIAS = 1200;
// Solo calendarios publicados de iCloud, Google u Outlook: la función no lee cualquier dirección
const SERVIDORES = [/(^|\.)icloud\.com$/, /^calendar\.google\.com$/, /^outlook\.(office365|live)\.com$/, /^outlook\.office\.com$/];

export function normalizarLink(texto) {
  let t = String(texto || '').trim();
  if (/^webcals?:\/\//i.test(t)) t = t.replace(/^webcals?:\/\//i, 'https://');
  let u;
  try { u = new URL(t); } catch { throw error(400, 'El link del calendario no es válido'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw error(400, 'El link del calendario no es válido');
  u.protocol = 'https:';
  if (!SERVIDORES.some((r) => r.test(u.hostname))) throw error(400, 'El link debe ser de un calendario público de iCloud (webcal://…icloud.com/…), Google u Outlook');
  return u.toString();
}

const copias = new Map();
export function olvidar() { copias.clear(); }

async function descargar(url, nuevo) {
  const c = copias.get(url);
  if (!nuevo && c && Date.now() - c.t < COPIA_MS) return c.v;
  let actual = url, r;
  for (let saltos = 0; ; saltos++) {
    try {
      r = await fetch(actual, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { Accept: 'text/calendar, */*', 'User-Agent': 'domesticas-api (calendario)' } });
    } catch {
      throw error(502, 'No fue posible leer el calendario');
    }
    if (r.status < 300 || r.status >= 400) break;
    const destino = r.headers && r.headers.get && r.headers.get('location');
    if (!destino || saltos >= 3) throw error(502, 'El calendario redirige demasiadas veces');
    actual = normalizarLink(new URL(destino, actual).toString());   // cada salto sigue dentro de los mismos servidores
  }
  if (r.status === 404 || r.status === 403 || r.status === 401) throw error(502, 'El link ya no muestra el calendario: revisa que siga público en el iPhone');
  if (!r.ok) throw error(502, 'El servidor del calendario respondió ' + r.status);
  const ics = await r.text();
  if (Buffer.byteLength(ics) > MAX_BYTES) throw error(502, 'El calendario es demasiado grande');
  if (!/BEGIN:VCALENDAR/i.test(ics)) throw error(502, 'El link no entrega un calendario');
  const v = leerCalendario(ics);
  v.leido = new Date().toISOString();
  copias.set(url, { t: Date.now(), v });
  if (copias.size > 20) copias.delete(copias.keys().next().value);
  return v;
}

function rango(q) {
  const hoy = enZona(Date.now(), ZONA);
  const base = Date.UTC(hoy.y, hoy.m - 1, hoy.d);
  const txt = (ms) => new Date(ms).toISOString().slice(0, 10);
  const desde = q.desde || txt(base - 31 * 864e5), hasta = q.hasta || txt(base + 400 * 864e5);
  const a = leerFecha(desde), b = leerFecha(hasta);
  if (!a || !b) throw error(400, 'Las fechas van como AAAA-MM-DD');
  const dias = (Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 864e5;
  if (dias < 0) throw error(400, 'La fecha final es anterior a la inicial');
  if (dias > MAX_DIAS) throw error(400, 'El rango puede tener hasta ' + MAX_DIAS + ' días');
  return { desde, hasta };
}

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET', 'PUT', 'DELETE'])) return;
  await manejar(res, async () => {
    const llave = await autorizar(req, 'calendario');
    const q = req.query || {};

    if (req.method === 'DELETE') {
      await borrarArchivo(ARCHIVO, `${llave.nombre}: desconecta el calendario Casa`);
      olvidar();
      return responder(res, 200, { conectado: false });
    }

    if (req.method === 'PUT') {
      const url = normalizarLink(cuerpo(req).url);
      const cal = await descargar(url, true);
      const { sha } = await leerArchivo(ARCHIVO);
      const contenido = { casa: { url, nombre: cal.nombre || 'Casa', guardado: new Date().toISOString() } };
      await escribirArchivo(ARCHIVO, contenido, sha, `${llave.nombre}: conecta el calendario Casa`);
      return responder(res, 200, { conectado: true, nombre: contenido.casa.nombre, eventos: cal.eventos.length });
    }

    const { desde, hasta } = rango(q);
    const { contenido } = await leerArchivo(ARCHIVO);
    const casa = contenido && contenido.casa;
    if (!casa || !casa.url) return responder(res, 200, { conectado: false, eventos: [] });
    const cal = await descargar(casa.url, q.nuevo === '1');
    responder(res, 200, { conectado: true, nombre: casa.nombre || cal.nombre || 'Casa', leido: cal.leido, desde, hasta, eventos: eventosEntre(cal, desde, hasta) });
  });
}
