// Pruebas del lector de calendarios (lib/ics.js) y de /api/calendario con GitHub e iCloud falsos.
// Correr con: node --test pruebas/*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { eventosEntre, leerCalendario } from '../lib/ics.js';

process.env.GITHUB_TOKEN = 'token-de-prueba';
const h = (t) => createHash('sha256').update(t).digest('hex');

const cal = (...eventos) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Casa', 'BEGIN:VTIMEZONE', 'TZID:America/Santiago', 'END:VTIMEZONE', ...eventos.flat(), 'END:VCALENDAR'].join('\r\n');
const ev = (...props) => ['BEGIN:VEVENT', ...props, 'END:VEVENT'];
const resumen = (lista) => lista.map((e) => `${e.fecha} ${e.todoElDia ? 'todo' : (e.hora || '…') + '-' + (e.fin || '…')} ${e.titulo}`);

// ---------- Lector ----------
test('Hora de Chile con TZID, en UTC y con líneas plegadas y texto escapado', () => {
  const ics = cal(
    ev('UID:a', 'DTSTART;TZID=America/Santiago:20261201T153000', 'DTEND;TZID=America/Santiago:20261201T193000', 'SUMMARY:Cumpleaños Mila', 'LOCATION:Estadio Croata\\nAvenida Vitacura 8049\\, Vitacura'),
    ev('UID:b', 'DTSTART:20261201T213000Z', 'DTEND:20261201T213000Z', 'SUMMARY:Clase de', '  bajo'),
    ev('UID:c', 'DTSTART;TZID=America/Santiago:20260714T090000', 'DTEND;TZID=America/Santiago:20260714T100000', 'SUMMARY:Invierno'),
  );
  const e = eventosEntre(ics, '2026-07-01', '2026-12-31');
  assert.deepEqual(resumen(e), ['2026-07-14 09:00-10:00 Invierno', '2026-12-01 15:30-19:30 Cumpleaños Mila', '2026-12-01 18:30-… Clase de bajo']);
  assert.equal(e[1].lugar, 'Estadio Croata\nAvenida Vitacura 8049, Vitacura');
  assert.equal(leerCalendario(ics).nombre, 'Casa');
});

test('Días completos: uno y varios, y los de día completo van primero', () => {
  const ics = cal(
    ev('UID:a', 'DTSTART;VALUE=DATE:20261214', 'DTEND;VALUE=DATE:20261215', 'SUMMARY:Último día de clases'),
    ev('UID:b', 'DTSTART;TZID=America/Santiago:20261214T080000', 'DTEND;TZID=America/Santiago:20261214T083000', 'SUMMARY:Temprano'),
    ev('UID:c', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270102', 'SUMMARY:Vacaciones'),
  );
  assert.deepEqual(resumen(eventosEntre(ics, '2026-12-14', '2027-01-05')), [
    '2026-12-14 todo Último día de clases', '2026-12-14 08:00-08:30 Temprano',
    '2026-12-30 todo Vacaciones', '2026-12-31 todo Vacaciones', '2027-01-01 todo Vacaciones',
  ]);
});

test('Un evento con hora que dura varios días aparece en cada uno', () => {
  const ics = cal(ev('UID:a', 'DTSTART;TZID=America/Santiago:20261218T180000', 'DTEND;TZID=America/Santiago:20261220T120000', 'SUMMARY:Paseo'));
  assert.deepEqual(resumen(eventosEntre(ics, '2026-12-01', '2026-12-31')), ['2026-12-18 18:00-… Paseo', '2026-12-19 todo Paseo', '2026-12-20 …-12:00 Paseo']);
  // Desde la mitad: solo los días del rango
  assert.deepEqual(resumen(eventosEntre(ics, '2026-12-19', '2026-12-19')), ['2026-12-19 todo Paseo']);
});

test('Repetición mensual de día completo, con una fecha quitada (EXDATE)', () => {
  const ics = cal(ev('UID:m', 'DTSTART;VALUE=DATE:20261128', 'DTEND;VALUE=DATE:20261129', 'RRULE:FREQ=MONTHLY', 'EXDATE;VALUE=DATE:20270128', 'SUMMARY:Minoxidil'));
  assert.deepEqual(resumen(eventosEntre(ics, '2026-11-01', '2027-03-31')), ['2026-11-28 todo Minoxidil', '2026-12-28 todo Minoxidil', '2027-02-28 todo Minoxidil', '2027-03-28 todo Minoxidil']);
});

test('Semanal en varios días con COUNT, y el cambio de horario no mueve la hora', () => {
  const ics = cal(ev('UID:s', 'DTSTART;TZID=America/Santiago:20260831T100000', 'DTEND;TZID=America/Santiago:20260831T110000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5', 'SUMMARY:Bajo'));
  assert.deepEqual(resumen(eventosEntre(ics, '2026-08-01', '2026-10-31')), [
    '2026-08-31 10:00-11:00 Bajo', '2026-09-02 10:00-11:00 Bajo', '2026-09-07 10:00-11:00 Bajo', '2026-09-09 10:00-11:00 Bajo', '2026-09-14 10:00-11:00 Bajo',
  ]);
});

test('Cambio de horario: una hora que no existe avanza como el reloj y la siguiente queda igual', () => {
  const ics = cal(
    ev('UID:d', 'DTSTART;TZID=America/Santiago:20260906T003000', 'DTEND;TZID=America/Santiago:20260906T020000', 'SUMMARY:Madrugada'),
    ev('UID:w', 'DTSTART:20260715T130000Z', 'SUMMARY:Invierno en UTC'),
  );
  assert.deepEqual(resumen(eventosEntre(ics, '2026-07-01', '2026-09-30')), ['2026-07-15 09:00-… Invierno en UTC', '2026-09-06 01:30-02:00 Madrugada']);
});

test('UNTIL, cada dos semanas, n-ésimo día del mes y anual', () => {
  const ics = cal(
    ev('UID:q', 'DTSTART;TZID=America/Santiago:20261202T190000', 'DTEND;TZID=America/Santiago:20261202T200000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20261231T035959Z', 'SUMMARY:Quincenal'),
    ev('UID:n', 'DTSTART;VALUE=DATE:20270509', 'RRULE:FREQ=YEARLY;BYMONTH=5;BYDAY=2SU', 'SUMMARY:Día de la Madre'),
    ev('UID:u', 'DTSTART;TZID=America/Santiago:20261231T200000', 'DTEND;TZID=America/Santiago:20261231T210000', 'RRULE:FREQ=MONTHLY;BYDAY=-1TH', 'SUMMARY:Último jueves'),
    ev('UID:y', 'DTSTART;VALUE=DATE:20250303', 'DTEND;VALUE=DATE:20250304', 'RRULE:FREQ=YEARLY', 'SUMMARY:Cumpleaños Piti'),
  );
  assert.deepEqual(resumen(eventosEntre(ics, '2026-12-01', '2027-05-31')), [
    '2026-12-02 19:00-20:00 Quincenal', '2026-12-16 19:00-20:00 Quincenal', '2026-12-30 19:00-20:00 Quincenal',
    '2026-12-31 20:00-21:00 Último jueves', '2027-01-28 20:00-21:00 Último jueves', '2027-02-25 20:00-21:00 Último jueves',
    '2027-03-03 todo Cumpleaños Piti', '2027-03-25 20:00-21:00 Último jueves', '2027-04-29 20:00-21:00 Último jueves',
    '2027-05-09 todo Día de la Madre', '2027-05-27 20:00-21:00 Último jueves',
  ]);
});

test('Una repetición cambiada (RECURRENCE-ID) reemplaza a la original y los eventos cancelados no se muestran', () => {
  const ics = cal(
    ev('UID:r', 'DTSTART;TZID=America/Santiago:20261207T190000', 'DTEND;TZID=America/Santiago:20261207T200000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Reunión'),
    ev('UID:r', 'RECURRENCE-ID;TZID=America/Santiago:20261214T190000', 'DTSTART;TZID=America/Santiago:20261215T183000', 'DTEND;TZID=America/Santiago:20261215T193000', 'SUMMARY:Reunión (cambiada)'),
    ev('UID:r', 'RECURRENCE-ID;TZID=America/Santiago:20261221T190000', 'DTSTART;TZID=America/Santiago:20261221T190000', 'STATUS:CANCELLED', 'SUMMARY:Reunión'),
    ev('UID:x', 'DTSTART;TZID=America/Santiago:20261210T100000', 'STATUS:CANCELLED', 'SUMMARY:Cancelado'),
    ev('UID:z', 'DTSTART;TZID=America/Santiago:20261210T110000', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'DESCRIPTION:Aviso', 'END:VALARM', 'SUMMARY:Con alarma'),
  );
  assert.deepEqual(resumen(eventosEntre(ics, '2026-12-01', '2026-12-31')), [
    '2026-12-07 19:00-20:00 Reunión', '2026-12-10 11:00-… Con alarma', '2026-12-15 18:30-19:30 Reunión (cambiada)', '2026-12-28 19:00-20:00 Reunión',
  ]);
});

// ---------- Ruta /api/calendario ----------
let archivos, ics, pedidosIcloud;
const ICLOUD = 'https://p118-caldav.icloud.com/published/2/MTIzNDU2';
function reiniciar() {
  archivos = {
    'dispositivos.json': { llaves: [
      { id: 'a1', nombre: 'iPhone', tipo: 'dispositivo', hash: h('llave-iphone') },
      { id: 'c3', nombre: 'Widget', tipo: 'widget', hash: h('llave-widget') },
    ], pendientes: [] },
  };
  ics = cal(ev('UID:a', 'DTSTART;TZID=America/Santiago:20261211T190000', 'DTEND;TZID=America/Santiago:20261211T193000', 'SUMMARY:Dentista Emi'));
  pedidosIcloud = [];
}
const json = (status, c) => ({ ok: status < 400, status, json: async () => c, headers: { get: () => null } });
globalThis.fetch = async (url, op = {}) => {
  url = String(url);
  if (url.startsWith('https://api.github.com/repos/pablocarvallo/datos/contents/')) {
    const ruta = decodeURI(url.replace('https://api.github.com/repos/pablocarvallo/datos/contents/', ''));
    const metodo = op.method || 'GET';
    if (metodo === 'GET') return ruta in archivos ? json(200, { sha: 's-' + ruta, content: Buffer.from(JSON.stringify(archivos[ruta])).toString('base64') }) : json(404, { message: 'Not Found' });
    if (metodo === 'PUT') { archivos[ruta] = JSON.parse(Buffer.from(JSON.parse(op.body).content, 'base64').toString('utf8')); return json(200, { content: { sha: 's2' } }); }
    if (metodo === 'DELETE') { delete archivos[ruta]; return json(200, {}); }
  }
  pedidosIcloud.push(url);
  if (url === 'https://p01-caldav.icloud.com/published/2/MTIzNDU2') return { ok: false, status: 301, headers: { get: (k) => (k.toLowerCase() === 'location' ? ICLOUD : null) }, text: async () => '' };
  if (url === 'https://p02-caldav.icloud.com/published/2/afuera') return { ok: false, status: 302, headers: { get: (k) => (k.toLowerCase() === 'location' ? 'https://ejemplo.com/x.ics' : null) }, text: async () => '' };
  if (url === ICLOUD) return { ok: true, status: 200, headers: { get: () => null }, text: async () => ics };
  if (url.includes('icloud.com')) return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' };
  throw new Error('No debería pedir ' + url);
};

function llamar(handler, { method = 'GET', llave, query = {}, body } = {}) {
  return new Promise((resolve) => {
    const req = { method, query, body, headers: llave ? { authorization: 'Bearer ' + llave } : {} };
    const res = { _h: {}, statusCode: 200,
      setHeader(k, v) { this._h[k] = v; }, status(c) { this.statusCode = c; return this; },
      json(c) { resolve({ status: this.statusCode, cuerpo: c }); }, end() { resolve({ status: this.statusCode }); } };
    handler(req, res);
  });
}

const { default: calendario, olvidar } = await import('../api/calendario.js');
const { olvidarCache } = await import('../lib/llaves.js');
beforeEach(() => { reiniciar(); olvidarCache(); olvidar(); });

test('Calendario pide la llave de un dispositivo', async () => {
  assert.equal((await llamar(calendario)).status, 401);
  assert.equal((await llamar(calendario, { llave: 'llave-widget' })).status, 403);
});

test('Sin link guardado responde que no está conectado', async () => {
  const r = await llamar(calendario, { llave: 'llave-iphone', query: { desde: '2026-12-01', hasta: '2026-12-31' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.cuerpo, { conectado: false, eventos: [] });
});

test('Conectar: acepta webcal de iCloud, sigue la redirección y guarda el link solo en datos', async () => {
  const r = await llamar(calendario, { method: 'PUT', llave: 'llave-iphone', body: { url: 'webcal://p01-caldav.icloud.com/published/2/MTIzNDU2' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.cuerpo, { conectado: true, nombre: 'Casa', eventos: 1 });
  assert.equal(archivos['calendario.json'].casa.url, 'https://p01-caldav.icloud.com/published/2/MTIzNDU2');

  const g = await llamar(calendario, { llave: 'llave-iphone', query: { desde: '2026-12-01', hasta: '2026-12-31' } });
  assert.equal(g.status, 200);
  assert.equal(g.cuerpo.conectado, true);
  assert.deepEqual(g.cuerpo.eventos, [{ titulo: 'Dentista Emi', lugar: '', fecha: '2026-12-11', todoElDia: false, hora: '19:00', fin: '19:30' }]);
  assert.equal(JSON.stringify(g.cuerpo).includes('icloud'), false);   // el link no sale de la función
});

test('Conectar rechaza links que no son de iCloud, Google u Outlook y redirecciones hacia afuera', async () => {
  let r = await llamar(calendario, { method: 'PUT', llave: 'llave-iphone', body: { url: 'https://ejemplo.com/casa.ics' } });
  assert.equal(r.status, 400);
  r = await llamar(calendario, { method: 'PUT', llave: 'llave-iphone', body: { url: 'https://p02-caldav.icloud.com/published/2/afuera' } });
  assert.equal(r.status, 400);
  r = await llamar(calendario, { method: 'PUT', llave: 'llave-iphone', body: { url: 'https://p03-caldav.icloud.com/published/2/borrado' } });
  assert.equal(r.status, 502);
  assert.equal('calendario.json' in archivos, false);
});

test('Copia de 5 minutos, lectura nueva a pedido, rango revisado y desconectar', async () => {
  archivos['calendario.json'] = { casa: { url: ICLOUD, nombre: 'Casa' } };
  const q = { desde: '2026-12-01', hasta: '2026-12-31' };
  await llamar(calendario, { llave: 'llave-iphone', query: q });
  ics = cal(ev('UID:b', 'DTSTART;VALUE=DATE:20261214', 'SUMMARY:Último día de clases'));
  let g = await llamar(calendario, { llave: 'llave-iphone', query: q });
  assert.equal(g.cuerpo.eventos[0].titulo, 'Dentista Emi');
  g = await llamar(calendario, { llave: 'llave-iphone', query: { ...q, nuevo: '1' } });
  assert.equal(g.cuerpo.eventos[0].titulo, 'Último día de clases');
  assert.equal(pedidosIcloud.length, 2);

  assert.equal((await llamar(calendario, { llave: 'llave-iphone', query: { desde: '2026-12-31', hasta: '2026-12-01' } })).status, 400);
  assert.equal((await llamar(calendario, { llave: 'llave-iphone', query: { desde: '2020-01-01', hasta: '2026-12-01' } })).status, 400);

  const d = await llamar(calendario, { method: 'DELETE', llave: 'llave-iphone' });
  assert.deepEqual(d.cuerpo, { conectado: false });
  assert.equal('calendario.json' in archivos, false);
});
