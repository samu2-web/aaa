// @ts-check
import { money, zero, add, sub, mulRate, divRound, allocate } from './money.js';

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

/** @typedef {{ code:string, name:string, ppm:number, categories?:string[] }} TaxRate */

/** Tasas que aplican a una categoria de producto. */
function ratesFor(config, category) {
  return (config.rates ?? []).filter(
    (r) => !r.categories || r.categories.includes(category) || r.categories.includes('*'),
  );
}

/**
 * Descompone un importe en neto, impuestos y bruto.
 * @param {{amount:import('./money.js').Money, category?:string}} line
 * @param {*} config configuracion fiscal de la region
 * @returns {{net:import('./money.js').Money, taxes:{code:string,name:string,ppm:number,amount:import('./money.js').Money}[], gross:import('./money.js').Money}}
 */
export function computeLine(line, config) {
  const { amount, category = 'court_rental' } = line;
  const cur = amount.currency;
  const mode = config?.mode ?? 'none';
  const rounding = config?.rounding ?? 'half-up';
  const rates = mode === 'none' ? [] : ratesFor(config, category);

  if (rates.length === 0) {
    return { net: amount, taxes: [], gross: amount };
  }

  if (mode === 'exclusive') {
    let base = amount;
    const taxes = [];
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
export function taxTotal(computed) {
  const cur = computed.gross.currency;
  return computed.taxes.reduce((acc, t) => add(acc, t.amount), zero(cur));
}

/**
 * Precio a mostrar en vidriera segun el pais: con impuesto incluido donde la ley
 * lo exige, sin el donde es costumbre sumarlo en la caja.
 */
export function displayPrice(netOrGross, config) {
  const c = computeLine({ amount: netOrGross }, config);
  return config?.mode === 'exclusive' ? c.net : c.gross;
}
