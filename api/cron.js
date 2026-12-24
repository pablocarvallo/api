// /api/cron · Lo llama Vercel Cron (vercel.json). A las 9 y a las 12 de Chile pide a datos, con repository_dispatch,
// que envíe el aviso que corresponda. Los horarios programados de GitHub llegan con horas de atraso; este pedido
// parte de inmediato. No pide llave: solo actúa en esas dos horas y una vez por día y aviso (marca en envios/).
import { preparar, responder, manejar } from '../lib/http.js';
import { crearArchivo, borrarArchivo, despachar } from '../lib/github.js';

const AVISOS = { 9: 'aviso-ciclos', 12: 'aviso-capsula' };

// El aviso que toca en ese momento, según la hora de Chile: { fecha, tipo } o null
export function avisoDe(ms) {
  const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false })
    .format(new Date(ms));
  const tipo = AVISOS[+f.slice(11, 13)];
  return tipo ? { fecha: f.slice(0, 10), tipo } : null;
}

export default async function handler(req, res) {
  if (!preparar(req, res, ['GET'])) return;
  await manejar(res, async () => {
    const a = avisoDe(Date.now());
    if (!a) return responder(res, 200, { ok: true, pedido: null });
    const marca = `envios/${a.fecha}-${a.tipo}.json`;
    const { existia } = await crearArchivo(marca, { pedido: new Date().toISOString() }, 'Notificaciones: ' + a.tipo + ' del ' + a.fecha);
    if (existia) return responder(res, 200, { ok: true, pedido: null });
    try { await despachar(a.tipo); }
    catch (e) { await borrarArchivo(marca, 'Notificaciones: no se pudo pedir ' + a.tipo); throw e; }
    responder(res, 200, { ok: true, pedido: a.tipo });
  });
}
