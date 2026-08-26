/**
 * @canchaos/ledger — partida doble, sin base de datos.
 *
 * Construye asientos, los valida y calcula la depreciacion. Persistir y leer es
 * problema de @canchaos/services; por eso la regla mas delicada del sistema se
 * prueba sin levantar PostgreSQL.
 */
export * from './accounts.ts';
export * from './posting.ts';
export * from './depreciation.ts';
