// Pruebas de /api/cron. Correr con: node --test pruebas/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { avisoDe } from '../api/cron.js';

const t = (iso) => avisoDe(Date.parse(iso));

test('verano (UTC-3): 12 UTC son las 9 y 15 UTC las 12', () => {
  assert.equal(t('2026-12-25T12:40:00Z').tipo, 'aviso-ciclos');
  assert.equal(t('2026-12-25T15:59:00Z').tipo, 'aviso-capsula');
  assert.equal(t('2026-12-25T13:10:00Z'), null);
  assert.equal(t('2026-12-25T16:10:00Z'), null);
});
test('invierno (UTC-4): 13 UTC son las 9 y 16 UTC las 12', () => {
  assert.equal(t('2026-07-15T13:00:00Z').tipo, 'aviso-ciclos');
  assert.equal(t('2026-07-15T16:00:00Z').tipo, 'aviso-capsula');
  assert.equal(t('2026-07-15T15:00:00Z'), null);
});
test('pide el aviso una sola vez por día', async (c) => {
  process.env.GITHUB_TOKEN = 'x';
  c.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T15:20:00Z') });
  const archivos = new Set(), pedidos = [];
  c.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    const r = (status, d) => ({ ok: status < 300, status, json: async () => d });
    if (url.endsWith('/dispatches')) { pedidos.push(JSON.parse(o.body).event_type); return r(204, null); }
    if (archivos.has(url)) return r(422, { message: 'sha required' });
    archivos.add(url); return r(201, { content: { sha: '1' } });
  });
  const llamar = async () => { let d; const res = { setHeader() {}, status() { return this; }, json(x) { d = x; } }; await handler({ method: 'GET', headers: {} }, res); return d; };
  assert.equal((await llamar()).pedido, 'aviso-capsula');
  assert.equal((await llamar()).pedido, null);
  assert.deepEqual(pedidos, ['aviso-capsula']);
});
