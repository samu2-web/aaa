// @ts-check
import { NORMAL_SIDE } from './accounts.js';
import { money } from '../core/money.js';

const TYPE_OF = new Map();

function typeIndex(db, tenantId) {
  const k = tenantId;
  if (!TYPE_OF.has(k)) {
    const rows = db.prepare('SELECT key, code, name, type FROM accounts WHERE tenant_id = ?').all(tenantId);
    TYPE_OF.set(k, new Map(rows.map((r) => [r.key, r])));
  }
  return TYPE_OF.get(k);
}
export const invalidateCache = () => TYPE_OF.clear();

/** Saldos por cuenta hasta una fecha de corte. */
export function trialBalance(db, tenantId, { asOf = Number.MAX_SAFE_INTEGER, costCenter = null } = {}) {
  const idx = typeIndex(db, tenantId);
  const rows = db.prepare(`
    SELECT account_key, account_code,
           SUM(CASE WHEN side = 'debit'  THEN amount_minor ELSE 0 END) AS debit,
           SUM(CASE WHEN side = 'credit' THEN amount_minor ELSE 0 END) AS credit
      FROM journal_lines
     WHERE tenant_id = ? AND occurred_at <= ?
       AND (? IS NULL OR cost_center = ?)
     GROUP BY account_key, account_code
     ORDER BY account_code`).all(tenantId, asOf, costCenter, costCenter);

  return rows.map((r) => {
    const meta = idx.get(r.account_key);
    const type = meta?.type ?? 'asset';
    const signed = NORMAL_SIDE[type] === 'debit' ? r.debit - r.credit : r.credit - r.debit;
    return {
      key: r.account_key, code: r.account_code, name: meta?.name ?? r.account_key,
      type, debit: r.debit, credit: r.credit, balance: signed,
    };
  });
}

const sumOf = (rows, types) => rows.filter((r) => types.includes(r.type)).reduce((a, r) => a + r.balance, 0);

/**
 * Balance general. Devuelve tambien la diferencia, que debe ser exactamente
 * cero: es la prueba de que el motor de asientos no perdio nada por el camino.
 */
export function balanceSheet(db, tenantId, { asOf = Number.MAX_SAFE_INTEGER, currency = 'USD' } = {}) {
  const rows = trialBalance(db, tenantId, { asOf });
  const assets = sumOf(rows, ['asset']) - sumOf(rows, ['contra_asset']);
  const liabilities = sumOf(rows, ['liability']);
  const equityAccounts = sumOf(rows, ['equity']) - sumOf(rows, ['contra_equity']);
  const revenue = sumOf(rows, ['revenue']);
  const expenses = sumOf(rows, ['expense']);
  const result = revenue - expenses;
  const equity = equityAccounts + result;

  return {
    asOf,
    currency,
    assets: {
      total: money(assets, currency),
      lines: rows.filter((r) => r.type === 'asset' || r.type === 'contra_asset')
        .filter((r) => r.balance !== 0)
        .map((r) => ({ ...r, amount: money(r.type === 'contra_asset' ? -r.balance : r.balance, currency) })),
    },
    liabilities: {
      total: money(liabilities, currency),
      lines: rows.filter((r) => r.type === 'liability' && r.balance !== 0)
        .map((r) => ({ ...r, amount: money(r.balance, currency) })),
    },
    equity: {
      total: money(equity, currency),
      result: money(result, currency),
      lines: [
        ...rows.filter((r) => (r.type === 'equity' || r.type === 'contra_equity') && r.balance !== 0)
          .map((r) => ({ ...r, amount: money(r.type === 'contra_equity' ? -r.balance : r.balance, currency) })),
        { key: 'CURRENT_RESULT', code: '—', name: 'Resultado del ejercicio', type: 'equity', amount: money(result, currency) },
      ],
    },
    difference: money(assets - (liabilities + equity), currency),
    balanced: assets - (liabilities + equity) === 0,
  };
}

/** Estado de resultados, opcionalmente de una sola cancha. */
export function incomeStatement(db, tenantId, { from = 0, to = Number.MAX_SAFE_INTEGER, currency = 'USD', costCenter = null } = {}) {
  const idx = typeIndex(db, tenantId);
  const rows = db.prepare(`
    SELECT account_key, account_code,
           SUM(CASE WHEN side = 'debit'  THEN amount_minor ELSE 0 END) AS debit,
           SUM(CASE WHEN side = 'credit' THEN amount_minor ELSE 0 END) AS credit
      FROM journal_lines
     WHERE tenant_id = ? AND occurred_at >= ? AND occurred_at <= ?
       AND (? IS NULL OR cost_center = ?)
     GROUP BY account_key, account_code`).all(tenantId, from, to, costCenter, costCenter);

  const revenue = [], expenses = [];
  for (const r of rows) {
    const meta = idx.get(r.account_key);
    if (!meta) continue;
    if (meta.type === 'revenue') revenue.push({ code: r.account_code, name: meta.name, amount: money(r.credit - r.debit, currency) });
    if (meta.type === 'expense') expenses.push({ code: r.account_code, name: meta.name, amount: money(r.debit - r.credit, currency) });
  }
  const rev = revenue.reduce((a, x) => a + x.amount.amount, 0);
  const exp = expenses.reduce((a, x) => a + x.amount.amount, 0);
  return {
    from, to, currency, costCenter,
    revenue: revenue.filter((x) => x.amount.amount !== 0).sort((a, b) => b.amount.amount - a.amount.amount),
    expenses: expenses.filter((x) => x.amount.amount !== 0).sort((a, b) => b.amount.amount - a.amount.amount),
    totalRevenue: money(rev, currency),
    totalExpenses: money(exp, currency),
    result: money(rev - exp, currency),
  };
}

/** Mayor de una cuenta: el detalle detras de cada saldo. */
export function ledgerOf(db, tenantId, accountKey, { from = 0, to = Number.MAX_SAFE_INTEGER } = {}) {
  return db.prepare(`
    SELECT jl.occurred_at, jl.side, jl.amount_minor, jl.cost_center, je.memo, je.event_type, je.id AS entry_id
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
     WHERE jl.tenant_id = ? AND jl.account_key = ? AND jl.occurred_at BETWEEN ? AND ?
     ORDER BY jl.occurred_at`).all(tenantId, accountKey, from, to);
}
