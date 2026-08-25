import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wallToUtc, wallOf, isSkippedLocalTime, slotsOfDay, fiscalYearOf, startOfWeek, ISO_DATE } from '../src/core/time.js';

test('la hora de pared se convierte a UTC segun la zona', () => {
  const w = { y: 2026, m: 2, d: 14, h: 20, mi: 0 };
  assert.equal(new Date(wallToUtc(w, 'Asia/Tokyo')).toISOString(), '2026-02-14T11:00:00.000Z');
  assert.equal(new Date(wallToUtc(w, 'Europe/Madrid')).toISOString(), '2026-02-14T19:00:00.000Z');
  assert.equal(new Date(wallToUtc(w, 'America/Argentina/Buenos_Aires')).toISOString(), '2026-02-14T23:00:00.000Z');
});

test('ida y vuelta: UTC -> pared -> UTC', () => {
  for (const tz of ['Europe/Madrid', 'America/New_York', 'Asia/Kolkata', 'Australia/Sydney', 'Pacific/Chatham']) {
    for (const iso of ['2026-01-15T10:30:00Z', '2026-07-15T10:30:00Z', '2026-11-02T03:00:00Z']) {
      const ms = Date.parse(iso);
      const w = wallOf(ms, tz);
      assert.equal(wallToUtc(w, tz), ms, `${tz} ${iso}`);
    }
  }
});

test('el horario de verano no puede mover una reserva vendida', () => {
  // Madrid adelanta el 29/03/2026 a las 02:00 -> las 02:30 no existen
  assert.equal(isSkippedLocalTime({ y: 2026, m: 3, d: 29, h: 2, mi: 30 }, 'Europe/Madrid'), true);
  assert.equal(isSkippedLocalTime({ y: 2026, m: 3, d: 29, h: 4, mi: 0 }, 'Europe/Madrid'), false);
  const slots = slotsOfDay({ y: 2026, m: 3, d: 29 }, 'Europe/Madrid', { open: '00:00', close: '06:00', slotMinutes: 30 });
  assert.equal(slots.length, 10, 'ese dia hay dos turnos menos, no doce');
  assert.equal(new Set(slots.map((s) => s.startUtc)).size, slots.length, 'sin instantes repetidos');
});

test('el hemisferio sur cambia la hora al reves', () => {
  const before = wallToUtc({ y: 2026, m: 6, d: 15, h: 20 }, 'Australia/Sydney');
  const after = wallToUtc({ y: 2026, m: 12, d: 15, h: 20 }, 'Australia/Sydney');
  assert.equal(new Date(before).getUTCHours(), 10, 'invierno austral: UTC+10');
  assert.equal(new Date(after).getUTCHours(), 9, 'verano austral: UTC+11');
});

test('el ejercicio fiscal no arranca en enero en todos lados', () => {
  assert.equal(fiscalYearOf({ y: 2026, m: 2, d: 14 }, 1).label, '2026', 'Argentina y Espana');
  assert.equal(fiscalYearOf({ y: 2026, m: 2, d: 14 }, 4).label, '2025/2026', 'Reino Unido, India y Japon');
  assert.equal(fiscalYearOf({ y: 2026, m: 8, d: 14 }, 7).label, '2026/2027', 'Australia');
  assert.equal(ISO_DATE(fiscalYearOf({ y: 2026, m: 8, d: 14 }, 7).to), '2027-06-30');
});

test('la semana empieza distinto segun el pais', () => {
  const thursday = { y: 2026, m: 8, d: 20 };
  assert.equal(ISO_DATE(startOfWeek(thursday, 'UTC', 1)), '2026-08-17', 'lunes en Europa y LatAm');
  assert.equal(ISO_DATE(startOfWeek(thursday, 'UTC', 7)), '2026-08-16', 'domingo en EEUU y Japon');
  assert.equal(ISO_DATE(startOfWeek(thursday, 'UTC', 6)), '2026-08-15', 'sabado en Medio Oriente');
});
