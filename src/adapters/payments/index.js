// @ts-check
/**
 * Cobros: un puerto, muchos metodos.
 *
 * Lo importante para la contabilidad no es la marca de la pasarela sino a que
 * cuenta entra el dinero: caja, banco o cobros a acreditar. Ese dato lo declara
 * el adaptador y las reglas de asiento lo leen.
 */
const REGISTRY = new Map();

export function registerMethod(m) { REGISTRY.set(m.id, m); return m; }
export const methodIds = () => [...REGISTRY.keys()].sort();
export const method = (id) => REGISTRY.get(id) ?? REGISTRY.get('cash');
export const listMethods = () => [...REGISTRY.values()];

registerMethod({ id: 'cash', name: 'Efectivo', account: 'CASH', feePpm: 0, settlesImmediately: true });
registerMethod({ id: 'transfer', name: 'Transferencia', account: 'BANK', feePpm: 0, settlesImmediately: true });
registerMethod({ id: 'card_present', name: 'Tarjeta presencial', account: 'PSP_CLEARING', feePpm: 21000, settlesImmediately: false });
registerMethod({ id: 'gateway', name: 'Pasarela online', account: 'PSP_CLEARING', feePpm: 35000, settlesImmediately: false });
