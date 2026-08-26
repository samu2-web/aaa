'use server';

import { revalidatePath } from 'next/cache';
import { venueContext, createBooking, takePayment, markPlayed, markNoShow, cancelBooking, SlotTakenError } from '@canchaos/services';

/**
 * Acciones de servidor.
 *
 * La recepcion no habla con una API: llama a estas funciones, que corren en el
 * servidor con el contexto de la organizacion y por lo tanto bajo RLS.
 */
type Result = { ok: true } | { ok: false; error: string };

async function ctxOf(orgId: string, venueId: string) {
  return venueContext(orgId, venueId);
}

export async function bookAction(form: FormData): Promise<Result> {
  const orgId = String(form.get('orgId'));
  const venueId = String(form.get('venueId'));
  const ctx = await ctxOf(orgId, venueId);
  try {
    const b = await createBooking(ctx, {
      courtId: String(form.get('courtId')),
      startUtc: Number(form.get('startUtc')),
      slotCount: 1,
    });
    const share = Number(form.get('payShare') ?? 0);
    if (share > 0) {
      const amount = Math.round((b.gross.amount * share) / 100);
      await takePayment(ctx, b.id, {
        amountMinor: amount,
        accountKey: String(form.get('accountKey') ?? 'CASH'),
        methodId: String(form.get('methodId') ?? 'cash'),
      });
    }
    revalidatePath('/');
    return { ok: true };
  } catch (e) {
    if (e instanceof SlotTakenError) return { ok: false, error: e.message };
    return { ok: false, error: e instanceof Error ? e.message : 'error' };
  }
}

export async function playedAction(form: FormData): Promise<Result> {
  const ctx = await ctxOf(String(form.get('orgId')), String(form.get('venueId')));
  await markPlayed(ctx, String(form.get('bookingId')));
  revalidatePath('/');
  return { ok: true };
}

export async function noShowAction(form: FormData): Promise<Result> {
  const ctx = await ctxOf(String(form.get('orgId')), String(form.get('venueId')));
  await markNoShow(ctx, String(form.get('bookingId')));
  revalidatePath('/');
  return { ok: true };
}

export async function cancelAction(form: FormData): Promise<Result> {
  const ctx = await ctxOf(String(form.get('orgId')), String(form.get('venueId')));
  await cancelBooking(ctx, String(form.get('bookingId')), { refund: true });
  revalidatePath('/');
  return { ok: true };
}
