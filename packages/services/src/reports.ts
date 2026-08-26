import { withOrg, Prisma, type Tx } from '@canchaos/db';
import { money, type Money } from '@canchaos/core';
import { NORMAL_SIDE, type AccountType } from '@canchaos/ledger';
import { run } from './tx.ts';
import type { VenueContext } from './context.ts';

/**
 * Estados financieros, en SQL a mano.
 *
 * Aqui se cruza la frontera que fijamos en el plan: lo transaccional va por
 * Prisma, los reportes contables van en SQL. Un balance es una agregacion con
 * reglas de signo por tipo de cuenta y corte por fecha; expresarlo en un ORM lo
 * vuelve ilegible y lento, y este es el reporte que el dueño mira todos los dias.
 */

type RawRow = { account_key: string; account_code: string; name: string; type: AccountType; debit: bigint; credit: bigint };
export type BalanceRow = { key: string; code: string; name: string; type: AccountType; debit: number; credit: number; balance: number };

const num = (v: bigint | number | null) => (v === null ? 0 : Number(v));

/** Saldos por cuenta hasta una fecha de corte, con el signo natural de cada tipo. */
export async function trialBalance(ctx: VenueContext, opts: { asOf?: number; costCenterId?: string | null } = {}, outerTx?: Tx): Promise<BalanceRow[]> {
  const asOf = BigInt(opts.asOf ?? Number.MAX_SAFE_INTEGER);
  const cc = opts.costCenterId ?? null;
  const rows = await run(ctx, outerTx, (tx) => tx.$queryRaw<RawRow[]>`
    SELECT jl.account_key, jl.account_code, a.name, a.type::text AS type,
           SUM(CASE WHEN jl.side = 'debit'  THEN jl.amount_minor ELSE 0 END) AS debit,
           SUM(CASE WHEN jl.side = 'credit' THEN jl.amount_minor ELSE 0 END) AS credit
      FROM journal_lines jl
      JOIN accounts a ON a.org_id = jl.org_id AND a.key = jl.account_key
     WHERE jl.occurred_at <= ${asOf}
       AND (${cc}::text IS NULL OR jl.cost_center_id = ${cc})
     GROUP BY jl.account_key, jl.account_code, a.name, a.type
     ORDER BY jl.account_code`);

  return rows.map((r) => {
    const debit = num(r.debit), credit = num(r.credit);
    return {
      key: r.account_key, code: r.account_code, name: r.name, type: r.type,
      debit, credit,
      balance: NORMAL_SIDE[r.type] === 'debit' ? debit - credit : credit - debit,
    };
  });
}

const sumOf = (rows: BalanceRow[], types: AccountType[]) =>
  rows.filter((r) => types.includes(r.type)).reduce((a, r) => a + r.balance, 0);

export type BalanceSheet = {
  asOf: number; currency: string;
  assets: { total: Money; lines: (BalanceRow & { amount: Money })[] };
  liabilities: { total: Money; lines: (BalanceRow & { amount: Money })[] };
  equity: { total: Money; result: Money; lines: { key: string; code: string; name: string; amount: Money }[] };
  difference: Money; balanced: boolean;
};

/**
 * Balance general.
 *
 * Devuelve tambien la diferencia, que debe ser exactamente cero. No es adorno:
 * es la prueba de que el motor de asientos no perdio nada por el camino, y el
 * unico numero de este reporte que se mira primero.
 */
export async function balanceSheet(ctx: VenueContext, opts: { asOf?: number } = {}, outerTx?: Tx): Promise<BalanceSheet> {
  const currency = ctx.venue.currency;
  const rows = await trialBalance(ctx, opts, outerTx);

  const assets = sumOf(rows, ['asset']) - sumOf(rows, ['contra_asset']);
  const liabilities = sumOf(rows, ['liability']);
  const equityAccounts = sumOf(rows, ['equity']) - sumOf(rows, ['contra_equity']);
  const result = sumOf(rows, ['revenue']) - sumOf(rows, ['expense']);
  const equity = equityAccounts + result;

  const m = (n: number) => money(n, currency);
  return {
    asOf: opts.asOf ?? Number.MAX_SAFE_INTEGER,
    currency,
    assets: {
      total: m(assets),
      lines: rows.filter((r) => (r.type === 'asset' || r.type === 'contra_asset') && r.balance !== 0)
        .map((r) => ({ ...r, amount: m(r.type === 'contra_asset' ? -r.balance : r.balance) })),
    },
    liabilities: {
      total: m(liabilities),
      lines: rows.filter((r) => r.type === 'liability' && r.balance !== 0).map((r) => ({ ...r, amount: m(r.balance) })),
    },
    equity: {
      total: m(equity), result: m(result),
      lines: [
        ...rows.filter((r) => (r.type === 'equity' || r.type === 'contra_equity') && r.balance !== 0)
          .map((r) => ({ key: r.key, code: r.code, name: r.name, amount: m(r.type === 'contra_equity' ? -r.balance : r.balance) })),
        { key: 'CURRENT_RESULT', code: '—', name: 'Resultado del ejercicio', amount: m(result) },
      ],
    },
    difference: m(assets - (liabilities + equity)),
    balanced: assets - (liabilities + equity) === 0,
  };
}

export type IncomeStatement = {
  from: number; to: number; currency: string; costCenterId: string | null;
  revenue: { code: string; name: string; amount: Money }[];
  expenses: { code: string; name: string; amount: Money }[];
  totalRevenue: Money; totalExpenses: Money; result: Money;
};

/** Estado de resultados, opcionalmente de una sola cancha. */
export async function incomeStatement(ctx: VenueContext, opts: { from?: number; to?: number; costCenterId?: string | null } = {}, outerTx?: Tx): Promise<IncomeStatement> {
  const currency = ctx.venue.currency;
  const from = BigInt(opts.from ?? 0);
  const to = BigInt(opts.to ?? Number.MAX_SAFE_INTEGER);
  const cc = opts.costCenterId ?? null;

  const rows = await run(ctx, outerTx, (tx) => tx.$queryRaw<RawRow[]>`
    SELECT jl.account_key, jl.account_code, a.name, a.type::text AS type,
           SUM(CASE WHEN jl.side = 'debit'  THEN jl.amount_minor ELSE 0 END) AS debit,
           SUM(CASE WHEN jl.side = 'credit' THEN jl.amount_minor ELSE 0 END) AS credit
      FROM journal_lines jl
      JOIN accounts a ON a.org_id = jl.org_id AND a.key = jl.account_key
     WHERE jl.occurred_at >= ${from} AND jl.occurred_at <= ${to}
       AND a.type IN ('revenue', 'expense')
       AND (${cc}::text IS NULL OR jl.cost_center_id = ${cc})
     GROUP BY jl.account_key, jl.account_code, a.name, a.type`);

  const m = (n: number) => money(n, currency);
  const revenue = rows.filter((r) => r.type === 'revenue')
    .map((r) => ({ code: r.account_code, name: r.name, amount: m(num(r.credit) - num(r.debit)) }))
    .filter((x) => x.amount.amount !== 0).sort((a, b) => b.amount.amount - a.amount.amount);
  const expenses = rows.filter((r) => r.type === 'expense')
    .map((r) => ({ code: r.account_code, name: r.name, amount: m(num(r.debit) - num(r.credit)) }))
    .filter((x) => x.amount.amount !== 0).sort((a, b) => b.amount.amount - a.amount.amount);

  const rev = revenue.reduce((a, x) => a + x.amount.amount, 0);
  const exp = expenses.reduce((a, x) => a + x.amount.amount, 0);
  return {
    from: Number(from), to: opts.to ?? Number.MAX_SAFE_INTEGER, currency, costCenterId: cc,
    revenue, expenses, totalRevenue: m(rev), totalExpenses: m(exp), result: m(rev - exp),
  };
}

/** Mayor de una cuenta: el detalle detras de cada saldo. */
export async function ledgerOf(ctx: VenueContext, accountKey: string, opts: { from?: number; to?: number } = {}, outerTx?: Tx) {
  const from = BigInt(opts.from ?? 0);
  const to = BigInt(opts.to ?? Number.MAX_SAFE_INTEGER);
  return run(ctx, outerTx, (tx) => tx.$queryRaw<{
    occurred_at: bigint; side: string; amount_minor: bigint; cost_center_id: string | null;
    memo: string; event_type: string; entry_id: string;
  }[]>`
    SELECT jl.occurred_at, jl.side::text AS side, jl.amount_minor, jl.cost_center_id,
           je.memo, je.event_type, je.id AS entry_id
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
     WHERE jl.account_key = ${accountKey}
       AND jl.occurred_at BETWEEN ${from} AND ${to}
     ORDER BY jl.occurred_at`);
}
