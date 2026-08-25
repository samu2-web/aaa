import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, fromMajor, exponentOf, allocate, divRound, mulRate, cashRound, add, format } from '../src/core/money.js';

test('las monedas no tienen todas dos decimales', () => {
  assert.equal(exponentOf('USD'), 2);
  assert.equal(exponentOf('JPY'), 0, 'el yen no tiene centavos');
  assert.equal(exponentOf('CLP'), 0, 'el peso chileno tampoco');
  assert.equal(exponentOf('KWD'), 3, 'el dinar kuwaiti tiene tres decimales');
  assert.equal(fromMajor(1250, 'JPY').amount, 1250);
  assert.equal(fromMajor(1250, 'USD').amount, 125000);
  assert.equal(fromMajor('12.345', 'KWD').amount, 12345);
});

test('no se aceptan importes fraccionarios', () => {
  assert.throws(() => money(10.5, 'USD'), /entero/);
});

test('no se pueden sumar monedas distintas', () => {
  assert.throws(() => add(money(100, 'USD'), money(100, 'EUR')), /monedas distintas/);
});

test('el reparto no pierde ni inventa unidades minimas', () => {
  for (const [total, weights] of [[1000, [1, 1, 1]], [10, [1, 1, 1, 1, 1, 1]], [7, [3, 1]], [100, [1, 2, 3, 4]]]) {
    const parts = allocate(money(total, 'USD'), weights);
    assert.equal(parts.reduce((a, p) => a + p.amount, 0), total, `reparto de ${total} entre ${weights}`);
  }
});

test('modos de redondeo', () => {
  assert.equal(divRound(5, 2, 'half-up'), 3);
  assert.equal(divRound(5, 2, 'half-even'), 2);
  assert.equal(divRound(7, 2, 'half-even'), 4);
  assert.equal(divRound(-5, 2, 'half-up'), -3, 'simetrico para negativos');
  assert.equal(divRound(5, 2, 'down'), 2);
});

test('tasas en partes por millon soportan fracciones de punto', () => {
  assert.equal(mulRate(money(10000, 'USD'), 88750).amount, 888, '8,875 % de 100.00');
  assert.equal(mulRate(money(10000, 'ARS'), 210000).amount, 2100, '21 %');
});

test('redondeo de efectivo por pais', () => {
  assert.equal(cashRound(money(1237, 'CHF'), 5).amount, 1235, 'Suiza redondea a 5 centimos');
  assert.equal(cashRound(money(1238, 'CHF'), 5).amount, 1240);
  assert.equal(cashRound(money(1237, 'ARS'), 0).amount, 1237, 'sin redondeo donde no aplica');
});

test('el formato sigue al locale del usuario, no al del servidor', () => {
  const m = money(125075, 'EUR');
  assert.match(format(m, 'de-DE'), /1\.250,75/);
  assert.match(format(m, 'en-US'), /1,250\.75/);
  assert.equal(format(money(1250, 'JPY'), 'ja-JP').includes('.'), false, 'el yen no muestra decimales');
});
