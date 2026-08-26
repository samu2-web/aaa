/**
 * Cobros: un puerto, muchos metodos.
 *
 * Lo importante para la contabilidad no es la marca de la pasarela sino a que
 * cuenta entra el dinero. Un cobro con Mercado Pago no esta en el banco: esta en
 * cobros a acreditar, con su comision y su desfase. Ese dato lo declara el
 * adaptador y las reglas de asiento lo leen.
 */
export type PaymentMethod = {
  id: string;
  name: string;
  /** Concepto contable de destino: CASH, BANK o PSP_CLEARING. */
  accountKey: 'CASH' | 'BANK' | 'PSP_CLEARING';
  /** Comision en partes por millon. */
  feePpm: number;
  settlesImmediately: boolean;
  /** Paises donde esta disponible; vacio significa que en todos. */
  regions?: string[];
};

const REGISTRY = new Map<string, PaymentMethod>();

export function registerMethod(m: PaymentMethod): PaymentMethod {
  REGISTRY.set(m.id, m);
  return m;
}
export const methodIds = (): string[] => [...REGISTRY.keys()].sort();
export const method = (id: string): PaymentMethod => REGISTRY.get(id) ?? REGISTRY.get('cash')!;
export const listMethods = (regionCode?: string): PaymentMethod[] =>
  [...REGISTRY.values()].filter((m) => !regionCode || !m.regions || m.regions.includes(regionCode));

registerMethod({ id: 'cash', name: 'Efectivo', accountKey: 'CASH', feePpm: 0, settlesImmediately: true });
registerMethod({ id: 'transfer', name: 'Transferencia', accountKey: 'BANK', feePpm: 0, settlesImmediately: true });
registerMethod({ id: 'card_present', name: 'Tarjeta presencial', accountKey: 'PSP_CLEARING', feePpm: 21000, settlesImmediately: false });
registerMethod({ id: 'mercadopago', name: 'Mercado Pago', accountKey: 'PSP_CLEARING', feePpm: 35000, settlesImmediately: false, regions: ['AR', 'BR', 'CL', 'MX', 'CO', 'PE', 'UY'] });
registerMethod({ id: 'stripe', name: 'Stripe', accountKey: 'PSP_CLEARING', feePpm: 29000, settlesImmediately: false });
