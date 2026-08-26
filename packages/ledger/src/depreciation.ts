import { divRound } from '@canchaos/core/money';

/**
 * Cargo de depreciacion de un mes, sin tocar la base.
 *
 * Sin esta resta toda cancha parece rentable, hasta el dia en que hay que
 * cambiar el cesped. La vida util no es universal: lo que en un pais se amortiza
 * en ocho años en otro son diez, por eso vive en el activo y no en el codigo.
 */
export type DepreciableAsset = {
  costMinor: number;
  residualMinor: number;
  lifeMonths: number;
  method: string;
  depreciatedMonths: number;
  unitsTotal?: number | null;
  unitsUsed?: number;
};

export function monthlyCharge(asset: DepreciableAsset, unitsThisMonth = 0): number {
  const depreciable = asset.costMinor - asset.residualMinor;

  if (asset.method === 'units_of_use') {
    // Para el cesped sintetico: se gasta por horas jugadas, no por calendario,
    // y el sistema ya tiene esas horas.
    if (!asset.unitsTotal) return 0;
    const alreadyCharged = divRound(depreciable * (asset.unitsUsed ?? 0), asset.unitsTotal, 'half-up');
    const target = divRound(depreciable * ((asset.unitsUsed ?? 0) + unitsThisMonth), asset.unitsTotal, 'half-up');
    return Math.max(0, Math.min(target - alreadyCharged, depreciable - alreadyCharged));
  }

  if (asset.method === 'declining_balance') {
    const rate = 2_000_000 / asset.lifeMonths; // doble saldo decreciente, en ppm
    const accumulated = Math.round((depreciable * asset.depreciatedMonths) / asset.lifeMonths);
    const book = asset.costMinor - accumulated;
    return Math.max(0, Math.min(divRound(book * rate, 1_000_000, 'half-up'), book - asset.residualMinor));
  }

  if (asset.depreciatedMonths >= asset.lifeMonths) return 0;
  return divRound(depreciable, asset.lifeMonths, 'half-up');
}

/** Depreciacion acumulada de un activo hasta el mes corriente. */
export function accumulatedFor(asset: DepreciableAsset): number {
  const depreciable = asset.costMinor - asset.residualMinor;
  if (asset.method === 'units_of_use' && asset.unitsTotal) {
    return Math.min(depreciable, divRound(depreciable * (asset.unitsUsed ?? 0), asset.unitsTotal, 'half-up'));
  }
  return Math.min(depreciable, divRound(depreciable * asset.depreciatedMonths, asset.lifeMonths, 'half-up'));
}
