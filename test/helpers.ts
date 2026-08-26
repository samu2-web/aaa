import { randomUUID } from 'node:crypto';
import { withOrg, toBig, type Tx } from '@canchaos/db';
import { region, fromMajor, wallToUtc } from '@canchaos/core';
import { chartFor, defaultRules } from '@canchaos/ledger';
import { venueContext, type VenueContext } from '@canchaos/services';

const id = () => randomUUID();

export type Club = {
  orgId: string; venueId: string; courtIds: string[]; customerId: string;
  ctx: VenueContext; region: ReturnType<typeof region>;
};

/**
 * Un club de prueba en el pais que se pida, listo para operar.
 *
 * Cada club nace con su propia organizacion, de modo que las pruebas no se
 * pisan entre si aunque corran en paralelo contra la misma base -- y de paso
 * cada una ejercita el aislamiento.
 */
export async function club(countryCode: string, opts: {
  priceMajor?: number; slotMinutes?: number; courts?: number; withChildren?: boolean;
} = {}): Promise<Club> {
  const { priceMajor = 100, slotMinutes = 60, courts = 2, withChildren = false } = opts;
  const reg = region(countryCode);
  const chart = chartFor(reg.coa);
  const orgId = id(), venueId = id(), customerId = id();
  const courtIds: string[] = [];

  await withOrg(orgId, async (tx: Tx) => {
    await tx.organization.create({
      data: { id: orgId, name: `Club ${countryCode}`, regionCode: countryCode,
              coaPack: reg.coa, baseCurrency: reg.currency, fiscalStartMonth: reg.fiscalYearStartMonth },
    });
    await tx.venue.create({
      data: { id: venueId, orgId, name: `Sede ${countryCode}`, regionCode: countryCode,
              timezone: reg.timezone, locale: reg.locales[0], currency: reg.currency,
              openTime: '08:00', closeTime: '23:00' },
    });
    await tx.account.createMany({
      data: Object.values(chart).map((a) => ({ orgId, key: a.key, code: a.code, name: a.name, type: a.type })),
    });
    await tx.postingRule.createMany({
      data: defaultRules().map((r) => ({ id: id(), orgId, eventType: r.eventType, memo: r.memo, legs: r.legs as object })),
    });

    const price = toBig(fromMajor(priceMajor, reg.currency).amount);
    for (let i = 0; i < courts; i++) {
      const cid = id();
      courtIds.push(cid);
      await tx.court.create({
        data: { id: cid, orgId, venueId, name: `Cancha ${i + 1}`, sport: 'padel', slotMinutes },
      });
      await tx.priceRule.create({
        data: { id: id(), orgId, courtId: cid, weekday: 0, startMin: 0, endMin: 1440, priceMinor: price, label: 'unica' },
      });
    }

    // Una cancha grande que contiene a las dos primeras: el caso del futbol 11.
    if (withChildren) {
      const big = id();
      await tx.court.create({
        data: { id: big, orgId, venueId, name: 'Cancha grande', sport: 'futbol11', slotMinutes },
      });
      await tx.priceRule.create({
        data: { id: id(), orgId, courtId: big, weekday: 0, startMin: 0, endMin: 1440, priceMinor: price, label: 'unica' },
      });
      await tx.court.updateMany({ where: { id: { in: courtIds } }, data: { parentCourtId: big } });
      courtIds.push(big);
    }

    await tx.customer.create({ data: { id: customerId, orgId, name: 'Cliente Demo', locale: reg.locales[0] } });
  });

  const ctx = await venueContext(orgId, venueId, { refresh: true });
  return { orgId, venueId, courtIds, customerId, ctx, region: reg };
}

/** Saldo de una cuenta semantica, con su signo natural. */
export async function balanceOf(orgId: string, key: string): Promise<{ debit: number; credit: number }> {
  const rows = await withOrg(orgId, (tx) => tx.$queryRaw<{ d: bigint | null; c: bigint | null }[]>`
    SELECT SUM(CASE WHEN side = 'debit'  THEN amount_minor ELSE 0 END) AS d,
           SUM(CASE WHEN side = 'credit' THEN amount_minor ELSE 0 END) AS c
      FROM journal_lines WHERE account_key = ${key}`);
  return { debit: Number(rows[0]?.d ?? 0), credit: Number(rows[0]?.c ?? 0) };
}

/** Un sabado a las 20:00 hora local: el turno mas caro de la semana. */
export const SAT_20H = (tz: string): number => wallToUtc({ y: 2026, m: 5, d: 16, h: 20, mi: 0 }, tz);
