
/** Una tasa: la alicuota va en partes por millon, para que 8,875 % sea exacto. */
export type TaxRate = { code: string; name: string; ppm: number; categories?: string[] };

/**
 * El regimen de un pais. `mode` es lo que de verdad cambia al cruzar una
 * frontera: si el precio publicado ya trae el impuesto adentro o se suma
 * en la caja.
 */
export type TaxConfig = {
  mode: 'inclusive' | 'exclusive' | 'none';
  rates?: TaxRate[];
  compound?: boolean;
  rounding?: Rounding;
};

export type TaxableLine = { amount: Money; category?: string };
export type ComputedTax = { code: string; name: string; ppm: number; amount: Money };
export type ComputedLine = { net: Money; taxes: ComputedTax[]; gross: Money };

import { money, zero, add, sub, mulRate, divRound, allocate } from './money.ts';
import type { Money, Rounding } from './money.ts';

/**
 * Motor de impuestos sobre ventas.
 *
 * La diferencia que rompe los sistemas al cruzar una frontera no son las tasas:
 * es si el precio publicado ya los incluye. En la Union Europea, Reino Unido,
 * Australia o Japon la vidriera muestra el precio final y el impuesto va por
 * dentro. En Estados Unidos y Canada el impuesto se suma en la caja. Y en varios
 * paises el alquiler de instalaciones deportivas esta directamente exento.
 *
 * Config de region:
 *   mode      'inclusive' | 'exclusive' | 'none'
 *   rates     [{ code, name, ppm, categories? }]  ppm = partes por millon
 *   compound  true si un impuesto grava la base ya aumentada por el anterior
 *   rounding  'half-up' | 'half-even' | 'half-down'
 */

/*
/** Tasas que aplican a una categoria de producto. */
function ratesFor(config: TaxConfig, category: string): TaxRate[] {
  return (config.rates ?? []).filter(
    (r) => !r.categories || r.categories.includes(category) || r.categories.includes('*'),
  );
}

/**
 * Descompone un importe en neto, impuestos y bruto.
 */
export function computeLine(line: TaxableLine, config: TaxConfig): ComputedLine {
  const { amount, category = 'court_rental' } = line;
  const cur = amount.currency;
  const mode = config?.mode ?? 'none';
  const rounding = config?.rounding ?? 'half-up';
  const rates: TaxRate[] = mode === 'none' ? [] : ratesFor(config, category);

  if (rates.length === 0) {
    return { net: amount, taxes: [], gross: amount };
  }

  if (mode === 'exclusive') {
    let base = amount;
    const taxes: ComputedTax[] = [];
    for (const r of rates) {
      const t = mulRate(base, r.ppm, rounding);
      taxes.push({ code: r.code, name: r.name, ppm: r.ppm, amount: t });
      if (config.compound) base = add(base, t);
    }
    const gross = taxes.reduce((acc, t) => add(acc, t.amount), amount);
    return { net: amount, taxes, gross };
  }

  // inclusive: el precio publicado ya contiene el impuesto, hay que extraerlo
  const totalPpm = config.compound
    ? rates.reduce((acc, r) => acc + acc * (r.ppm / 1_000_000) + r.ppm, 0)
    : rates.reduce((acc, r) => acc + r.ppm, 0);
  const net = money(
    divRound(amount.amount * 1_000_000, 1_000_000 + totalPpm, rounding),
    cur,
  );
  const totalTax = sub(amount, net);
  // reparte el impuesto total entre las tasas sin perder unidades minimas
  const parts = rates.length === 1
    ? [totalTax]
    : allocate(totalTax, rates.map((r) => r.ppm));
  const taxes = rates.map((r, i) => ({ code: r.code, name: r.name, ppm: r.ppm, amount: parts[i] }));
  return { net, taxes, gross: amount };
}

/** Suma de impuestos de una linea ya calculada. */
export function taxTotal(computed: ComputedLine): Money {
  const cur = computed.gross.currency;
  return computed.taxes.reduce((acc, t) => add(acc, t.amount), zero(cur));
}

/**
 * Precio a mostrar en vidriera segun el pais: con impuesto incluido donde la ley
 * lo exige, sin el donde es costumbre sumarlo en la caja.
 */
export function displayPrice(netOrGross: Money, config: TaxConfig): Money {
  const c = computeLine({ amount: netOrGross }, config);
  return config?.mode === 'exclusive' ? c.net : c.gross;
}
