/**
 * @canchaos/services — los casos de uso.
 *
 * Es la unica capa que combina el nucleo puro, el libro mayor y PostgreSQL.
 * Todo acceso a datos pasa por withOrg, de modo que Row Level Security siempre
 * este activo: sin contexto de organizacion no se ve ni una fila.
 */
export * from './context.ts';
export * from './tx.ts';
export * from './posting.ts';
export * from './booking.ts';
export * from './reports.ts';
export * from './capacity.ts';
export * from './depreciation.ts';
