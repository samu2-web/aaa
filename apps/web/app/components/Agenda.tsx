'use client';

import { useState, useTransition } from 'react';
import { bookAction, playedAction, noShowAction, cancelAction } from '../actions.ts';

export type SlotView = {
  startUtc: number; label: string; status: string;
  bookingId?: string; customer?: string | null;
  price: string; net?: string; tax?: string; paid?: string;
};
export type CourtView = { id: string; name: string; sport: string; slotMinutes: number; slots: SlotView[] };

export default function Agenda({ courts, orgId, venueId, t }: {
  courts: CourtView[]; orgId: string; venueId: string; t: Record<string, string>;
}) {
  const [open, setOpen] = useState<{ court: CourtView; slot: SlotView } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (action: (f: FormData) => Promise<{ ok: boolean; error?: string }>, extra: Record<string, string>) => {
    const f = new FormData();
    f.set('orgId', orgId);
    f.set('venueId', venueId);
    for (const [k, v] of Object.entries(extra)) f.set(k, v);
    start(async () => {
      const r = await action(f);
      if (!r.ok) setError(r.error ?? 'error');
      else { setError(null); setOpen(null); }
    });
  };

  return (
    <>
      {error && <div className="err">{error}</div>}
      <div className="grid">
        <table><tbody>
          {courts.map((c) => (
            <tr key={c.id}>
              <td className="courtname">{c.name}<br /><span className="muted">{c.sport} · {c.slotMinutes}′</span></td>
              <td>
                <div className="slotrow">
                  {c.slots.map((s) => (
                    <button key={s.startUtc} className={`slot ${s.status}`} disabled={pending}
                            onClick={() => { setError(null); setOpen({ court: c, slot: s }); }}>
                      <span className="t">{s.label}</span><br />
                      <span className="p">{s.status === 'free' ? s.price : (t[`booking.${s.status}`] ?? s.status)}</span>
                    </button>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody></table>
      </div>

      {open && (
        <dialog open className="modal">
          <div className="modal-inner">
            <h3>{open.court.name} · {open.slot.label}</h3>
            {open.slot.status === 'free' ? (
              <>
                <div className="row"><span>{t['label.price']}</span><b>{open.slot.price}</b></div>
                {open.slot.net && <div className="row"><span>{t['money.net']}</span><b>{open.slot.net}</b></div>}
                {open.slot.tax && <div className="row"><span>{t['money.tax']}</span><b>{open.slot.tax}</b></div>}
                <menu>
                  <button className="act ghost" onClick={() => setOpen(null)}>{t['action.cancel']}</button>
                  <button className="act ghost" disabled={pending}
                          onClick={() => send(bookAction, { courtId: open.court.id, startUtc: String(open.slot.startUtc), payShare: '0' })}>
                    {t['booking.new']}
                  </button>
                  <button className="act" disabled={pending}
                          onClick={() => send(bookAction, { courtId: open.court.id, startUtc: String(open.slot.startUtc), payShare: '100', accountKey: 'CASH' })}>
                    {t['booking.new']} + {t['action.pay']}
                  </button>
                </menu>
              </>
            ) : (
              <>
                <div className="row"><span>{t['label.customer']}</span><b>{open.slot.customer || '—'}</b></div>
                <div className="row"><span>{t['money.gross']}</span><b>{open.slot.price}</b></div>
                <div className="row"><span>{t['action.pay']}</span><b>{open.slot.paid}</b></div>
                <menu>
                  <button className="act ghost" onClick={() => setOpen(null)}>{t['action.cancel']}</button>
                  <button className="act warn" disabled={pending}
                          onClick={() => send(cancelAction, { bookingId: open.slot.bookingId! })}>
                    {t['booking.cancelled']}
                  </button>
                  <button className="act warn" disabled={pending}
                          onClick={() => send(noShowAction, { bookingId: open.slot.bookingId! })}>
                    {t['booking.noshow']}
                  </button>
                  <button className="act" disabled={pending}
                          onClick={() => send(playedAction, { bookingId: open.slot.bookingId! })}>
                    {t['action.play']}
                  </button>
                </menu>
              </>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
