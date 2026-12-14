// Notificaciones web push sin dependencias: VAPID (RFC 8292), envío con cifrado aes128gcm (RFC 8291 y RFC 8188).
// VAPID_PUBLIC y VAPID_PRIVATE vienen de las variables de Vercel (y, en datos, del secreto de Actions).
import { createECDH, createPrivateKey, createCipheriv, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const desdeB64u = (s) => Buffer.from(String(s || ''), 'base64url');

// Clave pública VAPID (65 bytes, sin comprimir) → JWK con la privada
export function claveVapid(publica, privada) {
  const pub = desdeB64u(publica);
  if (pub.length !== 65 || pub[0] !== 4 || !privada) throw new Error('Faltan VAPID_PUBLIC o VAPID_PRIVATE válidas');
  return { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: privada };
}

// Token JWT ES256 para el origen del servicio de push. Vence en 12 horas (el máximo permitido es 24).
export function tokenVapid({ audiencia, sujeto, publica, privada, ahora = Date.now() }) {
  const cabecera = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const cuerpo = b64u(JSON.stringify({ aud: audiencia, exp: Math.floor(ahora / 1000) + 12 * 3600, sub: sujeto }));
  const key = createPrivateKey({ key: claveVapid(publica, privada), format: 'jwk' });
  const firma = sign('sha256', Buffer.from(cabecera + '.' + cuerpo), { key, dsaEncoding: 'ieee-p1363' });
  return cabecera + '.' + cuerpo + '.' + b64u(firma);
}

const hkdf = (salt, ikm, info, largo) => Buffer.from(hkdfSync('sha256', ikm, salt, info, largo));

// Cifra el texto para una suscripción ({ keys: { p256dh, auth } }), como un único registro aes128gcm
export function cifrar(texto, suscripcion) {
  const clientePub = desdeB64u(suscripcion.keys.p256dh);
  const auth = desdeB64u(suscripcion.keys.auth);
  if (clientePub.length !== 65 || auth.length !== 16) throw new Error('Suscripción sin claves válidas');
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const servidorPub = ecdh.getPublicKey();
  const secreto = ecdh.computeSecret(clientePub);
  const ikm = hkdf(auth, secreto, Buffer.concat([Buffer.from('WebPush: info\0'), clientePub, servidorPub]), 32);
  const sal = randomBytes(16);
  const clave = hkdf(sal, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(sal, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = createCipheriv('aes-128-gcm', clave, nonce);
  const cifrado = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const tamano = Buffer.alloc(4);
  tamano.writeUInt32BE(4096);
  return Buffer.concat([sal, tamano, Buffer.from([servidorPub.length]), servidorPub, cifrado]);
}

// Envía un texto (JSON) a una suscripción. Devuelve el estado de Apple/Google/Mozilla; 404 y 410 quieren decir que la suscripción ya no vale.
export async function enviar(suscripcion, texto, { sujeto, publica, privada, ttl = 86400 }) {
  const url = new URL(suscripcion.endpoint);
  const token = tokenVapid({ audiencia: url.origin, sujeto, publica, privada });
  const r = await fetch(suscripcion.endpoint, {
    method: 'POST',
    headers: {
      TTL: String(ttl),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      Authorization: `vapid t=${token}, k=${publica}`,
    },
    body: cifrar(texto, suscripcion),
  });
  return { estado: r.status, expirada: r.status === 404 || r.status === 410 };
}

// Solo se aceptan servicios de push conocidos, por https
const SERVICIOS = /(^|\.)(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export function suscripcionValida(s) {
  if (!s || typeof s.endpoint !== 'string' || !s.keys || typeof s.keys.p256dh !== 'string' || typeof s.keys.auth !== 'string') return false;
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && SERVICIOS.test(u.hostname);
  } catch { return false; }
}
