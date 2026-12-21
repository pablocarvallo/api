// Pruebas de la lista de suscripciones (api/push.js). Correr con: node --test pruebas/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actualizarSuscripciones, quitarSuscripcion } from '../api/push.js';

const llave = { id: 'a1', nombre: 'iPhone 13' };
const otra = { id: 'b2', nombre: 'iPad' };
const sus = (endpoint) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } });

test('una suscripción nueva reemplaza la anterior del mismo dispositivo y app', () => {
  let lista = actualizarSuscripciones([], llave, 'finanzas', sus('https://web.push.apple.com/1'));
  lista = actualizarSuscripciones(lista, llave, 'finanzas', sus('https://web.push.apple.com/2'));
  assert.equal(lista.length, 1);
  assert.equal(lista[0].endpoint, 'https://web.push.apple.com/2');
  assert.equal(lista[0].llave, 'a1');
});

test('otros dispositivos no se tocan', () => {
  let lista = actualizarSuscripciones([], otra, 'finanzas', sus('https://web.push.apple.com/3'));
  lista = actualizarSuscripciones(lista, llave, 'finanzas', sus('https://web.push.apple.com/1'));
  assert.equal(lista.length, 2);
});

test('quitar borra solo la suscripción indicada de esa llave', () => {
  let lista = actualizarSuscripciones([], llave, 'finanzas', sus('https://web.push.apple.com/1'));
  lista = actualizarSuscripciones(lista, otra, 'finanzas', sus('https://web.push.apple.com/9'));
  lista = quitarSuscripcion(lista, llave, 'finanzas', 'https://web.push.apple.com/9');
  assert.equal(lista.length, 2);
  lista = quitarSuscripcion(lista, llave, 'finanzas', 'https://web.push.apple.com/1');
  assert.equal(lista.length, 1);
  assert.equal(lista[0].llave, 'b2');
});

test('Casa y Finanzas tienen suscripciones separadas en el mismo dispositivo', () => {
  let lista = actualizarSuscripciones([], llave, 'finanzas', sus('https://web.push.apple.com/1'));
  lista = actualizarSuscripciones(lista, llave, 'casa', sus('https://web.push.apple.com/2'));
  assert.equal(lista.length, 2);
  lista = quitarSuscripcion(lista, llave, 'casa', 'https://web.push.apple.com/2');
  assert.equal(lista.length, 1);
  assert.equal(lista[0].app, 'finanzas');
});
