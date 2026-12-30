"use client";

import { Beef, CircleDollarSign, TrendingUp, Users, AlertTriangle, Receipt, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { ProviderRanking } from "./ProviderRanking";
import { ProfitRanking } from "./ProfitRanking";
import { ExpenseByCategory } from "./ExpenseByCategory";
import Link from "next/link";
import { formatDatePY, startOfDayPY, diffDaysYmd, todayPY, INITIAL_PERIOD_START_YMD } from "@/lib/dates";

export function DashboardUI({ 
  bankBalance, 
  inventoryValue,
  liveStockValue, 
  walletChecks,
  receivables,
  supplierAdvances = 0,
  payables,
  retentionBalance = 0,
  previousCapital = 0,
  lastClosureDate = null,
  providerRanking = [],
  categoryHeaders = [],
  rankingEvents = [],
  profitEvents = [],
  monthlySales = 0,
  monthlyPurchases = 0,
  monthlyExpenses = 0,
  expensesByCategory = [],
  startYmd = INITIAL_PERIOD_START_YMD,
  todayYmd
}: {
  bankBalance: number;
  inventoryValue: number;
  liveStockValue: number;
  walletChecks: number;
  receivables: number;
  supplierAdvances?: number;
  payables: number;
  retentionBalance?: number;
  previousCapital?: number;
  lastClosureDate?: Date | null;
  providerRanking?: any[];
  categoryHeaders?: string[];
  rankingEvents?: any[];
  profitEvents?: any[];
  monthlySales?: number;
  monthlyPurchases?: number;
  monthlyExpenses?: number;
  expensesByCategory?: { category: string; amount: number }[];
  startYmd?: string;
  todayYmd?: string;
}) {
  const formatCurrency = (value: number) => {
    return value.toLocaleString("es-PY", { style: "currency", currency: "PYG", maximumFractionDigits: 0 });
  };

  const metrics = [
    { label: "Saldo Bancario", value: formatCurrency(bankBalance), icon: CircleDollarSign, trend: "Actualizado", trendColor: "text-emerald-400", href: "/operaciones/finanzas/bancos" },
    { label: "Stock (Cámara)", value: formatCurrency(inventoryValue), icon: Beef, trend: "Costo total faenado", trendColor: "text-emerald-400", href: "/inventario" },
    { label: "Stock (En Pie)", value: formatCurrency(liveStockValue), icon: Beef, trend: "Lotes sin faenar", trendColor: "text-emerald-400", href: "/operaciones/lotes" },
    { label: "Cheques en Cartera", value: formatCurrency(walletChecks), icon: CircleDollarSign, trend: "Por depositar", trendColor: "text-emerald-400", href: "/operaciones/finanzas/cheques" },
    { label: "Cuentas por Cobrar", value: formatCurrency(receivables), icon: Users, trend: "Saldo a favor", trendColor: "text-emerald-400", href: "/operaciones/finanzas/cuentas-cobrar" },
    { label: "Anticipos a Proveedores", value: formatCurrency(supplierAdvances), icon: ArrowUpRight, trend: "Crédito a aplicar", trendColor: "text-cyan-400", href: "/operaciones/finanzas/cuentas-pagar?tab=ADVANCES" },
    { label: "Cuentas por Pagar", value: formatCurrency(payables), icon: Users, trend: "Deudas", trendColor: "text-amber-400", href: "/operaciones/finanzas/cuentas-pagar" },
  ];

  const currentTotalCapital = bankBalance + walletChecks + receivables + supplierAdvances + inventoryValue + liveStockValue - payables - retentionBalance;
  const capitalVariation = currentTotalCapital - previousCapital;
  const growthPercentage = previousCapital > 0 ? (capitalVariation / previousCapital) * 100 : 0;
  
  // Fechas en horario de Asunción (día calendario)
  const todayStr = todayYmd || todayPY();
  const daysOfPeriod = Math.max(1, diffDaysYmd(startYmd, todayStr));
  const monthlyGrowth = (growthPercentage / daysOfPeriod) * 30;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100">Dashboard Gerencial</h1>
          <p className="text-zinc-400 text-sm mt-1 mb-4">Resumen en tiempo real de operaciones y finanzas.</p>
          <div className="flex flex-wrap gap-6 text-xs font-medium bg-zinc-900/80 p-3.5 rounded-lg border border-zinc-800">
            <div className="flex flex-col">
              <span className="text-zinc-500 mb-0.5">Fecha inicial del ejercicio</span>
              <span className="text-emerald-400 font-bold">{formatDatePY(startOfDayPY(startYmd))}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-zinc-500 mb-0.5">Fecha actual</span>
              <span className="text-zinc-200">{formatDatePY(startOfDayPY(todayStr))}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-zinc-500 mb-0.5">Días del ejercicio</span>
              <span className="text-zinc-200">{daysOfPeriod} días</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-xl hover:bg-zinc-800 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-zinc-400 text-sm font-medium truncate">Ventas del Mes</p>
              <h3 className="text-lg xl:text-xl font-bold text-emerald-400 mt-2 tracking-tight break-words">{formatCurrency(monthlySales)}</h3>
            </div>
            <div className="p-2 bg-emerald-500/10 rounded-xl shrink-0">
              <TrendingUp className="w-5 h-5 text-emerald-400" />
            </div>
          </div>
        </motion.div>

        <Link href="/reportes/compras" className="block group">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-xl hover:bg-zinc-800 hover:border-sky-500/40 transition-colors cursor-pointer h-full"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-zinc-400 text-sm font-medium truncate group-hover:text-sky-300 transition-colors">
                  Compras del Período
                </p>
                <h3 className="text-lg xl:text-xl font-bold text-sky-400 mt-2 tracking-tight break-words">
                  {formatCurrency(monthlyPurchases)}
                </h3>
                <p className="text-[11px] text-sky-400/70 mt-1 font-medium">
                  Ver Reporte de Compras →
                </p>
              </div>
              <div className="p-2 bg-sky-500/10 rounded-xl shrink-0 group-hover:bg-sky-500/20 transition-colors">
                <Beef className="w-5 h-5 text-sky-400" />
              </div>
            </div>
          </motion.div>
        </Link>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-xl hover:bg-zinc-800 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-zinc-400 text-sm font-medium truncate">Gastos del Mes</p>
              <h3 className="text-lg xl:text-xl font-bold text-rose-400 mt-2 tracking-tight break-words">{formatCurrency(monthlyExpenses)}</h3>
            </div>
            <div className="p-2 bg-rose-500/10 rounded-xl shrink-0">
              <Receipt className="w-5 h-5 text-rose-400" />
            </div>
          </div>
        </motion.div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7 gap-4">
        {metrics.map((metric, index) => (
          <Link key={metric.label} href={metric.href} className="block">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: index * 0.1 }}
              className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-xl hover:bg-zinc-800 transition-colors group cursor-pointer h-full"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-zinc-400 text-sm font-medium truncate">{metric.label}</p>
                  <h3 className="text-lg xl:text-xl font-bold text-zinc-100 mt-2 tracking-tight break-words">
                    {metric.value}
                  </h3>
                </div>
                <div className="p-2 bg-zinc-800 rounded-xl group-hover:bg-zinc-700 transition-colors shrink-0">
                  <metric.icon className="w-5 h-5 text-emerald-400" />
                </div>
              </div>
              <p className={`text-xs mt-3 font-medium ${metric.trendColor}`}>
                {metric.trend}
              </p>
            </motion.div>
          </Link>
        ))}
      </div>

      {/* VARIACIÓN DEL CAPITAL */}
      <div className="mt-8">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Variación del Capital</h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4 }}
            className="lg:col-span-2 bg-zinc-900/50 border border-zinc-800 rounded-xl p-6"
          >
            <div className="flex flex-col md:flex-row justify-between gap-6">
              <div className="flex-1 space-y-4">
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Saldo Bancario</span>
                  <span className="text-emerald-400 font-bold">{formatCurrency(bankBalance)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Cheques en Cartera</span>
                  <span className="text-emerald-400 font-bold">{formatCurrency(walletChecks)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Saldo de Clientes</span>
                  <span className="text-emerald-400 font-bold">{formatCurrency(receivables)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Anticipos a Proveedores</span>
                  <span className="text-emerald-400 font-bold">{formatCurrency(supplierAdvances)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Stock (Cámara)</span>
                  <span className="text-emerald-400 font-bold">{formatCurrency(inventoryValue)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Stock (En Pie)</span>
                  <span className="text-emerald-400 font-bold">{formatCurrency(liveStockValue)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Saldo de Proveedores</span>
                  <span className="text-rose-400 font-bold">-{formatCurrency(payables)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                  <span className="text-zinc-400 font-medium">Retención Participantes</span>
                  <span className="text-rose-400 font-bold">-{formatCurrency(retentionBalance)}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-800 pb-3 bg-zinc-900/50 p-2 rounded-lg">
                  <span className="text-zinc-200 font-bold">Total del Capital Actual</span>
                  <span className="text-cyan-400 font-bold text-lg">{formatCurrency(currentTotalCapital)}</span>
                </div>
                <div className="flex justify-between items-center pb-1 p-2">
                  <span className="text-zinc-400 font-medium">Capital del período anterior</span>
                  <span className="text-zinc-300 font-bold">{formatCurrency(previousCapital)}</span>
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className={`rounded-xl p-6 flex flex-col justify-center items-center text-center border relative overflow-hidden ${
              capitalVariation >= 0 
                ? "bg-emerald-950/20 border-emerald-900/50" 
                : "bg-rose-950/20 border-rose-900/50"
            }`}
          >
            <div className="absolute top-0 right-0 p-4 opacity-10">
              {capitalVariation >= 0 ? <TrendingUp className="w-24 h-24 text-emerald-500" /> : <ArrowDownRight className="w-24 h-24 text-rose-500" />}
            </div>
            <p className="text-zinc-400 font-medium mb-2 relative z-10">Variación del Capital</p>
            <h2 className={`text-4xl font-bold relative z-10 ${capitalVariation >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
              {formatCurrency(capitalVariation)}
            </h2>
            <div className="mt-4 flex flex-col items-center gap-1.5 relative z-10">
              <div className={`px-4 py-2 rounded-full font-bold ${capitalVariation >= 0 ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"}`}>
                {capitalVariation >= 0 ? "+" : ""}{growthPercentage.toFixed(2)}% Crecimiento Total
              </div>
              <div className={`text-sm font-semibold ${capitalVariation >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                {capitalVariation >= 0 ? "+" : ""}{monthlyGrowth.toFixed(2)}% Crecimiento Mensual
              </div>
            </div>
            <p className="text-sm text-zinc-500 mt-4 max-w-[80%] relative z-10">
              Crecimiento de la empresa comparado con el capital del último cierre de período (o el capital inicial).
            </p>
          </motion.div>

        </div>
      </div>

      <ProviderRanking events={rankingEvents} />

      <ProfitRanking events={profitEvents} />

      <ExpenseByCategory expenses={expensesByCategory} />
    </div>
  );
}
