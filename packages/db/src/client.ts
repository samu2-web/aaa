import { PrismaClient, Prisma } from '@prisma/client';

/**
 * Cliente de PostgreSQL y, sobre todo, la puerta por la que se entra a los datos
 * de una organizacion.
 */
export const prisma = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export { Prisma };

/**
 * Ejecuta trabajo dentro del contexto de una organizacion.
 *
 * `set_config(..., true)` es SET LOCAL: vive solo hasta el fin de la
 * transaccion. Eso no es un detalle, es la razon de que esto sea correcto: el
 * cliente usa un pool de conexiones, asi que una variable de sesion sin acotar
 * se filtraria a la proxima consulta, que podria ser de otro tenant.
 *
 * Todo acceso a datos de negocio pasa por aqui. Sin org_id declarado, las
 * politicas de RLS no devuelven ni una fila -- que es exactamente lo que tiene
 * que pasar.
 */
export async function withOrg<T>(orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('canchaos.org_id', ${orgId}, true)`;
    return fn(tx);
  }, { timeout: 30_000, maxWait: 10_000 });
}

/** Para migraciones y siembra: corre sin contexto de organizacion. */
export async function asAdmin<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, { timeout: 120_000, maxWait: 10_000 });
}

export async function disconnect(): Promise<void> {
  await prisma.$disconnect();
}
