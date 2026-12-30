import { prisma } from "@/lib/prisma";
import { getOpenPeriod } from "@/lib/closure";
import { startOfDayPY, endOfDayPY, todayPY, formatDatePY } from "@/lib/dates";
import { getBatchSlaughterProgress, isSlaughterOpen } from "@/lib/livestock";

export type PriceSegmentInfo = {
  weightKg: number;
  pricePerKg: number;
  subtotalGs: number;
};

export type ExpensePopupItem = {
  id: string;
  dateLabel: string;
  categoryName: string;
  providerName: string;
  description: string;
  fullAmountGs: number;
  allocatedAmountGs: number;
};

export type DirectSalePopupItem = {
  id: string;
  dateLabel: string;
  invoiceNumber: string;
  clientName: string;
  itemName: string;
  quantityKg: number;
  unitPriceGs: number;
  totalGs: number;
};

export type MenudenciaSalePopupItem = {
  id: string;
  dateLabel: string;
  invoiceNumber: string;
  clientName: string;
  quantityUn: number;
  unitPriceGs: number;
  fullTotalGs: number;
  allocatedTotalGs: number;
};

export type PurchasesReportRow = {
  rowKey: string;
  batchId: string;
  batchNumber: number;
  batchRowIndex: number;
  batchCategoryCount: number;
  batchStatus: string;
  isLiveSale: boolean;
  isHookPurchase: boolean;
  providerId: string;
  providerName: string;
  purchaseDateLabel: string;
  slaughterDateLabel: string;
  slaughterSubLabel: string | null;
  itemId: string;
  categoryName: string;
  boughtHeads: number;
  purchaseWeightKg: number;
  slaughterWeightKg: number;
  hasSlaughterWeight: boolean;
  yieldPercent: number | null;
  purchasePricePerKg: number;
  priceSegments: PriceSegmentInfo[];
  purchaseAmountGs: number;
  isProportional: boolean;
  shareRatio: number; // 0..1
  sharePercent: number; // 0..100
  proportionBasis: "MONTO DE COMPRA" | "PESO DE COMPRA" | "PARTES IGUALES";
  batchTotalPurchaseGs: number;
  batchTotalExpensesGs: number;
  linkedExpensesGs: number;
  expensesPopupItems: ExpensePopupItem[];
  directSalesGs: number;
  directSoldKg: number;
  directSalesPopupItems: DirectSalePopupItem[];
  batchMenudenciasSalesGs: number;
  allocatedMenudenciasSalesGs: number;
  menudenciasPopupItems: MenudenciaSalePopupItem[];
  totalSalesGs: number;
  cameraStockKg: number;
  cameraStockCostGs: number;
  liveStockPendingHeads: number;
  liveStockCostGs: number;
  remainingStockCostGs: number;
  profitabilityGs: number;
  profitabilityPercent: number;
  utCompraPercent: number;
};

export type PurchasesReportTotals = {
  batchCount: number;
  rowCount: number;
  totalPurchaseWeightKg: number;
  totalSlaughterWeightKg: number;
  effectiveSlaughteredLiveWeightKg: number;
  globalYieldPercent: number | null;
  totalPurchaseAmountGs: number;
  totalExpensesGs: number;
  totalSalesGs: number;
  totalRemainingStockCostGs: number;
  totalProfitabilityGs: number;
  globalProfitabilityPercent: number;
  globalUtCompraPercent: number;
};

export type PurchasesReportResult = {
  from: string;
  to: string;
  openPeriodStartYmd: string;
  todayYmd: string;
  rows: PurchasesReportRow[];
  totals: PurchasesReportTotals;
  providers: { id: string; legalName: string }[];
  categories: string[];
};

const isYmd = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function getPurchasesReportData(params?: {
  from?: string;
  to?: string;
  providerId?: string;
  category?: string;
}): Promise<PurchasesReportResult> {
  const openPeriod = await getOpenPeriod();
  const today = todayPY();

  let from = isYmd(params?.from) ? params!.from! : openPeriod.startYmd;
  let to = isYmd(params?.to) ? params!.to! : today;
  if (from > to) [from, to] = [to, from];

  const startDate = startOfDayPY(from);
  const endDate = endOfDayPY(to);

  // Regla acordada:
  // - Si el lote tiene faena(s), filtra por la fecha de faena dentro del rango [startDate, endDate].
  // - Si el lote aún NO tiene faena (está en pie o fue venta en pie), usa su fecha de compra como respaldo.
  const batches = await prisma.batch.findMany({
    where: {
      OR: [
        {
          slaughters: {
            some: {
              date: { gte: startDate, lte: endDate },
            },
          },
        },
        {
          slaughters: { none: {} },
          date: { gte: startDate, lte: endDate },
        },
      ],
    },
    include: {
      provider: true,
      details: { include: { item: true } },
      closure: {
        include: {
          prices: { include: { item: true } },
        },
      },
      slaughters: {
        orderBy: { date: "asc" },
        include: {
          details: { include: { item: true } },
        },
      },
      expenses: {
        orderBy: { date: "asc" },
        include: {
          category: true,
          provider: true,
        },
      },
      inventoryLots: {
        include: {
          item: true,
          saleDetails: {
            where: {
              sale: { status: { not: "CANCELLED" } },
            },
            include: {
              sale: {
                include: { client: true },
              },
            },
          },
        },
      },
    },
    orderBy: { batchNumber: "asc" },
  });

  const allRows: PurchasesReportRow[] = [];
  const providerMap = new Map<string, string>();
  const categorySet = new Set<string>();

  for (const batch of batches) {
    providerMap.set(batch.providerId, batch.provider.legalName);

    const progress = getBatchSlaughterProgress(batch);

    // Determinar etiqueta de Fecha de Faena del lote
    let slaughterDateLabel = "SIN FAENAR";
    let slaughterSubLabel: string | null = null;

    if (batch.isLiveSale && batch.slaughters.length === 0) {
      slaughterDateLabel = "VENTA EN PIE";
    } else if (batch.slaughters.length === 1) {
      const s = batch.slaughters[0];
      slaughterDateLabel = formatDatePY(s.date);
      if (isSlaughterOpen(s, batch)) {
        slaughterSubLabel = "EN PROCESO";
      } else if (progress.isPartiallySlaughtered) {
        slaughterSubLabel = `PARCIAL (${progress.closedSlaughteredHeads}/${progress.totalBoughtHeads} CBZ)`;
      } else if (batch.isHookPurchase) {
        slaughterSubLabel = "COMPRA AL GANCHO";
      }
    } else if (batch.slaughters.length > 1) {
      const firstStr = formatDatePY(batch.slaughters[0].date);
      const lastStr = formatDatePY(batch.slaughters[batch.slaughters.length - 1].date);
      slaughterDateLabel = firstStr === lastStr ? firstStr : `${firstStr} - ${lastStr}`;
      slaughterSubLabel = progress.isPartiallySlaughtered
        ? `${batch.slaughters.length} FAENAS (PARCIAL)`
        : `${batch.slaughters.length} FAENAS`;
    }

    // Recolectar todas las categorías de hacienda/carne (excluyendo MENUDENCIA-LOTE)
    const itemMetaMap = new Map<string, { itemId: string; name: string }>();
    const registerItem = (item?: { id: string; code: string; name: string } | null) => {
      if (!item || item.code === "MENUDENCIA-LOTE") return;
      if (!itemMetaMap.has(item.id)) {
        itemMetaMap.set(item.id, { itemId: item.id, name: item.name });
      }
    };

    batch.closure?.prices.forEach((p) => registerItem(p.item));
    batch.details.forEach((d) => registerItem(d.item));
    batch.slaughters.forEach((s) => s.details.forEach((d) => registerItem(d.item)));
    batch.inventoryLots.forEach((l) => registerItem(l.item));

    // Si es un lote recién abierto sin detalles aún, saltar o mostrar fila genérica
    if (itemMetaMap.size === 0) {
      continue;
    }

    // Datos de menudencias vendidas a nivel lote
    const rawMenudenciaSales: Omit<MenudenciaSalePopupItem, "allocatedTotalGs">[] = [];
    for (const lot of batch.inventoryLots) {
      if (lot.item.code !== "MENUDENCIA-LOTE") continue;
      for (const sd of lot.saleDetails) {
        rawMenudenciaSales.push({
          id: sd.id,
          dateLabel: formatDatePY(sd.sale.date),
          invoiceNumber: sd.sale.invoiceNumber || "S/N",
          clientName: sd.sale.client.legalName,
          quantityUn: sd.quantityKg,
          unitPriceGs: sd.salePrice,
          fullTotalGs: sd.quantityKg * sd.salePrice,
        });
      }
    }
    const batchMenudenciasSalesGs = rawMenudenciaSales.reduce(
      (sum, m) => sum + m.fullTotalGs,
      0
    );

    const batchTotalExpensesGs = batch.expenses.reduce((sum, e) => sum + e.amount, 0);

    // Precalcular métricas base por categoría antes de prorratear
    const catDrafts = Array.from(itemMetaMap.values()).map((meta) => {
      const { itemId, name: categoryName } = meta;
      categorySet.add(categoryName);

      const pricesForItem = (batch.closure?.prices || []).filter((p) => p.itemId === itemId);
      const detailsForItem = batch.details.filter((d) => d.itemId === itemId);

      const boughtHeads = detailsForItem.reduce((s, d) => s + d.quantity, 0);

      let purchaseWeightKg = 0;
      let purchaseAmountGs = 0;
      const priceSegments: PriceSegmentInfo[] = [];

      if (pricesForItem.length > 0) {
        for (const p of pricesForItem) {
          const sub = p.liquidWeight * p.pricePerKg;
          purchaseWeightKg += p.liquidWeight;
          purchaseAmountGs += sub;
          priceSegments.push({
            weightKg: p.liquidWeight,
            pricePerKg: p.pricePerKg,
            subtotalGs: sub,
          });
        }
      } else {
        purchaseWeightKg = detailsForItem.reduce((s, d) => s + d.netWeight, 0);
        purchaseAmountGs = 0;
      }

      const purchasePricePerKg =
        purchaseWeightKg > 0 ? purchaseAmountGs / purchaseWeightKg : 0;

      // Faena acumulada de esta categoría
      let slaughterWeightKg = 0;
      let slaughteredHeads = 0;
      let closedSlaughteredHeads = 0;
      for (const s of batch.slaughters) {
        const open = isSlaughterOpen(s, batch);
        for (const d of s.details) {
          if (d.itemId === itemId) {
            slaughterWeightKg += d.weight;
            slaughteredHeads += 0.5;
            if (!open) closedSlaughteredHeads += 0.5;
          }
        }
      }
      slaughterWeightKg = Math.round(slaughterWeightKg * 100) / 100;
      const hasSlaughterWeight = slaughterWeightKg > 0;

      // Rendimiento % (ajustado por cabezas faenadas cuando hay faena parcial)
      let yieldPercent: number | null = null;
      let effectiveLiveWeightForYield = 0;
      if (batch.isHookPurchase && hasSlaughterWeight) {
        yieldPercent = 100;
        effectiveLiveWeightForYield = slaughterWeightKg;
      } else if (hasSlaughterWeight && purchaseWeightKg > 0) {
        effectiveLiveWeightForYield =
          progress.isComplete || boughtHeads <= 0
            ? purchaseWeightKg
            : purchaseWeightKg * Math.min(1, slaughteredHeads / boughtHeads);
        if (effectiveLiveWeightForYield > 0) {
          yieldPercent = (slaughterWeightKg / effectiveLiveWeightForYield) * 100;
        }
      }

      // Ventas directas y stock en cámara de esta categoría
      const lotsForCat = batch.inventoryLots.filter((l) => l.itemId === itemId);
      let cameraStockKg = 0;
      let cameraStockCostGs = 0;
      let costAlreadyInCameraGs = 0;
      const directSalesPopupItems: DirectSalePopupItem[] = [];

      for (const lot of lotsForCat) {
        const effStock = lot.currentStock < 0.2 ? 0 : Math.round(lot.currentStock * 100) / 100;
        cameraStockKg = Math.round((cameraStockKg + effStock) * 100) / 100;
        cameraStockCostGs += effStock * lot.unitCost;
        if (lot.unitCost > 0) {
          costAlreadyInCameraGs += lot.initialStock * lot.unitCost;
        }

        for (const sd of lot.saleDetails) {
          directSalesPopupItems.push({
            id: sd.id,
            dateLabel: formatDatePY(sd.sale.date),
            invoiceNumber: sd.sale.invoiceNumber || "S/N",
            clientName: sd.sale.client.legalName,
            itemName: categoryName,
            quantityKg: sd.quantityKg,
            unitPriceGs: sd.salePrice,
            totalGs: sd.quantityKg * sd.salePrice,
          });
        }
      }

      const directSalesGs = directSalesPopupItems.reduce((s, x) => s + x.totalGs, 0);
      const directSoldKg = directSalesPopupItems.reduce((s, x) => s + x.quantityKg, 0);

      // Stock en pie remanente (cuando el lote no se terminó de faenar y no es venta en pie ni al gancho)
      let liveStockCostGs = 0;
      let liveStockPendingHeads = 0;
      if (
        batch.closure &&
        !batch.isLiveSale &&
        !batch.isHookPurchase &&
        !progress.isComplete
      ) {
        const rem = Math.max(0, purchaseAmountGs - costAlreadyInCameraGs);
        liveStockCostGs = rem < 1 ? 0 : rem;
        liveStockPendingHeads = Math.max(0, boughtHeads - closedSlaughteredHeads);
      }

      return {
        itemId,
        categoryName,
        boughtHeads,
        purchaseWeightKg: Math.round(purchaseWeightKg * 100) / 100,
        purchaseAmountGs,
        purchasePricePerKg,
        priceSegments,
        slaughterWeightKg,
        hasSlaughterWeight,
        yieldPercent,
        effectiveLiveWeightForYield,
        directSalesGs,
        directSoldKg: Math.round(directSoldKg * 100) / 100,
        directSalesPopupItems,
        cameraStockKg,
        cameraStockCostGs,
        liveStockPendingHeads,
        liveStockCostGs,
      };
    });

    const batchTotalPurchaseGs = catDrafts.reduce((s, c) => s + c.purchaseAmountGs, 0);
    const batchTotalWeightKg = catDrafts.reduce((s, c) => s + c.purchaseWeightKg, 0);
    const isMultiCategory = catDrafts.length > 1;

    catDrafts.forEach((cat, idx) => {
      let shareRatio = 1;
      let proportionBasis: "MONTO DE COMPRA" | "PESO DE COMPRA" | "PARTES IGUALES" =
        "MONTO DE COMPRA";

      if (isMultiCategory) {
        if (batchTotalPurchaseGs > 0) {
          shareRatio = cat.purchaseAmountGs / batchTotalPurchaseGs;
          proportionBasis = "MONTO DE COMPRA";
        } else if (batchTotalWeightKg > 0) {
          shareRatio = cat.purchaseWeightKg / batchTotalWeightKg;
          proportionBasis = "PESO DE COMPRA";
        } else {
          shareRatio = 1 / catDrafts.length;
          proportionBasis = "PARTES IGUALES";
        }
      }

      const linkedExpensesGs = batchTotalExpensesGs * shareRatio;
      const expensesPopupItems: ExpensePopupItem[] = batch.expenses.map((e) => ({
        id: e.id,
        dateLabel: formatDatePY(e.date),
        categoryName: e.category.name,
        providerName: e.provider.legalName,
        description: e.description || "-",
        fullAmountGs: e.amount,
        allocatedAmountGs: e.amount * shareRatio,
      }));

      const allocatedMenudenciasSalesGs = batchMenudenciasSalesGs * shareRatio;
      const menudenciasPopupItems: MenudenciaSalePopupItem[] = rawMenudenciaSales.map(
        (m) => ({
          ...m,
          allocatedTotalGs: m.fullTotalGs * shareRatio,
        })
      );

      const totalSalesGs = cat.directSalesGs + allocatedMenudenciasSalesGs;
      const remainingStockCostGs = cat.cameraStockCostGs + cat.liveStockCostGs;

      // Rentabilidad = Ventas + Stock Restante a Costo - Monto de Compra - Gastos Vinculados
      const profitabilityGs =
        totalSalesGs + remainingStockCostGs - cat.purchaseAmountGs - linkedExpensesGs;

      const investmentBase = cat.purchaseAmountGs + linkedExpensesGs;
      const profitabilityPercent =
        investmentBase > 0 ? (profitabilityGs / investmentBase) * 100 : 0;
      const utCompraPercent =
        cat.purchaseAmountGs > 0 ? (profitabilityGs / cat.purchaseAmountGs) * 100 : 0;

      allRows.push({
        rowKey: `${batch.id}-${cat.itemId}`,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        batchRowIndex: idx,
        batchCategoryCount: catDrafts.length,
        batchStatus: batch.status,
        isLiveSale: batch.isLiveSale,
        isHookPurchase: batch.isHookPurchase,
        providerId: batch.providerId,
        providerName: batch.provider.legalName,
        purchaseDateLabel: formatDatePY(batch.date),
        slaughterDateLabel,
        slaughterSubLabel,
        itemId: cat.itemId,
        categoryName: cat.categoryName,
        boughtHeads: cat.boughtHeads,
        purchaseWeightKg: cat.purchaseWeightKg,
        slaughterWeightKg: cat.slaughterWeightKg,
        hasSlaughterWeight: cat.hasSlaughterWeight,
        yieldPercent: cat.yieldPercent,
        purchasePricePerKg: cat.purchasePricePerKg,
        priceSegments: cat.priceSegments,
        purchaseAmountGs: cat.purchaseAmountGs,
        isProportional: isMultiCategory,
        shareRatio,
        sharePercent: shareRatio * 100,
        proportionBasis,
        batchTotalPurchaseGs,
        batchTotalExpensesGs,
        linkedExpensesGs,
        expensesPopupItems,
        directSalesGs: cat.directSalesGs,
        directSoldKg: cat.directSoldKg,
        directSalesPopupItems: cat.directSalesPopupItems,
        batchMenudenciasSalesGs,
        allocatedMenudenciasSalesGs,
        menudenciasPopupItems,
        totalSalesGs,
        cameraStockKg: cat.cameraStockKg,
        cameraStockCostGs: cat.cameraStockCostGs,
        liveStockPendingHeads: cat.liveStockPendingHeads,
        liveStockCostGs: cat.liveStockCostGs,
        remainingStockCostGs,
        profitabilityGs,
        profitabilityPercent,
        utCompraPercent,
      });
    });
  }

  const filteredRows = allRows.filter((r) => {
    if (params?.providerId && r.providerId !== params.providerId) return false;
    if (params?.category && r.categoryName !== params.category) return false;
    return true;
  });

  // Totales generales sobre las filas filtradas
  const distinctBatchIds = new Set(filteredRows.map((r) => r.batchId));
  let totalPurchaseWeightKg = 0;
  let totalSlaughterWeightKg = 0;
  let effectiveSlaughteredLiveWeightKg = 0;
  let totalPurchaseAmountGs = 0;
  let totalExpensesGs = 0;
  let totalSalesGs = 0;
  let totalRemainingStockCostGs = 0;
  let totalProfitabilityGs = 0;

  for (const r of filteredRows) {
    totalPurchaseWeightKg += r.purchaseWeightKg;
    totalSlaughterWeightKg += r.slaughterWeightKg;
    if (r.hasSlaughterWeight && r.yieldPercent && r.yieldPercent > 0) {
      effectiveSlaughteredLiveWeightKg += (r.slaughterWeightKg / r.yieldPercent) * 100;
    }
    totalPurchaseAmountGs += r.purchaseAmountGs;
    totalExpensesGs += r.linkedExpensesGs;
    totalSalesGs += r.totalSalesGs;
    totalRemainingStockCostGs += r.remainingStockCostGs;
    totalProfitabilityGs += r.profitabilityGs;
  }

  const globalYieldPercent =
    effectiveSlaughteredLiveWeightKg > 0
      ? (totalSlaughterWeightKg / effectiveSlaughteredLiveWeightKg) * 100
      : null;

  const totalInvestment = totalPurchaseAmountGs + totalExpensesGs;
  const globalProfitabilityPercent =
    totalInvestment > 0 ? (totalProfitabilityGs / totalInvestment) * 100 : 0;
  const globalUtCompraPercent =
    totalPurchaseAmountGs > 0
      ? (totalProfitabilityGs / totalPurchaseAmountGs) * 100
      : 0;

  const providers = Array.from(providerMap.entries())
    .map(([id, legalName]) => ({ id, legalName }))
    .sort((a, b) => a.legalName.localeCompare(b.legalName));

  const categories = Array.from(categorySet).sort((a, b) => a.localeCompare(b));

  return {
    from,
    to,
    openPeriodStartYmd: openPeriod.startYmd,
    todayYmd: today,
    rows: filteredRows,
    totals: {
      batchCount: distinctBatchIds.size,
      rowCount: filteredRows.length,
      totalPurchaseWeightKg: Math.round(totalPurchaseWeightKg * 100) / 100,
      totalSlaughterWeightKg: Math.round(totalSlaughterWeightKg * 100) / 100,
      effectiveSlaughteredLiveWeightKg:
        Math.round(effectiveSlaughteredLiveWeightKg * 100) / 100,
      globalYieldPercent,
      totalPurchaseAmountGs,
      totalExpensesGs,
      totalSalesGs,
      totalRemainingStockCostGs,
      totalProfitabilityGs,
      globalProfitabilityPercent,
      globalUtCompraPercent,
    },
    providers,
    categories,
  };
}
