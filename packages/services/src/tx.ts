import { withOrg, type Tx } from '@canchaos/db';
import type { VenueContext } from './context.ts';

/**
 * Corre el trabajo en la transaccion que le pasen, o abre una propia.
 *
 * Cada servicio abre su transaccion por defecto, que es lo correcto para una
 * llamada suelta desde la interfaz. Pero cuando hay que encadenar operaciones
 * -- crear la reserva, cobrar la seña y marcarla jugada como un solo acto -- la
 * transaccion viene de afuera y todo se confirma o se deshace junto.
 */
export function run<T>(ctx: VenueContext, tx: Tx | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return tx ? fn(tx) : withOrg(ctx.orgId, fn);
}
