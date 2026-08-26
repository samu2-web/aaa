import { PrismaClient } from '@prisma/client';

/**
 * El listado de sedes que puede ver quien entra.
 *
 * Enumerar sedes de varias organizaciones es exactamente lo que Row Level
 * Security prohibe, y hace bien: en produccion la organizacion sale de la
 * sesion autenticada y cada usuario ve solo la suya.
 *
 * Como la autenticacion es trabajo de la Fase 1, esta demo usa una conexion
 * privilegiada SOLO para armar el selector de sedes. Esta aislada aqui, en un
 * archivo, y a proposito: preferimos que el atajo se vea a que se disimule
 * debilitando las politicas.
 *
 * Todo el resto de la aplicacion pasa por withOrg y respeta el aislamiento.
 */
const directoryClient = new PrismaClient({
  datasources: { db: { url: process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL } },
});

export type VenueOption = {
  orgId: string; venueId: string; name: string; org: string;
  regionCode: string; currency: string; locale: string; timezone: string; coaPack: string;
};

export async function listVenues(): Promise<VenueOption[]> {
  const rows = await directoryClient.venue.findMany({
    include: { org: true }, orderBy: { name: 'asc' },
  });
  return rows.map((v) => ({
    orgId: v.orgId, venueId: v.id, name: v.name, org: v.org.name,
    regionCode: v.regionCode, currency: v.currency, locale: v.locale,
    timezone: v.timezone, coaPack: v.org.coaPack,
  }));
}
