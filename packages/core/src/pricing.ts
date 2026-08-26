import { money, cashRound } from './money.ts';
import type { Money } from './money.ts';
import { computeLine, taxTotal } from './tax.ts';
import type { ComputedTax } from './tax.ts';
import { wallOf } from './time.ts';
import type { RegionPack } from './regions.ts';

/**
 * Precios, sin tocar la base de datos.
 *
 * La regla que aplica se elige aqui, sobre una lista de reglas que alguien mas
 * trajo. Asi el calculo es probable sin levantar PostgreSQL, que es donde vive
 * la mitad de los errores de tarifa.
 */
export type PriceRuleLike = {
  id: string;
  weekday: number;      // 0 = todos los dias
  startMin: number;
  endMin: number;
  priceMinor: number;
  label?: string;
  priority?: number;
};

/**
 * La regla mas especifica gana: primero la que fija un dia concreto, y a igual
 * dia, la de franja mas angosta. Una promo de 9 a 11 le gana a la tarifa de
 * todo el dia sin que nadie tenga que ordenarlas a mano.
 */
export function selectRule(rules: PriceRuleLike[], startUtc: number, timezone: string): PriceRuleLike | null {
  const w = wallOf(startUtc, timezone);
  const minutes = w.h * 60 + w.mi;
  const candidates = rules.filter(
    (r) => (r.weekday === 0 || r.weekday === w.weekday) && r.startMin <= minutes && r.endMin > minutes,
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) =>
    (b.priority ?? 0) - (a.priority ?? 0) ||
    (b.weekday === 0 ? 0 : 1) - (a.weekday === 0 ? 0 : 1) ||
    (a.endMin - a.startMin) - (b.endMin - b.startMin));
  return candidates[0];
}

export type Quote = {
  currency: string;
  display: Money;
  net: Money;
  tax: Money;
  taxes: ComputedTax[];
  gross: Money;
  parts: { at: number; priceMinor: number; label: string }[];
  taxMode: string;
};

/**
 * Cotiza una reserva completa.
 *
 * El precio guardado es siempre el de vidriera del pais: donde la ley obliga a
 * publicar el precio final, ese numero ya trae el impuesto adentro y el motor lo
 * extrae; donde el impuesto se suma en la caja, lo agrega. El operador carga el
 * numero que le dice al cliente y el sistema se ocupa del resto.
 */
export function quote(opts: {
  rules: PriceRuleLike[];
  startUtc: number;
  slotCount: number;
  slotMinutes: number;
  timezone: string;
  currency: string;
  region: RegionPack;
  courtName?: string;
}): Quote {
  const { rules, startUtc, slotCount, slotMinutes, timezone, currency, region } = opts;
  let display = 0;
  const parts: Quote['parts'] = [];
  for (let i = 0; i < slotCount; i++) {
    const at = startUtc + i * slotMinutes * 60_000;
    const rule = selectRule(rules, at, timezone);
    if (!rule) {
      throw new Error(`La cancha ${opts.courtName ?? ''} no tiene tarifa para ese horario`.trim());
    }
    display += rule.priceMinor;
    parts.push({ at, priceMinor: rule.priceMinor, label: rule.label ?? '' });
  }
  const rounded = cashRound(money(display, currency), region.cashRoundingStep ?? 0);
  const c = computeLine({ amount: rounded, category: 'court_rental' }, region.tax);
  return {
    currency,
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
 * en el mostrador, lo que se recibio ya lo lleva adentro. Sumarle impuesto a
 * plata que ya entro inventa un peso que nadie pago.
 */
export function decomposeReceived(amount: Money, region: RegionPack) {
  const mode = region.tax?.mode ?? 'none';
  const cfg = mode === 'none' ? region.tax : { ...region.tax, mode: 'inclusive' as const };
  const c = computeLine({ amount, category: 'court_rental' }, cfg);
  return { net: c.net, tax: taxTotal(c), gross: c.gross };
}
