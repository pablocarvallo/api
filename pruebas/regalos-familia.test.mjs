// Pruebas de /api/regalos: Regalos compartido entre Pablo, Flor, Piti y Emi, con un GitHub falso en memoria.
// Correr con: node --test pruebas/*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

process.env.GITHUB_TOKEN = 'token-de-prueba';
const h = (t) => createHash('sha256').update(t).digest('hex');

let archivos, shas, version;
const R = (x) => Object.assign({ titulo: 'Regalo', estado: 'idea', ocasion: 'ninguna', foto: null, origen: null }, x);
function reiniciar() {
  version = 1; shas = {};
  archivos = {
    'dispositivos.json': { llaves: [
      { id: 'a1', nombre: 'iPhone Pablo', tipo: 'dispositivo', hash: h('llave-pablo') },
      { id: 'b2', nombre: 'Regalos · Flor', tipo: 'regalos', persona: 'flor', hash: h('llave-flor') },
      { id: 'c3', nombre: 'Regalos · Emi', tipo: 'regalos', persona: 'emi', hash: h('llave-emi') },
      { id: 'd4', nombre: 'Widget', tipo: 'widget', hash: h('llave-widget') },
    ], pendientes: [] },
    'regalos/comun.json': { version: 2, personas: [{ id: 'pablo', cumple: '01-30' }, { id: 'flor', cumple: '03-14' }, { id: 'piti', cumple: null }, { id: 'emi', cumple: '07-22' }],
      ocasiones: [{ id: 'cumple', nombre: 'Cumpleaños', fecha: { tipo: 'cumple' }, para: null }, { id: 'ninguna', nombre: 'Sin ocasión', fecha: { tipo: 'ninguna' }, para: null }] },
    'regalos/pablo.json': { version: 2, presupuestos: { emi: { anual: 100000 } }, regalos: [
      R({ id: 'p-para-emi', persona: 'emi', titulo: 'Sorpresa de Pablo para Emi', estado: 'comprado', precio: 30000 }),
      R({ id: 'p-deseo', persona: 'pablo', titulo: 'Kindle', foto: 'foto-kindle' }),
      R({ id: 'p-recibido', persona: 'pablo', titulo: 'Libro', estado: 'recibido' }),
      R({ id: 'p-toma-emi', persona: 'emi', titulo: 'Acuarelas', origen: { autor: 'emi', id: 'e-deseo-1' } }),
    ] },
    'regalos/emi.json': { version: 2, presupuestos: {}, regalos: [
      R({ id: 'e-deseo-1', persona: 'emi', titulo: 'Acuarelas', foto: 'foto-acuarelas', nota: 'Las de 24 colores' }),
      R({ id: 'e-deseo-2', persona: 'emi', titulo: 'Patines' }),
      R({ id: 'e-para-flor', persona: 'flor', titulo: 'Dibujo para mamá', foto: 'foto-dibujo' }),
    ] },
    'regalos/flor.json': { version: 2, presupuestos: {}, regalos: [
      R({ id: 'f-toma-emi', persona: 'emi', titulo: 'Patines', origen: { autor: 'emi', id: 'e-deseo-2' } }),
    ] },
    'regalos/fotos/pablo/foto-kindle.json': { tipo: 'image/jpeg', datos: 'S0lOREw=' },
    'regalos/fotos/emi/foto-acuarelas.json': { tipo: 'image/jpeg', datos: 'QUNVQQ==' },
    'regalos/fotos/emi/foto-dibujo.json': { tipo: 'image/jpeg', datos: 'RElCVQ==' },
  };
  for (const k of Object.keys(archivos)) shas[k] = 'sha' + version;
}
const resp = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => cuerpo });
globalThis.fetch = async (url, op = {}) => {
  const ruta = decodeURI(url.replace('https://api.github.com/repos/pablocarvallo/datos/contents/', ''));
  const metodo = op.method || 'GET';
  if (metodo === 'GET') {
    if (ruta in archivos) return resp(200, { sha: shas[ruta], content: Buffer.from(JSON.stringify(archivos[ruta])).toString('base64') });
    const hijos = Object.keys(archivos).filter((k) => k.startsWith(ruta + '/'));
    return hijos.length ? resp(200, hijos.map((k) => ({ name: k.slice(ruta.length + 1) }))) : resp(404, { message: 'Not Found' });
  }
  const b = JSON.parse(op.body);
  if (metodo === 'PUT') {
    if ((ruta in archivos) && !b.sha) return resp(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
    if ((ruta in archivos) && b.sha !== shas[ruta]) return resp(409, { message: 'sha does not match' });
    archivos[ruta] = JSON.parse(Buffer.from(b.content, 'base64').toString('utf8'));
    shas[ruta] = 'sha' + (++version);
    return resp(200, { content: { sha: shas[ruta] } });
  }
  if (metodo === 'DELETE') {
    if (!(ruta in archivos)) return resp(404, { message: 'Not Found' });
    delete archivos[ruta]; delete shas[ruta];
    return resp(200, {});
  }
};
function llamar(handler, { method = 'GET', llave, query = {}, body } = {}) {
  return new Promise((resolve) => {
    const req = { method, query, body, headers: llave ? { authorization: 'Bearer ' + llave } : {} };
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
      json(c) { resolve({ status: this.statusCode, cuerpo: c }); }, end() { resolve({ status: this.statusCode }); } };
    handler(req, res);
  });
}
const { default: regalos } = await import('../api/regalos.js');
const { default: vistaPrevia } = await import('../api/vista-previa.js');
const { olvidarCache } = await import('../lib/llaves.js');
const L = await import('../lib/regalos.js');
beforeEach(() => { reiniciar(); olvidarCache(); });
const texto = (x) => JSON.stringify(x);

/* ---------- Lo que ve cada persona ---------- */
test('Emi ve lo suyo y las listas de deseos de los demás, nunca lo que le van a regalar', async () => {
  const r = await llamar(regalos, { llave: 'llave-emi' });
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.yo, 'emi');
  assert.equal(r.cuerpo.admin, false);
  assert.deepEqual(r.cuerpo.mios.contenido.regalos.map((x) => x.id), ['e-deseo-1', 'e-deseo-2', 'e-para-flor']);
  assert.deepEqual(r.cuerpo.deseos.map((x) => [x.autor, x.id]), [['pablo', 'p-deseo']]);   // lo recibido no aparece
  const t = texto(r.cuerpo);
  for (const oculto of ['Sorpresa de Pablo', 'p-toma-emi', 'f-toma-emi', 'presupuestos":{"emi']) assert.ok(!t.includes(oculto), oculto);
  assert.equal(r.cuerpo.comun.contenido.personas.length, 4);
});

test('Flor ve los deseos de Emi y cuál ya regala otra persona, sin saber quién', async () => {
  const r = await llamar(regalos, { llave: 'llave-flor' });
  const d = Object.fromEntries(r.cuerpo.deseos.map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(d).sort(), ['e-deseo-1', 'e-deseo-2', 'p-deseo']);
  assert.equal(d['e-deseo-1'].tomada, true);    // la tomó Pablo
  assert.equal(d['e-deseo-2'].tomada, false);   // la tomó ella misma: lo sabe por su propio archivo
  assert.equal(d['e-deseo-1'].nota, 'Las de 24 colores');
  assert.ok(!texto(r.cuerpo).includes('Dibujo para mamá'));
  assert.deepEqual(Object.keys(d['e-deseo-1']).sort(), ['anio', 'autor', 'creado', 'foto', 'id', 'nota', 'ocasion', 'persona', 'precio', 'tienda', 'titulo', 'tomada', 'url']);   // sin quién la tomó
});

test('La llave de dispositivo de Pablo entra como Pablo y administra', async () => {
  const r = await llamar(regalos, { llave: 'llave-pablo' });
  assert.equal(r.cuerpo.yo, 'pablo');
  assert.equal(r.cuerpo.admin, true);
  assert.deepEqual(r.cuerpo.deseos.find((x) => x.id === 'e-deseo-2').tomada, true);   // la tomó Flor
  assert.equal((await llamar(regalos, { llave: 'llave-widget' })).status, 403);
  assert.equal((await llamar(regalos, {})).status, 401);
});

/* ---------- Guardar ---------- */
test('Cada persona guarda solo su propio archivo, con control de versión', async () => {
  const l = await llamar(regalos, { llave: 'llave-emi' });
  const c = l.cuerpo.mios.contenido;
  c.regalos.push(R({ id: 'e-nuevo', persona: 'pablo', titulo: 'Taza' }));
  const g = await llamar(regalos, { method: 'PUT', llave: 'llave-emi', query: { archivo: 'mios' }, body: { contenido: c, sha: l.cuerpo.mios.sha, mensaje: 'idea para Pablo' } });
  assert.equal(g.status, 200);
  assert.equal(archivos['regalos/emi.json'].regalos.length, 4);
  assert.equal(archivos['regalos/pablo.json'].regalos.length, 4);
  const v = await llamar(regalos, { method: 'PUT', llave: 'llave-emi', query: { archivo: 'mios' }, body: { contenido: c, sha: l.cuerpo.mios.sha } });
  assert.equal(v.status, 409);
});

test('Piti, sin archivo todavía, crea el suyo', async () => {
  const l = await llamar(regalos, { llave: 'llave-pablo' });
  const k = await llamar(regalos, { method: 'POST', llave: 'llave-pablo', query: { enlace: 'piti' } });
  const p = await llamar(regalos, { llave: k.cuerpo.llave });
  assert.equal(p.cuerpo.yo, 'piti');
  assert.equal(p.cuerpo.mios.sha, null);
  const g = await llamar(regalos, { method: 'PUT', llave: k.cuerpo.llave, query: { archivo: 'mios' }, body: { contenido: { version: 2, regalos: [R({ id: 'pi-1', persona: 'piti', titulo: 'Polerón' })], presupuestos: {} }, sha: null } });
  assert.equal(g.status, 200);
  assert.equal(archivos['regalos/piti.json'].regalos[0].titulo, 'Polerón');
  assert.ok(l.cuerpo);
});

test('Se rechaza lo que no corresponde', async () => {
  const put = (contenido, llave = 'llave-emi', archivo = 'mios') => llamar(regalos, { method: 'PUT', llave, query: { archivo }, body: { contenido, sha: shas['regalos/emi.json'] } });
  assert.equal((await put({ regalos: [R({ id: 'x123', persona: 'abuela' })] })).status, 400);
  assert.equal((await put({ regalos: [R({ id: 'x123', persona: 'emi', estado: 'comprado' })] })).status, 400);     // no se compra a sí misma
  assert.equal((await put({ regalos: [R({ id: 'x123', persona: 'flor', estado: 'recibido' })] })).status, 400);
  assert.equal((await put({ regalos: [R({ id: 'x123', persona: 'flor', origen: { autor: 'pablo', id: 'p-deseo' } })] })).status, 400);
  assert.equal((await put({ regalos: [R({ id: '../x', persona: 'flor' })] })).status, 400);
  assert.equal((await put({ regalos: [R({ id: 'x123', persona: 'flor', foto: '../../dispositivos' })] })).status, 400);
  assert.equal((await llamar(regalos, { method: 'PUT', llave: 'llave-emi', query: { archivo: 'pablo' }, body: { contenido: { regalos: [] } } })).status, 400);
});

test('Cumpleaños y ocasiones son comunes y se revisan', async () => {
  const l = await llamar(regalos, { llave: 'llave-flor' });
  const c = l.cuerpo.comun.contenido;
  c.personas.find((p) => p.id === 'piti').cumple = '12-08';
  c.ocasiones.push({ id: 'padre', nombre: 'Día del Padre', fecha: { tipo: 'semana', n: 3, dia: 0, mes: 6 }, para: ['pablo'] });
  const g = await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { archivo: 'comun' }, body: { contenido: c, sha: l.cuerpo.comun.sha } });
  assert.equal(g.status, 200);
  assert.equal(archivos['regalos/comun.json'].personas.find((p) => p.id === 'piti').cumple, '12-08');
  const mal = JSON.parse(JSON.stringify(c)); mal.personas.push({ id: 'abuela', cumple: null });
  assert.equal((await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { archivo: 'comun' }, body: { contenido: mal, sha: g.cuerpo.sha } })).status, 400);
  const sinCumple = JSON.parse(JSON.stringify(c)); sinCumple.ocasiones = sinCumple.ocasiones.filter((o) => o.id !== 'cumple');
  assert.equal((await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { archivo: 'comun' }, body: { contenido: sinCumple, sha: g.cuerpo.sha } })).status, 400);
  const fecha = JSON.parse(JSON.stringify(c)); fecha.personas[0].cumple = '13-40';
  assert.equal((await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { archivo: 'comun' }, body: { contenido: fecha, sha: g.cuerpo.sha } })).status, 400);
});

/* ---------- Fotos ---------- */
test('Fotos: las propias y las de las listas de deseos; nunca las de regalos para otros', async () => {
  const f = (llave, foto, autor) => llamar(regalos, { llave, query: { foto, autor } });
  assert.equal((await f('llave-flor', 'foto-acuarelas', 'emi')).cuerpo.datos, 'QUNVQQ==');
  assert.equal((await f('llave-flor', 'foto-dibujo', 'emi')).status, 404);     // el dibujo es un regalo de Emi para Flor
  assert.equal((await f('llave-emi', 'foto-dibujo', 'emi')).status, 200);      // Emi ve sus fotos
  assert.equal((await f('llave-emi', 'foto-kindle', 'pablo')).status, 200);
  assert.equal((await f('llave-emi', 'foto-kindle', 'abuela')).status, 400);
});

test('Una foto nueva queda en la carpeta de quien la sube y solo esa persona la borra', async () => {
  const foto = { tipo: 'image/jpeg', datos: Buffer.from('jpeg').toString('base64') };
  const c = await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { foto: 'fnueva12' }, body: { contenido: foto } });
  assert.deepEqual([c.status, c.cuerpo.existia], [200, false]);
  assert.deepEqual(archivos['regalos/fotos/flor/fnueva12.json'], foto);
  const otra = await llamar(regalos, { method: 'DELETE', llave: 'llave-emi', query: { foto: 'fnueva12' } });
  assert.deepEqual([otra.status, otra.cuerpo.borrado], [200, false]);
  assert.ok('regalos/fotos/flor/fnueva12.json' in archivos);
  const b = await llamar(regalos, { method: 'DELETE', llave: 'llave-flor', query: { foto: 'fnueva12' } });
  assert.equal(b.cuerpo.borrado, true);
  assert.equal((await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { foto: 'fx1234' }, body: { contenido: { tipo: 'text/html', datos: 'QQ==' } } })).status, 400);
  assert.equal((await llamar(regalos, { method: 'PUT', llave: 'llave-flor', query: { foto: '../emi' }, body: { contenido: foto } })).status, 400);
});

test('Las fotos de la versión 1.0 de Pablo se siguen viendo', async () => {
  archivos['regalos/fotos/fantigua1.json'] = { tipo: 'image/jpeg', datos: 'VklFSkE=' }; shas['regalos/fotos/fantigua1.json'] = 'x';
  assert.equal((await llamar(regalos, { llave: 'llave-pablo', query: { foto: 'fantigua1' } })).cuerpo.datos, 'VklFSkE=');
});

/* ---------- Links personales ---------- */
test('Pablo crea y cambia los links; el anterior deja de valer', async () => {
  const a = await llamar(regalos, { method: 'POST', llave: 'llave-pablo', query: { enlace: 'flor' } });
  assert.equal(a.status, 200);
  assert.match(a.cuerpo.llave, /^[A-Za-z0-9_-]{40,}$/);
  assert.equal((await llamar(regalos, { llave: 'llave-flor' })).status, 401);   // el link anterior de Flor
  olvidarCache();
  assert.equal((await llamar(regalos, { llave: a.cuerpo.llave })).cuerpo.yo, 'flor');
  const e = await llamar(regalos, { llave: 'llave-pablo', query: { enlaces: '1' } });
  assert.equal(e.cuerpo.enlaces.flor.llave, a.cuerpo.llave);
  assert.equal(archivos['dispositivos.json'].llaves.filter((l) => l.tipo === 'regalos' && l.persona === 'flor').length, 1);
  assert.ok(archivos['dispositivos.json'].llaves.some((l) => l.tipo === 'dispositivo'));   // las demás llaves quedan
  assert.equal((await llamar(regalos, { method: 'POST', llave: 'llave-emi', query: { enlace: 'emi' } })).status, 403);
  assert.equal((await llamar(regalos, { llave: 'llave-emi', query: { enlaces: '1' } })).status, 403);
  assert.equal((await llamar(regalos, { method: 'POST', llave: 'llave-pablo', query: { enlace: 'abuela' } })).status, 400);
});

test('Un link de Regalos solo sirve para Regalos (y la vista previa)', async () => {
  const { default: datos } = await import('../api/datos.js');
  assert.equal((await llamar(datos, { llave: 'llave-emi', query: { archivo: 'cuentas.json' } })).status, 403);
  assert.equal((await llamar(vistaPrevia, { llave: 'llave-emi', query: { url: 'http://localhost/' } })).status, 400);   // pasa la llave; la URL no
});

/* ---------- Paso desde la versión 1.0 ---------- */
test('La primera vez arma los archivos compartidos desde regalos.json', async () => {
  delete archivos['regalos/comun.json']; delete archivos['regalos/pablo.json'];
  archivos['regalos.json'] = {
    personas: [{ id: 'flor', nombre: 'Flor', cumple: '03-14', presupuesto: { anual: 200000 } }, { id: 'piti', cumple: null }, { id: 'emi', cumple: '07-22' }, { id: 'yo', tipo: 'yo', cumple: '01-30' }],
    ocasiones: [{ id: 'cumple', nombre: 'Cumpleaños', fecha: { tipo: 'cumple' }, para: null }, { id: 'navidad', nombre: 'Navidad', fecha: { tipo: 'fija', dia: 25, mes: 12 }, para: null },
      { id: 'madre', nombre: 'Día de la Madre', fecha: { tipo: 'semana', n: 2, dia: 0, mes: 5 }, para: null }, { id: 'ninguna', nombre: 'Sin ocasión', fecha: { tipo: 'ninguna' }, para: null }],
    regalos: [R({ id: 'v1-a', persona: 'yo', titulo: 'Cafetera' }), R({ id: 'v1-b', persona: 'flor', titulo: 'Bufanda', estado: 'comprado', precio: 1 })],
    compartir: { activo: true, token: 'x' },
  };
  shas['regalos.json'] = 'v1';
  const r = await llamar(regalos, { llave: 'llave-pablo' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.cuerpo.mios.contenido.regalos.map((x) => x.persona), ['pablo', 'flor']);
  assert.deepEqual(r.cuerpo.mios.contenido.presupuestos, { flor: { anual: 200000 } });
  assert.equal(archivos['regalos/comun.json'].personas.find((p) => p.id === 'pablo').cumple, '01-30');
  assert.deepEqual(archivos['regalos/comun.json'].ocasiones.find((o) => o.id === 'madre').para, ['flor']);
  // Emi ve la cafetera como deseo de Pablo, pero no la bufanda
  const e = await llamar(regalos, { llave: 'llave-emi' });
  assert.deepEqual(e.cuerpo.deseos.map((x) => x.titulo), ['Cafetera']);
});

test('Sin archivos todavía, parte con la plantilla', async () => {
  for (const k of Object.keys(archivos)) if (k.startsWith('regalos')) delete archivos[k];
  const r = await llamar(regalos, { llave: 'llave-flor' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.cuerpo.comun.contenido.personas.map((p) => p.id), L.PERSONAS);
  assert.deepEqual(r.cuerpo.mios.contenido.regalos, []);
});
