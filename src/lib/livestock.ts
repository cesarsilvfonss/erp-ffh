import { prisma } from "@/lib/prisma";

export type MinimalSlaughter = {
  id: string;
  status: string;
  isPartial: boolean;
  createdAt?: Date | string;
  details: { itemId: string; weight: number }[];
};

export type MinimalBatchForLivestock = {
  status: string;
  isLiveSale: boolean;
  isHookPurchase: boolean;
  details: { itemId: string; quantity: number; netWeight: number }[];
  closure: { totalValue: number } | null;
  slaughters: MinimalSlaughter[];
  inventoryLots: { itemId: string; initialStock: number; unitCost: number }[];
};

/**
 * Determina si una faena sigue abierta.
 * Incluye compatibilidad con faenas creadas antes de agregar Slaughter.status:
 * si el lote estaba en IN_SLAUGHTER con 1 sola faena y sin lotes de carne valorizados,
 * esa faena se trata como abierta aunque la migración haya puesto CLOSED por defecto.
 */
export function isSlaughterOpen(
  slaughter: { status: string },
  batch: {
    status: string;
    slaughters?: { id: string }[];
    inventoryLots?: { unitCost: number }[];
  }
): boolean {
  if (slaughter.status === "OPEN") return true;
  if (
    batch.status === "IN_SLAUGHTER" &&
    (batch.slaughters?.length ?? 1) === 1 &&
    !(batch.inventoryLots?.some((l) => l.unitCost > 0) ?? false)
  ) {
    return true;
  }
  return false;
}

/**
 * Calcula cuántas cabezas se compraron, cuántas ya fueron faenadas (en faenas cerradas o en curso)
 * y cuántas quedan pendientes por faenar en un lote.
 */
export function getBatchSlaughterProgress(batch: {
  status: string;
  details: { itemId: string; quantity: number; netWeight: number }[];
  slaughters: MinimalSlaughter[];
  inventoryLots?: { unitCost: number }[];
}) {
  const totalBoughtHeads = batch.details.reduce((acc, d) => acc + d.quantity, 0);

  let closedSlaughteredHeads = 0;
  let openSlaughteredHeads = 0;
  let hasOpenSlaughter = false;
  let hasFinalClosedSlaughter = false;

  const boughtHeadsByItem: Record<string, number> = {};
  const boughtWeightByItem: Record<string, number> = {};
  for (const d of batch.details) {
    boughtHeadsByItem[d.itemId] = (boughtHeadsByItem[d.itemId] || 0) + d.quantity;
    boughtWeightByItem[d.itemId] = (boughtWeightByItem[d.itemId] || 0) + d.netWeight;
  }

  const closedHeadsByItem: Record<string, number> = {};
  const allHeadsByItem: Record<string, number> = {};

  for (const s of batch.slaughters) {
    const open = isSlaughterOpen(s, batch);
    const headsInSlaughter = s.details.length * 0.5;

    if (open) {
      hasOpenSlaughter = true;
      openSlaughteredHeads += headsInSlaughter;
    } else {
      closedSlaughteredHeads += headsInSlaughter;
      if (!s.isPartial) {
        hasFinalClosedSlaughter = true;
      }
    }

    for (const d of s.details) {
      allHeadsByItem[d.itemId] = (allHeadsByItem[d.itemId] || 0) + 0.5;
      if (!open) {
        closedHeadsByItem[d.itemId] = (closedHeadsByItem[d.itemId] || 0) + 0.5;
      }
    }
  }

  const totalSlaughteredHeads = closedSlaughteredHeads + openSlaughteredHeads;
  const pendingHeads = Math.max(0, totalBoughtHeads - totalSlaughteredHeads);
  const pendingHeadsAfterClosed = Math.max(0, totalBoughtHeads - closedSlaughteredHeads);

  const isComplete =
    !hasOpenSlaughter &&
    batch.slaughters.length > 0 &&
    (hasFinalClosedSlaughter || (totalBoughtHeads > 0 && closedSlaughteredHeads >= totalBoughtHeads));

  const isPartiallySlaughtered =
    !isComplete && closedSlaughteredHeads > 0 && pendingHeadsAfterClosed > 0;

  return {
    totalBoughtHeads,
    closedSlaughteredHeads,
    openSlaughteredHeads,
    totalSlaughteredHeads,
    pendingHeads,
    pendingHeadsAfterClosed,
    hasOpenSlaughter,
    hasFinalClosedSlaughter,
    isComplete,
    isPartiallySlaughtered,
    boughtHeadsByItem,
    boughtWeightByItem,
    closedHeadsByItem,
    allHeadsByItem,
  };
}

/**
 * Calcula el valor en Guaraníes del ganado en pie pendiente de faena para un lote.
 * - Si el lote está sin faenar o tiene una faena abierta sin carne en cámara: 100% del valor de compra.
 * - Si el lote fue faenado parcialmente: valor de compra menos el costo ya transferido a cámara (initialStock * unitCost).
 * - Si el lote ya terminó su faena (cierre final o 100% faenado), es compra al gancho o venta en pie: 0.
 */
export function computeBatchLiveStockValue(batch: MinimalBatchForLivestock): number {
  if (!batch.closure || batch.isLiveSale || batch.isHookPurchase) {
    return 0;
  }

  const progress = getBatchSlaughterProgress(batch);
  if (progress.isComplete) {
    return 0;
  }

  const costAlreadyInCamera = batch.inventoryLots
    .filter((l) => l.unitCost > 0)
    .reduce((sum, l) => sum + l.initialStock * l.unitCost, 0);

  const remaining = Math.max(0, batch.closure.totalValue - costAlreadyInCamera);
  return remaining < 1 ? 0 : remaining;
}

/**
 * Calcula el Stock en Pie total del negocio en tiempo real.
 * Incluye tanto lotes cerrados sin faenar como el remanente aún en pie de lotes en faena parcial.
 */
export async function calculateLiveStockValue(): Promise<number> {
  const candidateBatches = await prisma.batch.findMany({
    where: {
      closure: { isNot: null },
      isLiveSale: false,
      isHookPurchase: false,
      OR: [
        { slaughters: { none: {} } },
        { status: "IN_SLAUGHTER" },
        { slaughters: { some: { status: "OPEN" } } },
        { slaughters: { some: { isPartial: true } } },
      ],
    },
    include: {
      closure: { select: { totalValue: true } },
      details: { select: { itemId: true, quantity: true, netWeight: true } },
      slaughters: {
        select: {
          id: true,
          status: true,
          isPartial: true,
          details: { select: { itemId: true, weight: true } },
        },
      },
      inventoryLots: {
        select: { itemId: true, initialStock: true, unitCost: true },
      },
    },
  });

  return candidateBatches.reduce((sum, batch) => sum + computeBatchLiveStockValue(batch), 0);
}

export type SlaughterCostAllocationItem = {
  itemId: string;
  carcassWeight: number;
  heads: number;
  allocatedCost: number;
  unitCost: number;
  estimatedLiveWeight: number;
};

export type SlaughterCostAllocationResult = {
  items: SlaughterCostAllocationItem[];
  totalCarcassWeight: number;
  totalEstimatedLiveWeight: number;
  performance: number;
};

/**
 * Calcula de forma exacta y auditable el costo unitario y el rendimiento al cerrar una faena
 * (ya sea completa o parcial).
 *
 * Reglas contables:
 * - En cierre PARCIAL: cada categoría toma la fracción proporcional del costo pendiente
 *   (cabezas faenadas en esta sesión / cabezas pendientes de esa categoría).
 * - En cierre FINAL: cada categoría absorbe el 100% de su costo pendiente (evitando errores de redondeo
 *   o costos huérfanos por mortandad). Si quedara saldo sin asignar de otra categoría que nunca se faenó,
 *   se prorratea por kilos de gancho entre las categorías de esta faena final para que el 100% del costo
 *   de compra entre al inventario.
 */
export function computeSlaughterCostAllocation(params: {
  batchDetails: { itemId: string; quantity: number; netWeight: number }[];
  closurePrices: { itemId: string; liquidWeight: number; pricePerKg: number }[];
  existingMeatLots: { itemId: string; initialStock: number; unitCost: number }[];
  previousClosedDetails: { itemId: string; weight: number }[];
  currentSlaughterDetails: { itemId: string; weight: number }[];
  isPartial: boolean;
}): SlaughterCostAllocationResult {
  const {
    batchDetails,
    closurePrices,
    existingMeatLots,
    previousClosedDetails,
    currentSlaughterDetails,
    isPartial,
  } = params;

  const boughtHeadsByItem: Record<string, number> = {};
  const boughtNetWeightByItem: Record<string, number> = {};
  for (const d of batchDetails) {
    boughtHeadsByItem[d.itemId] = (boughtHeadsByItem[d.itemId] || 0) + d.quantity;
    boughtNetWeightByItem[d.itemId] = (boughtNetWeightByItem[d.itemId] || 0) + d.netWeight;
  }

  const totalPaidByItem: Record<string, number> = {};
  const boughtLiquidWeightByItem: Record<string, number> = {};
  for (const p of closurePrices) {
    totalPaidByItem[p.itemId] = (totalPaidByItem[p.itemId] || 0) + p.liquidWeight * p.pricePerKg;
    boughtLiquidWeightByItem[p.itemId] = (boughtLiquidWeightByItem[p.itemId] || 0) + p.liquidWeight;
  }

  const alreadyAllocatedByItem: Record<string, number> = {};
  for (const lot of existingMeatLots) {
    if (lot.unitCost > 0) {
      alreadyAllocatedByItem[lot.itemId] =
        (alreadyAllocatedByItem[lot.itemId] || 0) + lot.initialStock * lot.unitCost;
    }
  }

  const prevHeadsByItem: Record<string, number> = {};
  for (const d of previousClosedDetails) {
    prevHeadsByItem[d.itemId] = (prevHeadsByItem[d.itemId] || 0) + 0.5;
  }

  const currentWeightByItem: Record<string, number> = {};
  const currentHeadsByItem: Record<string, number> = {};
  for (const d of currentSlaughterDetails) {
    currentWeightByItem[d.itemId] = (currentWeightByItem[d.itemId] || 0) + d.weight;
    currentHeadsByItem[d.itemId] = (currentHeadsByItem[d.itemId] || 0) + 0.5;
  }

  const items: SlaughterCostAllocationItem[] = [];
  const processedItemIds = new Set<string>();

  for (const [itemId, carcassWeight] of Object.entries(currentWeightByItem)) {
    processedItemIds.add(itemId);
    const thisHeads = currentHeadsByItem[itemId] || 0;
    const boughtHeads = boughtHeadsByItem[itemId] || 0;
    const prevHeads = prevHeadsByItem[itemId] || 0;
    const remainingHeadsBeforeThis = Math.max(0, boughtHeads - prevHeads);

    const totalPaid = totalPaidByItem[itemId] || 0;
    const alreadyAllocated = alreadyAllocatedByItem[itemId] || 0;
    const remainingCost = Math.max(0, totalPaid - alreadyAllocated);

    let allocatedCost: number;
    if (!isPartial || remainingHeadsBeforeThis <= 0 || thisHeads >= remainingHeadsBeforeThis) {
      allocatedCost = remainingCost;
    } else {
      allocatedCost = remainingCost * (thisHeads / remainingHeadsBeforeThis);
    }

    // Peso vivo estimado para el rendimiento de esta faena
    const baseLiveWeight = boughtLiquidWeightByItem[itemId] ?? boughtNetWeightByItem[itemId] ?? 0;
    let estimatedLiveWeight = 0;
    if (boughtHeads > 0) {
      if (!isPartial && prevHeads === 0) {
        estimatedLiveWeight = baseLiveWeight;
      } else if (!isPartial) {
        // Cierre final después de parciales: todo el peso vivo restante de esta categoría
        const remainingRatio = Math.max(0, remainingHeadsBeforeThis / boughtHeads);
        estimatedLiveWeight = baseLiveWeight * remainingRatio;
      } else {
        estimatedLiveWeight = baseLiveWeight * (thisHeads / boughtHeads);
      }
    }

    items.push({
      itemId,
      carcassWeight,
      heads: thisHeads,
      allocatedCost,
      unitCost: carcassWeight > 0 ? allocatedCost / carcassWeight : 0,
      estimatedLiveWeight,
    });
  }

  const totalCarcassWeight = items.reduce((sum, i) => sum + i.carcassWeight, 0);

  // En cierre FINAL, si quedó algún saldo de otra categoría que no estuvo en esta faena
  // (ej: 1 animal de otra categoría que murió y nunca se faenó), prorratearlo por kilos de gancho
  // para que el 100% del costo del lote quede correctamente reflejado en inventario.
  if (!isPartial && totalCarcassWeight > 0) {
    let orphanRemainingCost = 0;
    for (const [itemId, totalPaid] of Object.entries(totalPaidByItem)) {
      if (!processedItemIds.has(itemId)) {
        const alreadyAllocated = alreadyAllocatedByItem[itemId] || 0;
        orphanRemainingCost += Math.max(0, totalPaid - alreadyAllocated);
      }
    }

    if (orphanRemainingCost > 1) {
      for (const item of items) {
        const extra = orphanRemainingCost * (item.carcassWeight / totalCarcassWeight);
        item.allocatedCost += extra;
        item.unitCost = item.carcassWeight > 0 ? item.allocatedCost / item.carcassWeight : 0;
      }
    }
  }

  const totalEstimatedLiveWeight = items.reduce((sum, i) => sum + i.estimatedLiveWeight, 0);
  const performance =
    totalEstimatedLiveWeight > 0 ? (totalCarcassWeight / totalEstimatedLiveWeight) * 100 : 0;

  return {
    items,
    totalCarcassWeight,
    totalEstimatedLiveWeight,
    performance,
  };
}

/**
 * Devuelve el número de orden (1-based) de una faena dentro de su lote,
 * ordenado cronológicamente por createdAt ascendente.
 */
export function getSlaughterSequence(
  slaughters: { id: string; createdAt: Date | string }[],
  slaughterId: string
): { index: number; total: number } {
  const sorted = [...slaughters].sort((a, b) => {
    const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
  const pos = sorted.findIndex((s) => s.id === slaughterId);
  return {
    index: pos >= 0 ? pos + 1 : 1,
    total: sorted.length,
  };
}
