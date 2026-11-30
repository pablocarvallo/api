// Pruebas de lo que usa Regalos: archivos y fotos en /api/datos, /api/vista-previa y /api/compartir.
// Con un GitHub y unas tiendas falsas en memoria. Correr con: node --test pruebas/*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

process.env.GITHUB_TOKEN = 'token-de-prueba';
const h = (t) => createHash('sha256').update(t).digest('hex');

// ---------- GitHub y tiendas falsas ----------
let archivos, shas, version, paginas, pedidas;
const TOKEN = 'enlace-de-prueba-1234567890';
function reiniciar() {
  version = 1; shas = {}; pedidas = [];
  archivos = {
    'dispositivos.json': { llaves: [{ id: 'a1', nombre: 'iPhone', tipo: 'dispositivo', hash: h('llave-iphone') }, { id: 'c3', nombre: 'Widget', tipo: 'widget', hash: h('llave-widget') }], pendientes: [] },
    'regalos.json': {
      personas: [{ id: 'flor', nombre: 'Flor', tipo: 'persona' }, { id: 'yo', nombre: 'Yo', tipo: 'yo' }],
      ocasiones: [{ id: 'navidad', nombre: 'Navidad' }, { id: 'ninguna', nombre: 'Sin ocasión' }],
      regalos: [
        { id: 'r1', persona: 'yo', estado: 'idea', titulo: 'Audífonos', tienda: 'Falabella', url: 'https://www.falabella.com/x', precio: 59990, ocasion: 'navidad', foto: 'fot001', nota: 'secreto' },
        { id: 'r2', persona: 'yo', estado: 'recibido', titulo: 'Libro', foto: 'fot002' },
        { id: 'r3', persona: 'flor', estado: 'idea', titulo: 'Perfume', foto: 'fot003' },
      ],
      compartir: { activo: true, token: TOKEN, nombre: 'Pablo' },
    },
    'regalos/fotos/fot001.json': { tipo: 'image/jpeg', datos: 'AAAA' },
    'regalos/fotos/fot003.json': { tipo: 'image/jpeg', datos: 'BBBB' },
  };
  for (const k of Object.keys(archivos)) shas[k] = 'sha' + version;
  paginas = {};
}
const resp = (status, cuerpo, headers = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  json: async () => cuerpo, text: async () => (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)),
  arrayBuffer: async () => (Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(String(cuerpo))),
});
globalThis.fetch = async (url, op = {}) => {
  pedidas.push(url);
  if (url.startsWith('https://api.github.com/repos/pablocarvallo/datos/contents/')) {
    const ruta = decodeURI(url.replace('https://api.github.com/repos/pablocarvallo/datos/contents/', ''));
    const metodo = op.method || 'GET';
    if (metodo === 'GET') {
      if (!(ruta in archivos)) return resp(404, { message: 'Not Found' });
      return resp(200, { sha: shas[ruta], content: Buffer.from(JSON.stringify(archivos[ruta])).toString('base64') });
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
      if (b.sha !== shas[ruta]) return resp(409, { message: 'sha does not match' });
      delete archivos[ruta]; delete shas[ruta];
      return resp(200, {});
    }
  }
  const p = paginas[url];
  if (!p) return resp(404, 'no existe');
  if (p.redirige) return resp(301, '', { location: p.redirige });
  return resp(p.status || 200, p.cuerpo, { 'content-type': p.tipo || 'text/html; charset=utf-8' });
};

function llamar(handler, { method = 'GET', llave, query = {}, body } = {}) {
  return new Promise((resolve) => {
    const req = { method, query, body, headers: llave ? { authorization: 'Bearer ' + llave } : {} };
    const res = { _h: {}, statusCode: 200,
      setHeader(k, v) { this._h[k] = v; }, status(c) { this.statusCode = c; return this; },
      json(c) { resolve({ status: this.statusCode, cuerpo: c, h: this._h }); }, end() { resolve({ status: this.statusCode }); } };
    handler(req, res);
  });
}

const { default: datos } = await import('../api/datos.js');
const { default: vista } = await import('../api/vista-previa.js');
const { default: compartir, olvidarCopia } = await import('../api/compartir.js');
const { olvidarCache } = await import('../lib/llaves.js');
const VP = await import('../lib/vista-previa.js');

beforeEach(() => { reiniciar(); olvidarCache(); olvidarCopia(); });

/* ---------- Archivos y fotos ---------- */
test('ahorro.json (app Ahorro) se crea, se lee y se escribe con control de versión', async () => {
  const n = await llamar(datos, { llave: 'llave-iphone', query: { archivo: 'ahorro.json' } });
  assert.equal(n.status, 200);
  assert.equal(n.cuerpo.contenido, null);
  const c = await llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo: 'ahorro.json' }, body: { contenido: { version: 1, movimientos: [] }, sha: null, mensaje: 'Ahorro · renovación' } });
  assert.equal(c.status, 200);
  const l = await llamar(datos, { llave: 'llave-iphone', query: { archivo: 'ahorro.json' } });
  assert.deepEqual(l.cuerpo.contenido, { version: 1, movimientos: [] });
  const v = await llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo: 'ahorro.json' }, body: { contenido: { version: 1 }, sha: 'sha-viejo' } });
  assert.equal(v.status, 409);
  const w = await llamar(datos, { method: 'PUT', llave: 'llave-widget', query: { archivo: 'ahorro.json' }, body: { contenido: { version: 1 }, sha: l.cuerpo.sha } });
  assert.equal(w.status, 403);
});
test('regalos.json se lee y escribe con control de versión', async () => {
  const l = await llamar(datos, { llave: 'llave-iphone', query: { archivo: 'regalos.json' } });
  assert.equal(l.status, 200);
  assert.equal(l.cuerpo.contenido.regalos.length, 3);
  const e = await llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo: 'regalos.json' }, body: { contenido: { regalos: [] }, sha: l.cuerpo.sha } });
  assert.equal(e.status, 200);
  const v = await llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo: 'regalos.json' }, body: { contenido: { regalos: [1] }, sha: l.cuerpo.sha } });
  assert.equal(v.status, 409);
});

test('Una foto se crea una vez, se lee y se borra', async () => {
  const foto = { tipo: 'image/jpeg', datos: Buffer.from('jpeg').toString('base64') };
  const c = await llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo: 'regalos/fotos/fx12ab.json' }, body: { contenido: foto } });
  assert.equal(c.status, 200);
  assert.equal(c.cuerpo.existia, false);
  assert.deepEqual(archivos['regalos/fotos/fx12ab.json'], foto);
  // Un envío repetido (sin señal la primera vez) no falla ni la cambia
  const r = await llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo: 'regalos/fotos/fx12ab.json' }, body: { contenido: { tipo: 'image/png', datos: 'QQ==' } } });
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.existia, true);
  assert.equal(archivos['regalos/fotos/fx12ab.json'].tipo, 'image/jpeg');
  const l = await llamar(datos, { llave: 'llave-iphone', query: { archivo: 'regalos/fotos/fx12ab.json' } });
  assert.equal(l.cuerpo.contenido.datos, foto.datos);
  const b = await llamar(datos, { method: 'DELETE', llave: 'llave-iphone', query: { archivo: 'regalos/fotos/fx12ab.json' } });
  assert.deepEqual([b.status, b.cuerpo.borrado], [200, true]);
  assert.ok(!('regalos/fotos/fx12ab.json' in archivos));
  const otra = await llamar(datos, { method: 'DELETE', llave: 'llave-iphone', query: { archivo: 'regalos/fotos/fx12ab.json' } });
  assert.deepEqual([otra.status, otra.cuerpo.borrado], [200, false]);
});

test('Las fotos se revisan: formato, tamaño y nombre', async () => {
  const put = (archivo, contenido) => llamar(datos, { method: 'PUT', llave: 'llave-iphone', query: { archivo }, body: { contenido } });
  assert.equal((await put('regalos/fotos/fx12ab.json', { tipo: 'text/html', datos: 'QQ==' })).status, 400);
  assert.equal((await put('regalos/fotos/fx12ab.json', { tipo: 'image/jpeg', datos: '<script>' })).status, 400);
  assert.equal((await put('regalos/fotos/fx12ab.json', { tipo: 'image/jpeg', datos: 'A'.repeat(700000) })).status, 413);
  assert.equal((await put('regalos/fotos/../dispositivos.json', { tipo: 'image/jpeg', datos: 'QQ==' })).status, 400);
  assert.equal((await put('regalos/fotos/FX.json', { tipo: 'image/jpeg', datos: 'QQ==' })).status, 400);
});

test('Solo las fotos de Regalos se pueden borrar, y solo con llave de dispositivo', async () => {
  assert.equal((await llamar(datos, { method: 'DELETE', llave: 'llave-iphone', query: { archivo: 'regalos.json' } })).status, 403);
  assert.equal((await llamar(datos, { method: 'DELETE', llave: 'llave-widget', query: { archivo: 'regalos/fotos/fot001.json' } })).status, 403);
  assert.ok('regalos/fotos/fot001.json' in archivos);
});

/* ---------- Vista previa ---------- */
const PRODUCTO_OG = `<!doctype html><html><head><title>Audífonos | Tienda</title>
<meta property="og:title" content="Audífonos inalámbricos XM5 &amp; estuche">
<meta property="og:site_name" content="Falabella.com">
<meta property="og:image" content="/img/audifonos.jpg">
<meta property="product:price:amount" content="249.990">
<meta property="product:price:currency" content="CLP"></head><body></body></html>`;

test('Lee nombre, tienda, precio y foto de las etiquetas Open Graph', async () => {
  paginas['https://www.falabella.com/falabella-cl/product/123'] = { cuerpo: PRODUCTO_OG };
  paginas['https://www.falabella.com/img/audifonos.jpg'] = { cuerpo: Buffer.from([0xff, 0xd8, 0xff]), tipo: 'image/jpeg' };
  const r = await llamar(vista, { llave: 'llave-iphone', query: { url: 'https://www.falabella.com/falabella-cl/product/123' } });
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.titulo, 'Audífonos inalámbricos XM5 & estuche');
  assert.equal(r.cuerpo.tienda, 'Falabella.com');
  assert.equal(r.cuerpo.precio, 249990);
  assert.equal(r.cuerpo.foto, 'data:image/jpeg;base64,/9j/');
});

test('Prefiere los datos de producto (JSON-LD), también dentro de @graph', async () => {
  const html = `<html><head><title>x</title><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},
    {"@type":"Product","name":"Lámpara de escritorio","image":["https://cdn.tienda.cl/l.png"],"offers":{"@type":"AggregateOffer","lowPrice":"19990.00","priceCurrency":"CLP"}}]}</script></head></html>`;
  paginas['https://articulo.mercadolibre.cl/MLC-1'] = { cuerpo: html };
  paginas['https://cdn.tienda.cl/l.png'] = { cuerpo: Buffer.from('png'), tipo: 'image/png' };
  const r = await llamar(vista, { llave: 'llave-iphone', query: { url: 'https://articulo.mercadolibre.cl/MLC-1' } });
  assert.equal(r.cuerpo.titulo, 'Lámpara de escritorio');
  assert.equal(r.cuerpo.tienda, 'Mercado Libre');
  assert.equal(r.cuerpo.precio, 19990);
  assert.match(r.cuerpo.foto, /^data:image\/png;base64,/);
});

test('Un precio en otra moneda no se pasa a pesos', async () => {
  paginas['https://www.amazon.com/dp/1'] = { cuerpo: '<meta property="og:title" content="Kindle"><meta property="product:price:amount" content="109.99"><meta property="product:price:currency" content="USD">' };
  const r = await llamar(vista, { llave: 'llave-iphone', query: { url: 'https://www.amazon.com/dp/1' } });
  assert.equal(r.cuerpo.precio, null);
  assert.equal(r.cuerpo.precioOtraMoneda, 'USD 109.99');
  assert.equal(r.cuerpo.tienda, 'Amazon');
  assert.equal(r.cuerpo.foto, null);
});

test('Sigue las redirecciones y avisa si la tienda no deja leer', async () => {
  paginas['https://bit.ly/abc'] = { redirige: 'https://www.paris.cl/p/9' };
  paginas['https://www.paris.cl/p/9'] = { cuerpo: '<title>Polerón &#8211; Paris</title>' };
  const r = await llamar(vista, { llave: 'llave-iphone', query: { url: 'https://bit.ly/abc' } });
  assert.equal(r.cuerpo.titulo, 'Polerón – Paris');
  assert.equal(r.cuerpo.url, 'https://www.paris.cl/p/9');
  paginas['https://www.ripley.cl/p/1'] = { status: 403, cuerpo: 'captcha' };
  const b = await llamar(vista, { llave: 'llave-iphone', query: { url: 'https://www.ripley.cl/p/1' } });
  assert.equal(b.status, 502);
  assert.match(b.cuerpo.error, /foto a mano/);
});

test('No lee direcciones internas ni sigue redirecciones hacia ellas', async () => {
  for (const url of ['http://localhost/x', 'http://127.0.0.1/', 'http://192.168.1.1/', 'http://10.0.0.5/a', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'https://tienda.cl:8080/', 'ftp://tienda.cl/', 'https://user:pw@tienda.cl/']) {
    const r = await llamar(vista, { llave: 'llave-iphone', query: { url } });
    assert.equal(r.status, 400, url);
  }
  paginas['https://malo.cl/'] = { redirige: 'http://169.254.169.254/latest/meta-data' };
  const r = await llamar(vista, { llave: 'llave-iphone', query: { url: 'https://malo.cl/' } });
  assert.equal(r.status, 400);
  assert.ok(!pedidas.some((u) => u.includes('169.254')));
});

test('La vista previa necesita llave de dispositivo', async () => {
  assert.equal((await llamar(vista, { query: { url: 'https://www.paris.cl/' } })).status, 401);
  assert.equal((await llamar(vista, { llave: 'llave-widget', query: { url: 'https://www.paris.cl/' } })).status, 403);
});

test('Precios en pesos con distintos formatos', () => {
  assert.equal(VP.precioPesos('24.990'), 24990);
  assert.equal(VP.precioPesos('$ 1.249.990'), 1249990);
  assert.equal(VP.precioPesos('24990.00'), 24990);
  assert.equal(VP.precioPesos('24.990,50'), 24991);
  assert.equal(VP.precioPesos(15990), 15990);
  assert.equal(VP.precioPesos(''), null);
  assert.equal(VP.precioPesos('gratis'), null);
});

/* ---------- Compartir ---------- */
test('El enlace entrega solo las ideas de «Yo», sin notas', async () => {
  const r = await llamar(compartir, { query: { t: TOKEN } });
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.nombre, 'Pablo');
  assert.deepEqual(r.cuerpo.ideas.map((x) => x.id), ['r1']);
  assert.equal(r.cuerpo.ideas[0].ocasion, 'Navidad');
  assert.equal(r.cuerpo.ideas[0].foto, true);
  assert.ok(!JSON.stringify(r.cuerpo).includes('secreto'));
  assert.ok(!JSON.stringify(r.cuerpo).includes('Perfume'));
});

test('Las fotos del enlace son solo las de esas ideas', async () => {
  const f = await llamar(compartir, { query: { t: TOKEN, foto: 'r1' } });
  assert.deepEqual([f.status, f.cuerpo.datos], [200, 'AAAA']);
  assert.equal((await llamar(compartir, { query: { t: TOKEN, foto: 'r3' } })).status, 404);   // de Flor
  assert.equal((await llamar(compartir, { query: { t: TOKEN, foto: 'r2' } })).status, 404);   // ya recibido
});

test('Un enlace equivocado, cambiado o desactivado no muestra nada', async () => {
  assert.equal((await llamar(compartir, { query: { t: 'otro-enlace-1234567890' } })).status, 404);
  assert.equal((await llamar(compartir, { query: { t: 'x' } })).status, 404);
  archivos['regalos.json'].compartir.activo = false;
  olvidarCopia();
  assert.equal((await llamar(compartir, { query: { t: TOKEN } })).status, 404);
});
