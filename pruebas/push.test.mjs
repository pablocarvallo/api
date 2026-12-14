// Pruebas del envío de notificaciones (lib/push.js). Correr con: node --test pruebas/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createPublicKey, createVerify, createDecipheriv, hkdfSync } from 'node:crypto';
import { claveVapid, tokenVapid, cifrar, suscripcionValida } from '../lib/push.js';

const publicaPrueba = (() => {
  const e = createECDH('prime256v1'); e.generateKeys(); return e;
})();
const PUB = publicaPrueba.getPublicKey().toString('base64url');
const PRIV = publicaPrueba.getPrivateKey().toString('base64url');

test('la clave VAPID se convierte a JWK P-256', () => {
  const j = claveVapid(PUB, PRIV);
  assert.equal(j.kty, 'EC');
  assert.equal(j.crv, 'P-256');
  assert.equal(j.d, PRIV);
  assert.throws(() => claveVapid('corta', PRIV));
});

test('el token VAPID tiene firma ES256 válida y las reclamaciones esperadas', () => {
  const token = tokenVapid({ audiencia: 'https://web.push.apple.com', sujeto: 'mailto:prueba@ejemplo.com', publica: PUB, privada: PRIV, ahora: 1_700_000_000_000 });
  const [cab, cue, fir] = token.split('.');
  const cuerpo = JSON.parse(Buffer.from(cue, 'base64url').toString());
  assert.equal(cuerpo.aud, 'https://web.push.apple.com');
  assert.equal(cuerpo.sub, 'mailto:prueba@ejemplo.com');
  assert.equal(cuerpo.exp, 1_700_000_000 + 12 * 3600);
  const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: claveVapid(PUB, PRIV).x, y: claveVapid(PUB, PRIV).y }, format: 'jwk' });
  const ok = createVerify('sha256').update(cab + '.' + cue).verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(fir, 'base64url'));
  assert.ok(ok);
});

test('el cifrado aes128gcm se puede descifrar con la clave del cliente (RFC 8291)', () => {
  const cliente = createECDH('prime256v1'); cliente.generateKeys();
  const auth = Buffer.from('0123456789abcdef');
  const sus = { keys: { p256dh: cliente.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
  const texto = JSON.stringify({ titulo: 'Nuevo gasto', cuerpo: 'FAN · LIDER · $ 18.450' });
  const cuerpo = cifrar(texto, sus);

  const sal = cuerpo.subarray(0, 16);
  const largoClave = cuerpo[20];
  const servidorPub = cuerpo.subarray(21, 21 + largoClave);
  const cifrado = cuerpo.subarray(21 + largoClave);
  const secreto = cliente.computeSecret(servidorPub);
  const hk = (s, ikm, info, n) => Buffer.from(hkdfSync('sha256', ikm, s, info, n));
  const ikm = hk(auth, secreto, Buffer.concat([Buffer.from('WebPush: info\0'), cliente.getPublicKey(), servidorPub]), 32);
  const clave = hk(sal, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hk(sal, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = createDecipheriv('aes-128-gcm', clave, nonce);
  d.setAuthTag(cifrado.subarray(cifrado.length - 16));
  const claro = Buffer.concat([d.update(cifrado.subarray(0, cifrado.length - 16)), d.final()]);
  assert.equal(claro[claro.length - 1], 2);
  assert.equal(claro.subarray(0, claro.length - 1).toString('utf8'), texto);
});

test('solo se aceptan suscripciones https de servicios de push conocidos', () => {
  const keys = { p256dh: 'a', auth: 'b' };
  assert.ok(suscripcionValida({ endpoint: 'https://web.push.apple.com/abc', keys }));
  assert.ok(suscripcionValida({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys }));
  assert.ok(!suscripcionValida({ endpoint: 'https://ejemplo.com/push', keys }));
  assert.ok(!suscripcionValida({ endpoint: 'http://web.push.apple.com/abc', keys }));
  assert.ok(!suscripcionValida({ endpoint: 'https://web.push.apple.com/abc' }));
});
