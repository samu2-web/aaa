/**
 * Dinero en unidades minimas enteras. Nunca float.
 *
 * El numero de decimales NO es 2 en todo el mundo: el yen y el peso chileno no
 * tienen centavos, el dinar kuwaiti tiene tres milesimas. Guardar "12.34" o
 * multiplicar por 100 a ciegas rompe la contabilidad en medio planeta.
 */

/** Un importe: entero en la unidad minima, con su moneda al lado. */
export type Money = { readonly amount: number; readonly currency: string };

/** Modos de redondeo. Cual se usa lo decide el pais, no el programador. */
export type Rounding = 'half-up' | 'half-even' | 'half-down' | 'up' | 'down';

/** Exponentes ISO 4217 que difieren del 2 por defecto. */
const EXPONENTS: Record<string, number> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0,
  RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
};

/** Decimales de la moneda. @param {string} currency */
export function exponentOf(currency: string): number {
  return Object.hasOwn(EXPONENTS, currency) ? EXPONENTS[currency] : 2;
}

/** Cuantas unidades minimas hay en una unidad mayor. @param {string} currency */
export function minorPerMajor(currency: string): number {
  return 10 ** exponentOf(currency);
}

/**
 */
export function money(amount: number, currency: string): Money {
  if (!Number.isInteger(amount)) {
    throw new TypeError(`El importe debe ser entero en unidades minimas, recibido ${amount}`);
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new TypeError(`Moneda ISO 4217 invalida: ${currency}`);
  }
  return { amount, currency };
}

/** Convierte "1250.75" o 1250.75 en unidades minimas de la moneda. */
export function fromMajor(value: string | number, currency: string): Money {
  const factor = minorPerMajor(currency);
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) throw new TypeError(`Importe invalido: ${value}`);
  return money(Math.round(n * factor), currency);
}

export function toMajor(m: Money): number {
  return m.amount / minorPerMajor(m.currency);
}

export const zero = (currency: string): Money => money(0, currency);
export const isZero = (m: Money): boolean => m.amount === 0;

function sameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new Error(`No se pueden operar monedas distintas: ${a.currency} y ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money { sameCurrency(a, b); return money(a.amount + b.amount, a.currency); }
export function sub(a: Money, b: Money): Money { sameCurrency(a, b); return money(a.amount - b.amount, a.currency); }
export function neg(a: Money): Money { return money(-a.amount, a.currency); }
export function cmp(a: Money, b: Money): number { sameCurrency(a, b); return a.amount - b.amount; }

export function sum(list: Money[], currency: string): Money {
  return list.reduce((acc, m) => add(acc, m), zero(currency));
}

/**
 * Division entera con modo de redondeo explicito.
 * Los modos importan: media vuelta arriba es lo habitual en LatAm y Espana,
 * media vuelta al par es lo que exige la banca en varios paises europeos. */
export function divRound(n: number, d: number, mode: Rounding = 'half-up'): number {
  if (d <= 0) throw new RangeError('El divisor debe ser positivo');
  const q = Math.trunc(n / d);
  const r = n - q * d;
  if (r === 0) return q;
  const sign = n < 0 ? -1 : 1;
  const twice = Math.abs(r) * 2;
  let away;
  if (mode === 'up') away = true;
  else if (mode === 'down') away = false;
  else if (twice > d) away = true;
  else if (twice < d) away = false;
  else if (mode === 'half-up') away = true;
  else if (mode === 'half-down') away = false;
  else away = Math.abs(q) % 2 === 1; // half-even
  return q + (away ? sign : 0);
}

/**
 * Multiplica por una tasa en partes por millon (21 % = 210000 ppm).
 * Enteros de punta a punta: 8,875 % de Nueva York es 88750 ppm exactos.
 */
export function mulRate(m: Money, ppm: number, mode: Rounding = 'half-up'): Money {
  return money(divRound(m.amount * ppm, 1_000_000, mode), m.currency);
}

export function mulInt(m: Money, factor: number): Money {
  if (!Number.isInteger(factor)) throw new TypeError('El factor debe ser entero');
  return money(m.amount * factor, m.currency);
}

/**
 * Reparte un importe segun pesos sin perder ni inventar unidades minimas
 * (metodo del resto mayor). La suma de las partes es exactamente el total. */
export function allocate(m: Money, weights: number[]): Money[] {
  const total = weights.reduce((a, w) => a + w, 0);
  if (total <= 0) throw new RangeError('Los pesos deben sumar mas que cero');
  const parts = weights.map((w) => Math.trunc((m.amount * w) / total));
  let rest = m.amount - parts.reduce((a, p) => a + p, 0);
  const order = weights
    .map((w, i) => ({ i, rem: (m.amount * w) / total - parts[i] }))
    .sort((a, b) => b.rem - a.rem);
  for (let k = 0; rest !== 0 && k < order.length; k++) {
    const step = rest > 0 ? 1 : -1;
    parts[order[k].i] += step;
    rest -= step;
  }
  return parts.map((p) => money(p, m.currency));
}

/**
 * Redondeo de efectivo. Suiza liquida al multiplo de 5 centimos y Suecia
 * a la corona entera aunque la factura diga otra cosa: es una regla de pais,
 * no un detalle de la interfaz. */
export function cashRound(m: Money, step: number): Money {
  if (!step || step <= 1) return m;
  return money(divRound(m.amount, step, 'half-up') * step, m.currency);
}

/** Formatea segun el locale del usuario, no segun el pais del servidor. */
export function format(m: Money, locale = 'en', options: Intl.NumberFormatOptions = {}): string {
  const digits = exponentOf(m.currency);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: m.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...options,
  }).format(toMajor(m));
}
