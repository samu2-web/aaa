import { randomUUID } from 'node:crypto';
import type { Tx } from '@canchaos/db';
import { toBig, toMinor } from '@canchaos/db';
import { buildEntry, type Payload } from '@canchaos/ledger';
import { fiscalYearOf, wallOf } from '@canchaos/core';
import type { VenueContext } from './context.ts';

export type PostResult = { status: 'posted' | 'duplicate'; entryId: string };

/**
 * Persiste el asiento de un evento.
 *
 * Idempotente por (org, eventKey): el mismo evento nunca escribe dos veces, asi
 * un reintento de red -- o un webhook de Mercado Pago, que reintenta por
 * diseño -- no duplica la contabilidad.
 */
export async function post(tx: Tx, ctx: VenueContext, args: {
  eventType: string;
  eventKey: string;
  payload: Payload;
  occurredAt: number;
  venueId?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
}): Promise<PostResult> {
  const existing = await tx.journalEntry.findUnique({
    where: { orgId_eventKey: { orgId: ctx.orgId, eventKey: args.eventKey } },
    select: { id: true },
  });
  if (existing) return { status: 'duplicate', entryId: existing.id };

  const rule = ctx.rules.get(args.eventType);
  if (!rule) throw new Error(`No hay regla de asiento para el evento ${args.eventType}`);

  const entry = buildEntry(rule, args.payload, ctx.chart);
  const entryId = randomUUID();
  const fy = fiscalYearOf(wallOf(args.occurredAt, ctx.venue.timezone), ctx.fiscalStartMonth).label;

  await tx.journalEntry.create({
    data: {
      id: entryId,
      orgId: ctx.orgId,
      venueId: args.venueId === undefined ? ctx.venueId : args.venueId,
      occurredAt: toBig(args.occurredAt),
      fiscalYear: fy,
      currency: ctx.venue.currency,
      eventType: args.eventType,
      eventKey: args.eventKey,
      sourceType: args.sourceType ?? null,
      sourceId: args.sourceId ?? null,
      memo: entry.memo,
    },
  });

  await tx.journalLine.createMany({
    data: entry.lines.map((l) => ({
      id: randomUUID(),
      entryId,
      orgId: ctx.orgId,
      accountKey: l.accountKey,
      accountCode: l.accountCode,
      side: l.side,
      amountMinor: toBig(l.amount),
      costCenterId: l.costCenterId,
      occurredAt: toBig(args.occurredAt),
    })),
  });

  return { status: 'posted', entryId };
}

/**
 * Corrige un asiento con su inverso.
 *
 * Nunca se edita ni se borra: la base lo impide con un disparador, y aunque no
 * lo impidiera, una historia contable que se puede reescribir no es auditable.
 */
export async function reverse(tx: Tx, ctx: VenueContext, entryId: string, opts: { reason: string; occurredAt: number }): Promise<string> {
  const e = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { lines: true } });
  if (!e) throw new Error(`No existe el asiento ${entryId}`);

  const newId = randomUUID();
  await tx.journalEntry.create({
    data: {
      id: newId, orgId: e.orgId, venueId: e.venueId,
      occurredAt: toBig(opts.occurredAt), fiscalYear: e.fiscalYear, currency: e.currency,
      eventType: `${e.eventType}.reversal`, eventKey: `reversal:${entryId}`,
      sourceType: e.sourceType, sourceId: e.sourceId,
      memo: `Contra-asiento: ${opts.reason}`, reversesId: entryId,
    },
  });
  await tx.journalLine.createMany({
    data: e.lines.map((l) => ({
      id: randomUUID(), entryId: newId, orgId: l.orgId,
      accountKey: l.accountKey, accountCode: l.accountCode,
      side: l.side === 'debit' ? ('credit' as const) : ('debit' as const),
      amountMinor: l.amountMinor, costCenterId: l.costCenterId,
      occurredAt: toBig(opts.occurredAt),
    })),
  });
  return newId;
}
