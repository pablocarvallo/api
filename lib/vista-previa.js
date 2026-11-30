// Vista previa de un producto a partir de su link (para Regalos): nombre, tienda, precio y foto. Se lee la página como
// lo haría un navegador y se buscan las etiquetas Open Graph, los datos de producto (JSON-LD de schema.org) y, como
// último recurso, el título. Algunas tiendas no dejan leer sus páginas: en ese caso la app pide la foto a mano.

import { error } from './http.js';

const AGENTE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const MAX_HTML = 3 * 1024 * 1024;
const MAX_IMAGEN = 3 * 1024 * 1024;   // Vercel no responde más de 4,5 MB y la imagen va en base64
const ESPERA = 9000;


/* ---------- Direcciones permitidas: solo sitios públicos por http o https ---------- */
export function urlPermitida(texto) {
  let u;
  try { u = new URL(String(texto || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (u.port && !['80', '443'].includes(u.port)) return null;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') || /(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(h)) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return null;
  }
  if (h.includes(':')) return null;   // IPv6 literal
  return u;
}

// fetch con tiempo máximo y redirecciones revisadas una a una (cada salto debe ser una dirección permitida)
async function traer(url, accept) {
  let u = urlPermitida(url);
  for (let salto = 0; u && salto < 5; salto++) {
    const r = await fetch(u.href, {
      redirect: 'manual', signal: AbortSignal.timeout(ESPERA),
      headers: { 'User-Agent': AGENTE, Accept: accept, 'Accept-Language': 'es-CL,es;q=0.9,en;q=0.6' },
    });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = urlPermitida(new URL(r.headers.get('location'), u).href); continue; }
    return { r, url: u.href };
  }
  throw error(400, 'El link no es una página pública.');
}

/* ---------- Lectura del HTML ---------- */
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', Uuml: 'Ü', iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', deg: '°', reg: '®', copy: '©', trade: '™', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
export function decodificar(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => (n in ENTIDADES ? ENTIDADES[n] : m))
    .replace(/\s+/g, ' ').trim();
}
function atributos(etiqueta) {
  const a = {};
  for (const m of etiqueta.matchAll(/([a-zA-Z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) a[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
  return a;
}
export function metas(html) {
  const m = {};
  for (const t of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = atributos(t[0]);
    const k = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (k && a.content != null && !(k in m)) m[k] = decodificar(a.content);
  }
  return m;
}
// Objetos Product de los bloques JSON-LD (también dentro de @graph o de listas)
export function productosLD(html) {
  const out = [];
  const visitar = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(visitar);
    const tipo = [].concat(x['@type'] || []).map(String);
    if (tipo.some((t) => /^(Product|ProductGroup|IndividualProduct)$/i.test(t))) out.push(x);
    if (x['@graph']) visitar(x['@graph']);
    if (x.mainEntity) visitar(x.mainEntity);
  };
  for (const b of html.matchAll(/<script[^>]+type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visitar(JSON.parse(b[1].trim().replace(/^<!--|-->$/g, ''))); } catch { /* bloque mal formado */ }
  }
  return out;
}
const primero = (...xs) => xs.find((x) => x != null && String(x).trim() !== '');
function imagenLD(img) {
  if (!img) return null;
  if (Array.isArray(img)) return imagenLD(img[0]);
  if (typeof img === 'object') return img.url || img.contentUrl || null;
  return String(img);
}
function ofertaLD(p) {
  const ofs = [].concat(p.offers || []).flatMap((o) => (o && o.offers ? [].concat(o.offers) : [o])).filter(Boolean);
  for (const o of ofs) {
    const precio = primero(o.price, o.lowPrice, o.priceSpecification && [].concat(o.priceSpecification)[0] && [].concat(o.priceSpecification)[0].price);
    if (precio != null) return { precio, moneda: o.priceCurrency || (o.priceSpecification && [].concat(o.priceSpecification)[0].priceCurrency) || null };
  }
  return null;
}

// Precio en pesos chilenos (entero). Acepta 24990, "24990", "24.990", "$ 24.990", "24990.00", "24.990,50".
export function precioPesos(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  let s = String(v == null ? '' : v).replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');                         // separador de miles
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 24.990,50
  else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) s = s.replace(/,/g, '');                  // 24,990.50
  else s = s.replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function nombreTienda(host) {
  const h = host.replace(/^www\d?\./, '').replace(/^(m|articulo|listado|producto|tienda)\./, '');
  const partes = h.split('.');
  const base = partes.length > 2 && /^(com|co|org|net|gob)$/.test(partes[partes.length - 2]) ? partes[partes.length - 3] : partes[partes.length - 2] || h;
  const nombres = { mercadolibre: 'Mercado Libre', falabella: 'Falabella', paris: 'Paris', ripley: 'Ripley', lider: 'Lider', amazon: 'Amazon', aliexpress: 'AliExpress', hites: 'Hites', lapolar: 'La Polar', sodimac: 'Sodimac', pcfactory: 'PC Factory', buscalibre: 'Buscalibre', antartica: 'Antártica', zara: 'Zara', hm: 'H&M', jumbo: 'Jumbo', abcdin: 'Abcdin', apple: 'Apple', samsung: 'Samsung', nike: 'Nike', adidas: 'Adidas', ikea: 'IKEA', shein: 'Shein', temu: 'Temu', etsy: 'Etsy' };
  return nombres[base] || (base.charAt(0).toUpperCase() + base.slice(1));
}

// Lo que se puede saber de la página, sin la foto todavía
export function leerPagina(html, url) {
  const m = metas(html), u = new URL(url);
  const p = productosLD(html)[0] || null;
  const oferta = p ? ofertaLD(p) : null;
  const titulo = primero(p && p.name && decodificar(p.name), m['og:title'], m['twitter:title'], decodificar((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1]));
  const imagen = primero(m['og:image:secure_url'], m['og:image'], m['og:image:url'], p && imagenLD(p.image), m['twitter:image'], m['twitter:image:src'], m.image,
    (/<link[^>]+rel=["']image_src["'][^>]*>/i.exec(html) || [])[0] && atributos(/<link[^>]+rel=["']image_src["'][^>]*>/i.exec(html)[0]).href);
  const moneda = String(primero(oferta && oferta.moneda, m['product:price:currency'], m['og:price:currency'], m.pricecurrency) || '').toUpperCase() || null;
  const bruto = primero(oferta && oferta.precio, m['product:price:amount'], m['og:price:amount'], m.price);
  const enPesos = !moneda || moneda === 'CLP';
  return {
    titulo: titulo ? titulo.slice(0, 160) : null,
    tienda: (m['og:site_name'] && m['og:site_name'].length <= 40 ? m['og:site_name'] : null) || nombreTienda(u.hostname),
    precio: enPesos ? precioPesos(bruto) : null,
    precioOtraMoneda: !enPesos && bruto != null ? moneda + ' ' + bruto : null,
    imagen: imagen ? new URL(decodificar(imagen), url).href : null,
    url,
  };
}

/* ---------- Todo junto ---------- */
export async function vistaPrevia(link) {
  if (!urlPermitida(link)) throw error(400, 'Escribe un link que empiece con https://');
  let pag;
  try { pag = await traer(link, 'text/html,application/xhtml+xml'); }
  catch (e) { if (e.publico) throw e; throw error(502, 'La tienda no respondió. Elige la foto a mano.'); }
  if (!pag.r.ok) throw error(502, 'La tienda no dejó leer la página (respondió ' + pag.r.status + '). Elige la foto a mano.');
  const html = (await pag.r.text()).slice(0, MAX_HTML);
  const d = leerPagina(html, pag.url);
  d.foto = null;
  if (d.imagen) {
    try {
      const img = await traer(d.imagen, 'image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8');
      const tipo = String(img.r.headers.get('content-type') || '').split(';')[0].trim();
      if (img.r.ok && /^image\/(jpeg|png|webp|gif|avif)$/.test(tipo)) {
        const buf = Buffer.from(await img.r.arrayBuffer());
        if (buf.length <= MAX_IMAGEN) d.foto = 'data:' + tipo + ';base64,' + buf.toString('base64');
      }
    } catch { /* sin foto: la app pide elegirla */ }
  }
  return d;
}
