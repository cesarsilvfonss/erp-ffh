import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { LotReportClient } from "./LotReportClient";
import { computeBatchLiveStockValue, getBatchSlaughterProgress, isSlaughterOpen } from "@/lib/livestock";

export const dynamic = "force-dynamic";

export default async function LotReportPage({ searchParams }: { searchParams: Promise<{ batchId?: string }> }) {
  const session = await getServerSession(authOptions);
  
  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION") {
    redirect("/");
  }

  const { batchId } = await searchParams;

  // Obtener todos los lotes para el selector
  const allBatches = await prisma.batch.findMany({
    orderBy: { createdAt: "desc" },
    include: { provider: true }
  });

  let reportData = null;

  if (batchId) {
    // 1. Lote y Compra (Inversión)
    const batch = await prisma.batch.findUnique({
      where: { id: batchId },
      include: {
        provider: true,
        slaughterhouse: true,
        closure: {
          include: {
            prices: { include: { item: true } }
          }
        },
        details: { include: { item: true } },
        expenses: { include: { category: true } },
        slaughters: {
          orderBy: { createdAt: "asc" },
          include: { details: { include: { item: true } } }
        },
        inventoryLots: {
          include: {
            item: true,
            saleDetails: {
              include: { sale: { include: { client: true } } }
            },
            movements: true
          }
        }
      }
    });

    if (batch) {
      // 2. Calcular Inversión Inicial (Compra)
      let purchaseQuantity = 0;
      let purchaseWeight = 0;
      let purchaseGrossWeight = 0;
      let purchaseDiscountWeight = 0;
      let purchaseTotalCost = 0;

      if (batch.closure) {
        purchaseQuantity = batch.closure.totalHeads;
        purchaseWeight = batch.closure.totalLiquidWeight;
        purchaseGrossWeight = batch.closure.totalGrossWeight;
        purchaseDiscountWeight = batch.closure.discountWeight;
        purchaseTotalCost = batch.closure.totalValue;
      } else {
        purchaseQuantity = batch.details.reduce((acc: number, d: any) => acc + d.quantity, 0);
        purchaseWeight = batch.details.reduce((acc: number, d: any) => acc + d.netWeight, 0);
        purchaseGrossWeight = purchaseWeight;
      }
      
      // 3. Faena y Rendimiento (soportando faenas parciales acumuladas)
      const allSlaughterDetails = batch.slaughters.flatMap((s) => s.details);
      const progress = getBatchSlaughterProgress(batch);
      const liveStockRemainingValue = computeBatchLiveStockValue(batch);

      let slaughterWeight = batch.slaughters.reduce((acc, s) => acc + s.totalCarcassWeight, 0);
      let performance = 0;

      const slaughterSessions = batch.slaughters.map((s, idx) => ({
        id: s.id,
        index: idx + 1,
        date: s.date,
        heads: s.details.length * 0.5,
        weight: s.details.reduce((acc, d) => acc + d.weight, 0),
        isPartial: s.isPartial,
        isOpen: isSlaughterOpen(s, batch),
      }));

      const purchaseBreakdown: any[] = [];
      if (batch.closure) {
        batch.closure.prices.forEach((p: any) => {
          purchaseBreakdown.push({
            itemName: p.item.name,
            weight: p.liquidWeight,
            totalCost: p.liquidWeight * p.pricePerKg,
            avgCost: p.pricePerKg
          });
        });
      } else {
        const groups: Record<string, any> = {};
        batch.details.forEach((d: any) => {
          const name = d.item.name;
          if (!groups[name]) groups[name] = { weight: 0 };
          groups[name].weight += d.netWeight;
        });
        Object.entries(groups).forEach(([name, data]) => {
          purchaseBreakdown.push({
            itemName: name,
            weight: data.weight,
            totalCost: 0,
            avgCost: 0
          });
        });
      }

      const boughtHeadsByName: Record<string, number> = {};
      batch.details.forEach((d: any) => {
        boughtHeadsByName[d.item.name] = (boughtHeadsByName[d.item.name] || 0) + d.quantity;
      });

      let sumEffectiveCategoryLiveWeight = 0;
      const slaughterBreakdown: any[] = [];
      if (allSlaughterDetails.length > 0) {
        const groups: Record<string, { weight: number; heads: number }> = {};
        allSlaughterDetails.forEach((d: any) => {
          const name = d.item.name;
          if (!groups[name]) groups[name] = { weight: 0, heads: 0 };
          groups[name].weight += d.weight;
          groups[name].heads += 0.5;
        });
        Object.entries(groups).forEach(([name, data]) => {
          const fullLiveWeight = purchaseBreakdown
            .filter((p) => p.itemName === name)
            .reduce((acc, p) => acc + p.weight, 0);
          const bHeads = boughtHeadsByName[name] || 0;
          const effectiveLiveWeight =
            progress.isComplete || bHeads <= 0
              ? fullLiveWeight
              : fullLiveWeight * Math.min(1, data.heads / bHeads);
          sumEffectiveCategoryLiveWeight += effectiveLiveWeight;

          let rend = 0;
          if (effectiveLiveWeight > 0) rend = (data.weight / effectiveLiveWeight) * 100;
          if (batch.isHookPurchase) rend = 100;

          slaughterBreakdown.push({
            itemName: name,
            heads: data.heads,
            weight: data.weight,
            rendimiento: rend
          });
        });
      }
      
      const calculatedSlaughterWeight = slaughterBreakdown.reduce((acc, c) => acc + c.weight, 0);
      slaughterWeight = calculatedSlaughterWeight > 0 ? calculatedSlaughterWeight : slaughterWeight;
      const effectiveTotalLiveWeight = progress.isComplete
        ? purchaseWeight
        : sumEffectiveCategoryLiveWeight > 0
          ? sumEffectiveCategoryLiveWeight
          : purchaseQuantity > 0
            ? purchaseWeight * Math.min(1, progress.totalSlaughteredHeads / purchaseQuantity)
            : purchaseWeight;
      performance = batch.isHookPurchase
        ? (slaughterWeight > 0 ? 100 : 0)
        : effectiveTotalLiveWeight > 0
          ? (slaughterWeight / effectiveTotalLiveWeight) * 100
          : 0;

      // 4. Ventas y Mermas desde Inventario
      let totalKgSold = 0;
      let totalSalesRevenue = 0;
      let totalKgMermas = 0;
      let totalStockValue = 0;
      let totalStockKg = 0;

      const salesList: any[] = [];
      const mermasList: any[] = [];
      const batchAny = batch as any;

      batchAny.inventoryLots.forEach((lot: any) => {
        // Stock actual
        const effectiveStock = lot.currentStock < 0.2 ? 0 : lot.currentStock;
        totalStockKg += effectiveStock;
        totalStockValue += (effectiveStock * lot.unitCost);

        // Ventas
        lot.saleDetails.forEach((sd: any) => {
          if (sd.sale.status !== "CANCELLED") {
            totalKgSold += sd.quantityKg;
            const saleTotal = sd.quantityKg * sd.salePrice;
            totalSalesRevenue += saleTotal;

            salesList.push({
              id: sd.id,
              date: sd.sale.date,
              invoiceNumber: sd.sale.invoiceNumber,
              clientName: sd.sale.client.legalName,
              itemName: lot.item.name,
              quantity: sd.quantityKg,
              price: sd.salePrice,
              total: saleTotal,
              cost: sd.quantityKg * lot.unitCost // costo proporcional de la venta
            });
          }
        });

        // Mermas
        lot.movements.forEach((mov: any) => {
          if (mov.type === "OUT" && mov.concept.includes("MERMA")) {
            totalKgMermas += mov.quantity;
            mermasList.push({
              id: mov.id,
              date: mov.createdAt,
              itemName: lot.item.name,
              quantity: mov.quantity,
              cost: mov.quantity * lot.unitCost
            });
          }
        });
      });

      // 5. Gastos del Lote
      const totalExpenses = batchAny.expenses.reduce((acc: number, e: any) => acc + e.amount, 0);
      const totalMermasCost = mermasList.reduce((acc, m) => acc + m.cost, 0);
      const costOfSoldGoods = salesList.reduce((acc, s) => acc + s.cost, 0);

      // 6. Resultado Contable (Opción 1: Solo lo Realizado)
      // Resultado Bruto = Ingreso Ventas - Costo de la Carne Vendida
      const grossResult = totalSalesRevenue - costOfSoldGoods;
      
      // Resultado Neto = Resultado Bruto - Gastos (asumidos enteros por el lote) - Costo de Mermas
      const netResult = grossResult - totalExpenses - totalMermasCost;

      reportData = {
        batch,
        purchase: {
          quantity: purchaseQuantity,
          weight: purchaseWeight,
          grossWeight: purchaseGrossWeight,
          discountWeight: purchaseDiscountWeight,
          totalCost: purchaseTotalCost,
          avgCost: purchaseWeight > 0 ? purchaseTotalCost / purchaseWeight : 0,
          breakdown: purchaseBreakdown
        },
        slaughter: {
          weight: slaughterWeight,
          performance: performance,
          breakdown: slaughterBreakdown,
          sessions: slaughterSessions,
          slaughteredHeads: progress.totalSlaughteredHeads,
          pendingHeads: progress.pendingHeads,
          liveStockRemainingValue,
        },
        inventory: {
          stockKg: totalStockKg,
          stockValue: totalStockValue,
          mermasKg: totalKgMermas,
          mermasCost: totalMermasCost
        },
        sales: {
          totalKg: totalKgSold,
          revenue: totalSalesRevenue,
          costOfGoods: costOfSoldGoods,
          list: salesList
        },
        expenses: {
          total: totalExpenses,
          list: batch.expenses
        },
        results: {
          grossResult,
          netResult
        }
      };
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <LotReportClient allBatches={allBatches} reportData={reportData} />
    </div>
  );
}
