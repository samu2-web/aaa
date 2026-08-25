// @ts-check
import { money, cashRound } from '../core/money.js';
import { computeLine, taxTotal } from '../core/tax.js';
import { wallOf } from '../core/time.js';

/**
 * Tarifa de un turno.
 *
 * El precio guardado es SIEMPRE el de vidriera del pais: donde la ley obliga a
 * publicar el precio final, ese numero ya trae el impuesto adentro y el motor lo
 * extrae; donde el impuesto se suma en la caja, lo agrega. El operador carga el
 * numero que le dice al cliente y el sistema se ocupa del resto.
 */
export function priceFor(db, court, startUtc, timezone) {
  const w = wallOf(startUtc, timezone);
  const minutes = w.h * 60 + w.mi;
  const rules = db.prepare(`
    SELECT * FROM price_rules
     WHERE court_id = ? AND (weekday = 0 OR weekday = ?)
       AND start_min <= ? AND end_min > ?
     ORDER BY weekday DESC, (end_min - start_min) ASC
     LIMIT 1`).get(court.id, w.weekday, minutes, minutes);
  if (!rules) throw new Error(`La cancha ${court.name} no tiene tarifa para ese horario`);
  return { priceMinor: rules.price_minor, label: rules.label };
}

/**
 * Cotiza una reserva completa: precio de vidriera, neto, impuestos y total,
 * con el redondeo de efectivo del pais aplicado al final.
 */
export function quote(db, { court, startUtc, slotCount, venue, region }) {
  const cur = venue.currency;
  let display = 0;
  const parts = [];
  for (let i = 0; i < slotCount; i++) {
    const at = startUtc + i * court.slot_minutes * 60_000;
    const p = priceFor(db, court, at, venue.timezone);
    display += p.priceMinor;
    parts.push({ at, priceMinor: p.priceMinor, label: p.label });
  }
  const rounded = cashRound(money(display, cur), region.cashRoundingStep ?? 0);
  const c = computeLine({ amount: rounded, category: 'court_rental' }, region.tax);
  return {
    currency: cur,
    display: rounded,
    net: c.net,
    tax: taxTotal(c),
    taxes: c.taxes,
    gross: c.gross,
    parts,
    taxMode: region.tax?.mode ?? 'none',
  };
}

/**
 * Descompone un importe YA COBRADO en neto e impuesto.
 *
 * Ojo con la diferencia respecto de cotizar: el dinero que ya esta en la caja es
 * un bruto, siempre. Aunque el pais publique los precios sin impuesto y lo sume
 * en el mostrador, lo que se recibio ya lo lleva adentro. Por eso aqui el modo
 * es inclusive por definicion, no el del pais: sumarle impuesto a plata que ya
 * entro inventa un peso que nadie pago.
 */
export function decomposeReceived(amount, region) {
  const mode = region.tax?.mode ?? 'none';
  const cfg = mode === 'none' ? region.tax : { ...region.tax, mode: 'inclusive' };
  const c = computeLine({ amount, category: 'court_rental' }, cfg);
  return { net: c.net, tax: taxTotal(c), gross: c.gross };
}
