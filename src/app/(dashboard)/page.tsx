import { prisma } from "@/lib/prisma";
import { DashboardUI } from "./DashboardUI";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getOpenPeriod } from "@/lib/closure";
import { todayPY } from "@/lib/dates";
import { getTotalRetentionBalance } from "@/lib/distribution";
import { calculateLiveStockValue, isSlaughterOpen } from "@/lib/livestock";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  
  if (session?.user?.role === "WEIGHER") {
    redirect("/operaciones/faena");
  }

  // Período abierto: desde las 00:00:00 (Asunción) del día siguiente al último
  // cierre, o desde la fecha inicial del sistema (26/07/2026) con el capital inicial.
  const { start, previousCapital, startYmd } = await getOpenPeriod();

  const [
    salesResult,
    expensesResult,
    purchasesResult
  ] = await Promise.all([
    prisma.sale.aggregate({
      where: { date: { gte: start }, status: { not: "CANCELLED" } },
      _sum: { totalValue: true }
    }),
    prisma.expense.aggregate({
      where: { date: { gte: start } },
      _sum: { amount: true }
    }),
    prisma.batchClosure.aggregate({
      where: {
        batch: {
          OR: [
            { slaughters: { some: { date: { gte: start } } } },
            { slaughters: { none: {} }, date: { gte: start } }
          ]
        }
      },
      _sum: { totalValue: true }
    })
  ]);

  const monthlySales = salesResult._sum?.totalValue || 0;
  const monthlyExpenses = expensesResult._sum?.amount || 0;
  const monthlyPurchases = purchasesResult._sum?.totalValue || 0;

  const expenseCategoriesData = await prisma.expenseCategory.findMany({
    include: {
      expenses: {
        where: { date: { gte: start } }
      }
    }
  });

  const expensesByCategory = expenseCategoriesData.map(cat => ({
    category: cat.name,
    amount: cat.expenses.reduce((acc, exp) => acc + exp.amount, 0)
  })).filter(c => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  // 1. Saldo Bancario
  const bankAccounts = await prisma.bankAccount.findMany({
    include: { transactions: true }
  });
  const bankBalance = bankAccounts.reduce((acc, account) => {
    const transactionsSum = account.transactions.reduce((sum, tx) => {
      return tx.type === 'INCOME' ? sum + tx.amount : sum - tx.amount;
    }, 0);
    return acc + account.initialBalance + transactionsSum;
  }, 0);

  // 2. Valor del Inventario
  const inventoryLots = await prisma.inventoryLot.findMany({
    where: { currentStock: { gte: 0.2 } }
  });
  const inventoryValue = inventoryLots.reduce((acc, lot) => {
    return acc + (lot.currentStock * lot.unitCost);
  }, 0);

  // 3. Cheques en Cartera
  const walletChecksRecords = await prisma.check.findMany({
    where: { status: 'IN_PORTFOLIO' }
  });
  const walletChecks = walletChecksRecords.reduce((acc, check) => acc + check.amount, 0);

  // 4. Cuentas por Cobrar y Pagar
  const receivablesRecords = await prisma.accountReceivable.findMany({
    where: { status: { not: 'PAID' } }
  });
  const receivables = receivablesRecords.reduce((acc, rec) => acc + (rec.amount - rec.paidAmount), 0);

  const payablesRecords = await prisma.accountPayable.findMany({
    where: { status: { not: 'PAID' } }
  });
  const payables = payablesRecords.reduce((acc, pay) => acc + (pay.amount - pay.paidAmount), 0);

  const activeAdvancesRecords = await prisma.supplierAdvance.findMany({
    where: { status: { not: 'COMPLETED' } }
  });
  const supplierAdvances = activeAdvancesRecords.reduce((acc, adv) => {
    const rem = adv.amount - adv.appliedAmount - adv.refundedAmount;
    return rem > 0.5 ? acc + rem : acc;
  }, 0);

  // 4.1 Stock en Pie (Lotes cerrados sin faenar + remanente en pie de faenas parciales)
  const liveStockValue = await calculateLiveStockValue();

  // 4.2 Retención de participantes (ej. YL): deuda, no es capital
  const retentionBalance = await getTotalRetentionBalance();

  // 6. Ranking de Rendimiento por Proveedor (agrupado por Lote para no duplicar peso vivo en faenas parciales)
  const rankingBatches = await prisma.batch.findMany({
    where: {
      isHookPurchase: false,
      slaughters: { some: {} }
    },
    include: {
      provider: true,
      details: { include: { item: true } },
      closure: { include: { prices: { include: { item: true } } } },
      inventoryLots: { select: { unitCost: true } },
      slaughters: {
        include: {
          details: { include: { item: true } }
        }
      }
    }
  });

  const rawEvents: any[] = [];
  const providerStats: Record<string, {
    name: string,
    globalLive: number,
    globalCarcass: number,
    categories: Record<string, { live: number, carcass: number }>
  }> = {};
  const allCategories = new Set<string>();

  rankingBatches.forEach(batch => {
    const allSlaughterDetails = batch.slaughters.flatMap(s => s.details);
    if (allSlaughterDetails.length === 0) return;

    const pName = batch.provider?.legalName || "Desconocido";
    const date = batch.date;
    const batchNumber = batch.batchNumber;

    if (!providerStats[pName]) {
      providerStats[pName] = { name: pName, globalLive: 0, globalCarcass: 0, categories: {} };
    }
    const pStats = providerStats[pName];

    const boughtHeadsByCat: Record<string, number> = {};
    batch.details.forEach((d: any) => {
      boughtHeadsByCat[d.item.name] = (boughtHeadsByCat[d.item.name] || 0) + d.quantity;
    });

    const fullLiveWeightByCat: Record<string, number> = {};
    if (batch.closure) {
      batch.closure.prices.forEach((p: any) => {
        fullLiveWeightByCat[p.item.name] = (fullLiveWeightByCat[p.item.name] || 0) + p.liquidWeight;
      });
    } else {
      batch.details.forEach((d: any) => {
        fullLiveWeightByCat[d.item.name] = (fullLiveWeightByCat[d.item.name] || 0) + d.netWeight;
      });
    }

    const carcassWeightByCat: Record<string, number> = {};
    const slaughteredHeadsByCat: Record<string, number> = {};
    allSlaughterDetails.forEach((d: any) => {
      carcassWeightByCat[d.item.name] = (carcassWeightByCat[d.item.name] || 0) + d.weight;
      slaughteredHeadsByCat[d.item.name] = (slaughteredHeadsByCat[d.item.name] || 0) + 0.5;

      pStats.globalCarcass += d.weight;
      allCategories.add(d.item.name);
      if (!pStats.categories[d.item.name]) pStats.categories[d.item.name] = { live: 0, carcass: 0 };
      pStats.categories[d.item.name].carcass += d.weight;
    });

    // Determinar si el lote tiene faena finalizada o sigue en faena parcial
    const hasOpen = batch.slaughters.some(s => isSlaughterOpen(s, batch));
    const hasFinal = batch.slaughters.some(s => !isSlaughterOpen(s, batch) && !s.isPartial);
    const isBatchFinished = !hasOpen && hasFinal;

    const effectiveLiveWeightByCat: Record<string, number> = {};
    Object.entries(fullLiveWeightByCat).forEach(([catName, fullLiveWt]) => {
      const sHeads = slaughteredHeadsByCat[catName] || 0;
      const bHeads = boughtHeadsByCat[catName] || 0;

      // Si el lote aún es parcial, usar el peso vivo proporcional a las cabezas ya faenadas
      const liveWt = isBatchFinished
        ? fullLiveWt
        : bHeads > 0
          ? fullLiveWt * Math.min(1, sHeads / bHeads)
          : sHeads > 0
            ? fullLiveWt
            : 0;

      if (liveWt <= 0) return;

      effectiveLiveWeightByCat[catName] = liveWt;
      allCategories.add(catName);
      if (!pStats.categories[catName]) pStats.categories[catName] = { live: 0, carcass: 0 };
      pStats.categories[catName].live += liveWt;
      pStats.globalLive += liveWt;
    });

    // Populate raw events for the modal history
    Object.entries(carcassWeightByCat).forEach(([catName, carcassWt]) => {
      const liveWt = effectiveLiveWeightByCat[catName] || 0;
      if (liveWt > 0) {
        rawEvents.push({
          providerName: pName,
          category: catName,
          batchNumber,
          date,
          carcass: carcassWt,
          live: liveWt,
          rendimiento: (carcassWt / liveWt) * 100
        });
      }
    });
  });

  const categoryHeaders = Array.from(allCategories).sort();

  const providerRanking = Object.values(providerStats).map(p => {
    const globalRend = p.globalLive > 0 ? (p.globalCarcass / p.globalLive) * 100 : 0;
    const catRend: Record<string, number> = {};
    categoryHeaders.forEach(c => {
      const stats = p.categories[c];
      catRend[c] = (stats && stats.live > 0) ? (stats.carcass / stats.live) * 100 : 0;
    });
    return {
      name: p.name,
      globalRendimiento: globalRend,
      categoryRendimientos: catRend
    };
  }).filter(p => p.globalRendimiento > 0).sort((a, b) => b.globalRendimiento - a.globalRendimiento);

  const profitabilityBatches = await prisma.batch.findMany({
    where: {
      status: "CLOSED",
      closure: { isNot: null }
    },
    include: {
      provider: true,
      closure: true,
      expenses: true,
      inventoryLots: {
        include: {
          saleDetails: {
            where: { sale: { status: { not: "CANCELLED" } } },
            include: { sale: true }
          },
          movements: {
            where: { type: "OUT", concept: { contains: "MERMA" } }
          }
        }
      }
    }
  });

  const profitEvents = profitabilityBatches.map((b: any) => {
    const purchaseCost = b.closure.totalValue;
    
    let totalSalesRevenue = 0;
    let costOfSoldGoods = 0;
    let totalMermasCost = 0;

    b.inventoryLots.forEach((lot: any) => {
      lot.saleDetails.forEach((sd: any) => {
        totalSalesRevenue += (sd.quantityKg * sd.salePrice);
        costOfSoldGoods += (sd.quantityKg * lot.unitCost);
      });
      lot.movements.forEach((m: any) => {
        totalMermasCost += (m.quantity * lot.unitCost);
      });
    });

    const totalExpenses = b.expenses.reduce((acc: number, e: any) => acc + e.amount, 0);

    const grossResult = totalSalesRevenue - costOfSoldGoods;
    const netResult = grossResult - totalExpenses - totalMermasCost;
    const utilidadPorcentaje = purchaseCost > 0 ? (netResult / purchaseCost) * 100 : 0;

    return {
      batchId: b.id,
      batchNumber: b.batchNumber,
      date: b.date.toISOString(),
      providerName: b.provider?.legalName || "Desconocido",
      purchaseTotal: purchaseCost,
      netResult,
      utilidadPorcentaje
    };
  });

  return (
    <DashboardUI 
      bankBalance={bankBalance}
      inventoryValue={inventoryValue}
      liveStockValue={liveStockValue}
      walletChecks={walletChecks}
      receivables={receivables}
      supplierAdvances={supplierAdvances}
      payables={payables}
      retentionBalance={retentionBalance}
      previousCapital={previousCapital}
      providerRanking={providerRanking}
      categoryHeaders={categoryHeaders}
      rankingEvents={rawEvents}
      profitEvents={profitEvents}
      monthlySales={monthlySales}
      monthlyPurchases={monthlyPurchases}
      monthlyExpenses={monthlyExpenses}
      expensesByCategory={expensesByCategory}
      startYmd={startYmd}
      todayYmd={todayPY()}
    />
  );
}
