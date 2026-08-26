/**
 * La frontera entre el dinero del dominio y el de la base.
 *
 * En PostgreSQL los importes son BIGINT porque Int de 32 bits no alcanza: 30
 * millones de pesos argentinos en centavos son 3.000.000.000. En JavaScript el
 * dominio trabaja con `number`, que es exacto hasta 9.007.199.254.740.991 --
 * noventa billones de pesos, mas que suficiente.
 *
 * La conversion se hace aqui y en ningun otro lado, y falla ruidosamente si
 * alguna vez se pasa de ese limite. Un importe que se redondea en silencio es
 * un balance que deja de cuadrar sin que nadie sepa por que.
 */

export function toMinor(v: bigint | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new TypeError(`Importe no entero: ${v}`);
    return v;
  }
  if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(
      `El importe ${v} excede el entero seguro de JavaScript. Convertirlo perderia precision.`,
    );
  }
  return Number(v);
}

export function toBig(v: number): bigint {
  if (!Number.isInteger(v)) throw new TypeError(`Importe no entero: ${v}`);
  return BigInt(v);
}

/** Convierte todos los campos que terminan en Minor de un registro leido. */
export function minorFields<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row } as Record<string, unknown>;
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'bigint') out[k] = k.endsWith('Utc') || k.endsWith('At') ? Number(v) : toMinor(v);
  }
  return out as T;
}
