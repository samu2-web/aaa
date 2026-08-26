/**
 * @canchaos/adapters — los bordes del sistema.
 *
 * Facturacion y cobros entran por aqui. El dominio no conoce ninguna API fiscal
 * ni ninguna pasarela concreta: solo el contrato.
 */
export * from './invoicing.ts';
export * from './payments.ts';
