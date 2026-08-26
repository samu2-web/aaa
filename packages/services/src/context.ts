import { withOrg, type Tx } from '@canchaos/db';
import { region, type RegionPack } from '@canchaos/core';
import { chartFor, type Chart } from '@canchaos/ledger';
import type { PostingRule } from '@canchaos/ledger';

/**
 * Todo lo que hace falta para operar una sede: su pais, su plan de cuentas y
 * sus reglas de asiento. Se arma una vez y se reusa.
 */
export type VenueContext = {
  orgId: string;
  venueId: string;
  venue: { id: string; name: string; timezone: string; locale: string; currency: string; openTime: string; closeTime: string; regionCode: string };
  region: RegionPack;
  chart: Chart;
  rules: Map<string, PostingRule>;
  fiscalStartMonth: number;
  /** Que plantilla de plan de cuentas usa la organizacion: 'ar', 'es', 'us', 'generic'. */
  coaPack: string;
};

const cache = new Map<string, VenueContext>();

/**
 * Arma el contexto de una sede.
 *
 * La organizacion se recibe, no se deduce. Podria parecer mas comodo pasar solo
 * el id de la sede y averiguar de quien es, pero esa consulta -- "¿de que
 * organizacion es esta sede?" -- es justo la que RLS tiene que impedir: sin
 * contexto declarado no se ve ni una fila. En produccion la organizacion sale de
 * la sesion autenticada; aqui la trae quien llama.
 */
export async function venueContext(orgId: string, venueId: string, { refresh = false } = {}): Promise<VenueContext> {
  const cacheKey = `${orgId}:${venueId}`;
  if (!refresh && cache.has(cacheKey)) return cache.get(cacheKey)!;

  const loaded = await withOrg(orgId, async (tx) => {
    const venue = await tx.venue.findUnique({ where: { id: venueId }, include: { org: true } });
    if (!venue) throw new Error(`No existe la sede ${venueId} en la organizacion ${orgId}`);

    // Las reglas se leen de la tabla, no de un archivo: cambiar como se
    // contabiliza un evento no deberia requerir un despliegue.
    const rules = await tx.postingRule.findMany({
      where: { active: true },
      orderBy: { orgId: 'desc' }, // la regla propia de la organizacion gana sobre la de fabrica
    });
    return { venue, rules };
  });
  const { venue, rules: rows } = loaded;
  const rules = new Map<string, PostingRule>();
  for (const r of rows) {
    if (!rules.has(r.eventType)) {
      rules.set(r.eventType, { eventType: r.eventType, memo: r.memo, legs: r.legs as PostingRule['legs'] });
    }
  }

  const ctx: VenueContext = {
    orgId: venue.orgId,
    venueId: venue.id,
    venue: {
      id: venue.id, name: venue.name, timezone: venue.timezone, locale: venue.locale,
      currency: venue.currency, openTime: venue.openTime, closeTime: venue.closeTime,
      regionCode: venue.regionCode,
    },
    region: region(venue.regionCode),
    chart: chartFor(venue.org.coaPack),
    coaPack: venue.org.coaPack,
    rules,
    fiscalStartMonth: venue.org.fiscalStartMonth,
  };
  cache.set(cacheKey, ctx);
  return ctx;
}

export const clearContextCache = (): void => cache.clear();
