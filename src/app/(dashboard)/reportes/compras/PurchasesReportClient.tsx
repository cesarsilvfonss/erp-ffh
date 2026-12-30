"use client";

import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Calendar,
  Printer,
  FileSpreadsheet,
  X,
  Receipt,
  CircleDollarSign,
  RotateCcw,
  ExternalLink,
  Info,
  Beef,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatDatePY, startOfDayPY } from "@/lib/dates";
import type {
  PurchasesReportResult,
  PurchasesReportRow,
} from "@/lib/purchases-report";

export function PurchasesReportClient({
  report,
}: {
  report: PurchasesReportResult;
}) {
  const router = useRouter();
  const [from, setFrom] = useState(report.from);
  const [to, setTo] = useState(report.to);
  const [providerFilter, setProviderFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  // Ventanas emergentes (modales flotantes)
  const [expensesModalRow, setExpensesModalRow] =
    useState<PurchasesReportRow | null>(null);
  const [salesModalRow, setSalesModalRow] =
    useState<PurchasesReportRow | null>(null);

  // Barra de desplazamiento lateral sincronizada (arriba + abajo + botones para Windows)
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const syncingScrollRef = useRef(false);
  const [tableScrollWidth, setTableScrollWidth] = useState(1400);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

  const measureOverflow = useCallback(() => {
    const wrap = tableScrollRef.current;
    const tbl = tableRef.current;
    if (!wrap || !tbl) return;
    const sw = tbl.scrollWidth;
    setTableScrollWidth(sw);
    setHasHorizontalOverflow(sw > wrap.clientWidth + 4);
  }, []);

  useEffect(() => {
    measureOverflow();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => measureOverflow())
        : null;
    if (ro) {
      if (tableScrollRef.current) ro.observe(tableScrollRef.current);
      if (tableRef.current) ro.observe(tableRef.current);
    }
    window.addEventListener("resize", measureOverflow);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measureOverflow);
    };
  }, [measureOverflow, report.rows.length, providerFilter, categoryFilter]);

  function handleTopScroll() {
    if (syncingScrollRef.current) return;
    if (!topScrollRef.current || !tableScrollRef.current) return;
    syncingScrollRef.current = true;
    tableScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  }

  function handleTableScroll() {
    if (syncingScrollRef.current) return;
    if (!topScrollRef.current || !tableScrollRef.current) return;
    syncingScrollRef.current = true;
    topScrollRef.current.scrollLeft = tableScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  }

  function slideTableBy(delta: number) {
    if (!tableScrollRef.current) return;
    tableScrollRef.current.scrollBy({ left: delta, behavior: "smooth" });
  }

  const fmtGs = (val: number) =>
    new Intl.NumberFormat("es-PY", {
      style: "currency",
      currency: "PYG",
      maximumFractionDigits: 0,
    }).format(Math.round(val || 0));

  const fmtNum = (val: number, maxDec = 2) =>
    Number(val || 0).toLocaleString("es-PY", {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDec,
    });

  const fmtYmd = (ymd: string) => formatDatePY(startOfDayPY(ymd));

  function applyDateRange(nextFrom: string, nextTo: string) {
    setFrom(nextFrom);
    setTo(nextTo);
    if (!nextFrom || !nextTo) return;
    router.push(`/reportes/compras?from=${nextFrom}&to=${nextTo}`);
  }

  function resetToOpenPeriod() {
    setProviderFilter("");
    setCategoryFilter("");
    setFrom(report.openPeriodStartYmd);
    setTo(report.todayYmd);
    router.push(`/reportes/compras`);
  }

  const isDefaultOpenPeriod =
    report.from === report.openPeriodStartYmd && report.to === report.todayYmd;

  // Filtrado instantáneo por Proveedor y Categoría en cliente
  const filteredRows = useMemo(() => {
    return report.rows.filter((r) => {
      if (providerFilter && r.providerId !== providerFilter) return false;
      if (categoryFilter && r.categoryName !== categoryFilter) return false;
      return true;
    });
  }, [report.rows, providerFilter, categoryFilter]);

  // Recalcular totales dinámicos sobre las filas visibles
  const totals = useMemo(() => {
    const batchIds = new Set<string>();
    let totalPurchaseWeightKg = 0;
    let totalSlaughterWeightKg = 0;
    let effectiveLiveWeight = 0;
    let totalPurchaseAmountGs = 0;
    let totalExpensesGs = 0;
    let totalSalesGs = 0;
    let totalRemainingStockCostGs = 0;
    let totalProfitabilityGs = 0;

    for (const r of filteredRows) {
      batchIds.add(r.batchId);
      totalPurchaseWeightKg += r.purchaseWeightKg;
      totalSlaughterWeightKg += r.slaughterWeightKg;
      if (r.hasSlaughterWeight && r.yieldPercent && r.yieldPercent > 0) {
        effectiveLiveWeight += (r.slaughterWeightKg / r.yieldPercent) * 100;
      }
      totalPurchaseAmountGs += r.purchaseAmountGs;
      totalExpensesGs += r.linkedExpensesGs;
      totalSalesGs += r.totalSalesGs;
      totalRemainingStockCostGs += r.remainingStockCostGs;
      totalProfitabilityGs += r.profitabilityGs;
    }

    const globalYieldPercent =
      effectiveLiveWeight > 0
        ? (totalSlaughterWeightKg / effectiveLiveWeight) * 100
        : null;
    const inv = totalPurchaseAmountGs + totalExpensesGs;
    const globalProfitabilityPercent =
      inv > 0 ? (totalProfitabilityGs / inv) * 100 : 0;
    const globalUtCompraPercent =
      totalPurchaseAmountGs > 0
        ? (totalProfitabilityGs / totalPurchaseAmountGs) * 100
        : 0;

    return {
      batchCount: batchIds.size,
      rowCount: filteredRows.length,
      totalPurchaseWeightKg,
      totalSlaughterWeightKg,
      globalYieldPercent,
      totalPurchaseAmountGs,
      totalExpensesGs,
      totalSalesGs,
      totalRemainingStockCostGs,
      totalProfitabilityGs,
      globalProfitabilityPercent,
      globalUtCompraPercent,
    };
  }, [filteredRows]);

  const excelUrl = useMemo(() => {
    const sp = new URLSearchParams();
    sp.set("from", report.from);
    sp.set("to", report.to);
    if (providerFilter) sp.set("providerId", providerFilter);
    if (categoryFilter) sp.set("category", categoryFilter);
    return `/api/reportes/compras/excel?${sp.toString()}`;
  }, [report.from, report.to, providerFilter, categoryFilter]);

  return (
    <div className="space-y-6 min-w-0 w-full print:space-y-3 print:bg-white print:text-black print:w-full">
      <style>{`
        .ffh-hscroll {
          scrollbar-width: auto;
          scrollbar-color: #10b981 #18181b;
        }
        .ffh-hscroll::-webkit-scrollbar {
          height: 11px;
        }
        .ffh-hscroll::-webkit-scrollbar-track {
          background: #18181b;
          border-radius: 6px;
        }
        .ffh-hscroll::-webkit-scrollbar-thumb {
          background: #3f3f46;
          border-radius: 6px;
          border: 2px solid #18181b;
        }
        .ffh-hscroll::-webkit-scrollbar-thumb:hover {
          background: #10b981;
        }
        @media print {
          @page {
            size: landscape;
            margin: 6mm 5mm;
          }
          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .purchases-print-header {
            padding: 6px 0 !important;
            border: none !important;
            border-bottom: 1.5px solid #111827 !important;
            border-radius: 0 !important;
          }
          .purchases-print-wrap {
            border: 1px solid #9ca3af !important;
            border-radius: 4px !important;
            overflow: visible !important;
          }
          .purchases-print-table {
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            table-layout: auto !important;
            font-family: ui-sans-serif, system-ui, -apple-system, sans-serif !important;
            font-variant-numeric: tabular-nums !important;
            font-size: 7.5px !important;
            line-height: 1.2 !important;
            border-collapse: collapse !important;
          }
          .purchases-print-table * {
            font-family: ui-sans-serif, system-ui, -apple-system, sans-serif !important;
            font-variant-numeric: tabular-nums !important;
          }
          .purchases-print-table thead {
            display: table-header-group;
          }
          .purchases-print-table thead th {
            white-space: normal !important;
            vertical-align: bottom !important;
            line-height: 1.15 !important;
          }
          .purchases-print-table tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .purchases-print-table th,
          .purchases-print-table td {
            padding: 3px 3px !important;
          }
          .purchases-print-provider {
            max-width: 110px !important;
            white-space: normal !important;
            word-break: break-word !important;
          }
          .purchases-print-provider .truncate {
            overflow: visible !important;
            text-overflow: clip !important;
            white-space: normal !important;
          }
          .purchases-print-badge {
            padding: 1px 3px !important;
            font-size: 7.5px !important;
          }
          .purchases-print-sub {
            font-size: 7px !important;
            line-height: 1.1 !important;
          }
        }
      `}</style>

      {/* Cabecera y Acciones */}
      <div className="purchases-print-header flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-zinc-900/50 border border-zinc-800 rounded-xl p-5 print:bg-white">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-zinc-100 print:text-black flex items-center gap-2">
              <Beef className="w-6 h-6 text-emerald-400 print:hidden" />
              Reporte de Compras y Rentabilidad
            </h1>
            {isDefaultOpenPeriod && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 print:border-gray-400 print:text-black">
                PERÍODO ABIERTO ACTIVO
              </span>
            )}
          </div>
          <p className="text-zinc-400 print:text-gray-600 text-sm mt-1">
            Período consultado (por fecha de faena):{" "}
            <span className="font-semibold text-zinc-200 print:text-black">
              {fmtYmd(report.from)} al {fmtYmd(report.to)}
            </span>{" "}
            • {totals.batchCount} lotes ({totals.rowCount} líneas por categoría)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <a
            href={excelUrl}
            className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2.5 rounded-lg text-sm transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar Excel
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold px-4 py-2.5 rounded-lg text-sm transition-colors border border-zinc-700"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>
        </div>
      </div>

      {/* Barra de Filtros (oculta al imprimir) */}
      <div className="bg-zinc-900/40 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <label className="block text-xs font-medium text-zinc-400 mb-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-zinc-500" /> Desde (Faena)
          </label>
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => applyDateRange(e.target.value, to)}
            className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-400 mb-1">
            Hasta (Faena)
          </label>
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => applyDateRange(from, e.target.value)}
            className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
          />
        </div>

        <div className="min-w-[220px] flex-1">
          <label className="block text-xs font-medium text-zinc-400 mb-1">
            Proveedor
          </label>
          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="">TODOS LOS PROVEEDORES</option>
            {report.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.legalName}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[170px]">
          <label className="block text-xs font-medium text-zinc-400 mb-1">
            Categoría
          </label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="">TODAS LAS CATEGORÍAS</option>
            {report.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {(!isDefaultOpenPeriod || providerFilter || categoryFilter) && (
          <button
            type="button"
            onClick={resetToOpenPeriod}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-colors h-[38px]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Período Abierto
          </button>
        )}
      </div>

      {/* Tabla Principal */}
      <div className="purchases-print-wrap min-w-0 w-full bg-zinc-900/50 print:bg-white border border-zinc-800 print:border-gray-300 rounded-xl overflow-hidden">
        {/* Barra superior de desplazamiento lateral (ideal para mouse en Windows) */}
        <div
          className={`print:hidden bg-zinc-950/90 border-b border-zinc-800 px-3 py-2 flex items-center gap-3 ${
            hasHorizontalOverflow ? "" : "hidden"
          }`}
        >
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => slideTableBy(-320)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-emerald-400 transition-colors"
              title="Deslizar a la izquierda"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => slideTableBy(320)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-emerald-400 transition-colors"
              title="Deslizar a la derecha"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="text-[11px] text-zinc-400 font-medium ml-1 hidden sm:inline">
              Deslizar columnas
            </span>
          </div>

          <div
            ref={topScrollRef}
            onScroll={handleTopScroll}
            className="ffh-hscroll flex-1 overflow-x-scroll overflow-y-hidden h-3.5"
          >
            <div style={{ width: `${tableScrollWidth}px`, height: "1px" }} />
          </div>
        </div>

        <div
          ref={tableScrollRef}
          onScroll={handleTableScroll}
          className="ffh-hscroll w-full overflow-x-auto print:overflow-visible"
        >
          <table
            ref={tableRef}
            className="purchases-print-table w-full min-w-[1220px] print:min-w-0 text-left text-xs xl:text-sm"
          >
            <thead className="bg-zinc-950 print:bg-gray-100 text-zinc-400 print:text-gray-800 border-b border-zinc-800 print:border-gray-400">
              <tr>
                <th className="px-3 py-3.5 font-semibold whitespace-nowrap">
                  Lote
                </th>
                <th className="px-3 py-3.5 font-semibold">Proveedor</th>
                <th className="px-3 py-3.5 font-semibold whitespace-nowrap">
                  Fecha Faena
                </th>
                <th className="px-3 py-3.5 font-semibold whitespace-nowrap">
                  Categoría
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Peso Compra
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Peso Faena
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Rend.
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Precio Compra
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Monto Compra
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Gastos Vinc.
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Ventas
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  Rentabilidad
                </th>
                <th className="px-3 py-3.5 font-semibold text-right whitespace-nowrap">
                  UT/COMPRA
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70 print:divide-gray-300 text-zinc-200 print:text-black">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={13}
                    className="px-6 py-12 text-center text-zinc-500 italic"
                  >
                    No se encontraron compras para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const hasMultiplePrices = row.priceSegments.length > 1;
                  const priceTooltip = hasMultiplePrices
                    ? row.priceSegments
                        .map(
                          (s) =>
                            `${fmtNum(s.weightKg)} kg × ${fmtGs(s.pricePerKg)} = ${fmtGs(
                              s.subtotalGs
                            )}`
                        )
                        .join("\n")
                    : undefined;

                  return (
                    <tr
                      key={row.rowKey}
                      className={`hover:bg-zinc-800/40 transition-colors ${
                        row.batchRowIndex > 0
                          ? "border-t border-dashed border-zinc-800/50"
                          : ""
                      }`}
                    >
                      {/* Nro de Lote */}
                      <td className="px-3 py-3 font-mono font-bold whitespace-nowrap">
                        <Link
                          href={`/operaciones/lotes/reporte?batchId=${row.batchId}`}
                          className="text-emerald-400 hover:text-emerald-300 hover:underline print:text-black inline-flex items-center gap-1"
                          title={`Ver reporte individual del Lote #${row.batchNumber} (Compra: ${row.purchaseDateLabel})`}
                        >
                          #{String(row.batchNumber).padStart(4, "0")}
                        </Link>
                        {row.isProportional && (
                          <span className="purchases-print-sub block text-[10px] font-sans font-normal text-cyan-400/80 print:text-gray-600">
                            {row.sharePercent.toFixed(1)}% del lote
                          </span>
                        )}
                      </td>

                      {/* Proveedor */}
                      <td className="purchases-print-provider px-3 py-3 font-medium max-w-[210px]">
                        <div className="truncate" title={row.providerName}>
                          {row.providerName}
                        </div>
                        {row.boughtHeads > 0 && (
                          <div className="purchases-print-sub text-[11px] text-zinc-500 print:text-gray-600">
                            {row.boughtHeads} cbz
                          </div>
                        )}
                      </td>

                      {/* Fecha de Faena */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div
                          className={
                            row.slaughterDateLabel === "SIN FAENAR"
                              ? "text-amber-400 print:text-black font-semibold text-xs print:text-[8.5px]"
                              : row.slaughterDateLabel === "VENTA EN PIE"
                              ? "text-cyan-400 print:text-black font-semibold text-xs print:text-[8.5px]"
                              : "text-zinc-200 print:text-black"
                          }
                        >
                          {row.slaughterDateLabel}
                        </div>
                        {row.slaughterSubLabel && (
                          <div className="purchases-print-sub text-[10px] text-amber-400/90 print:text-gray-600 font-medium">
                            {row.slaughterSubLabel}
                          </div>
                        )}
                      </td>

                      {/* Categoría */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="purchases-print-badge px-2 py-0.5 rounded text-xs font-bold bg-zinc-800 text-zinc-200 border border-zinc-700 print:border-gray-400 print:bg-gray-100 print:text-black">
                          {row.categoryName}
                        </span>
                      </td>

                      {/* Peso de Compra */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        {fmtNum(row.purchaseWeightKg)} kg
                      </td>

                      {/* Peso de Faena */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        {row.hasSlaughterWeight
                          ? `${fmtNum(row.slaughterWeightKg)} kg`
                          : "-"}
                      </td>

                      {/* Rendimiento */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        {row.yieldPercent !== null ? (
                          <span className="font-semibold text-emerald-400 print:text-black">
                            {row.yieldPercent.toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-zinc-500">-</span>
                        )}
                      </td>

                      {/* Precio de Compra */}
                      <td
                        className="px-3 py-3 text-right font-mono whitespace-nowrap"
                        title={priceTooltip}
                      >
                        <div>{fmtGs(row.purchasePricePerKg)}</div>
                        {hasMultiplePrices && (
                          <div className="text-[10px] text-cyan-400 flex items-center justify-end gap-0.5 cursor-help">
                            <Info className="w-3 h-3" />
                            Prom. ({row.priceSegments.length} tramos)
                          </div>
                        )}
                      </td>

                      {/* Monto de Compra */}
                      <td className="px-3 py-3 text-right font-mono font-medium whitespace-nowrap">
                        {fmtGs(row.purchaseAmountGs)}
                      </td>

                      {/* Gastos Vinculados (clickeable -> modal flotante) */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setExpensesModalRow(row)}
                          className="inline-flex items-center justify-end gap-1 px-2 py-1 -mr-2 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors font-medium underline decoration-rose-500/40 underline-offset-2 print:no-underline print:text-black"
                          title="Ver detalle de gastos vinculados"
                        >
                          <span>{fmtGs(row.linkedExpensesGs)}</span>
                          <ExternalLink className="w-3 h-3 opacity-70 print:hidden" />
                        </button>
                      </td>

                      {/* Ventas (clickeable -> modal flotante) */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSalesModalRow(row)}
                          className="inline-flex items-center justify-end gap-1 px-2 py-1 -mr-2 rounded-lg text-sky-400 hover:text-sky-300 hover:bg-sky-500/10 transition-colors font-medium underline decoration-sky-500/40 underline-offset-2 print:no-underline print:text-black"
                          title="Ver detalle de ventas"
                        >
                          <span>{fmtGs(row.totalSalesGs)}</span>
                          <ExternalLink className="w-3 h-3 opacity-70 print:hidden" />
                        </button>
                      </td>

                      {/* Rentabilidad */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        <div
                          className={`font-bold ${
                            row.profitabilityGs > 0.5
                              ? "text-emerald-400 print:text-emerald-800"
                              : row.profitabilityGs < -0.5
                              ? "text-rose-400 print:text-rose-700"
                              : "text-zinc-300 print:text-black"
                          }`}
                        >
                          {row.profitabilityGs > 0.5 ? "+" : ""}
                          {fmtGs(row.profitabilityGs)}
                        </div>
                        {row.cameraStockKg >= 0.2 && (
                          <div className="purchases-print-sub text-[10px] text-amber-400/90 print:text-gray-600 font-sans">
                            Cámara: {fmtNum(row.cameraStockKg)} kg ({fmtGs(row.cameraStockCostGs)})
                          </div>
                        )}
                        {row.liveStockCostGs > 1 && (
                          <div className="purchases-print-sub text-[10px] text-amber-400/90 print:text-gray-600 font-sans">
                            En pie: {row.liveStockPendingHeads} cbz ({fmtGs(row.liveStockCostGs)})
                          </div>
                        )}
                      </td>

                      {/* UT/COMPRA */}
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            row.utCompraPercent > 0.005
                              ? "text-emerald-400 print:text-emerald-800"
                              : row.utCompraPercent < -0.005
                              ? "text-rose-400 print:text-rose-700"
                              : "text-zinc-400 print:text-black"
                          }`}
                        >
                          {row.utCompraPercent > 0.005 ? "+" : ""}
                          {row.utCompraPercent.toFixed(2)}%
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {filteredRows.length > 0 && (
              <tfoot className="bg-zinc-950 print:bg-gray-100 border-t-2 border-zinc-700 print:border-gray-400 font-bold text-zinc-100 print:text-black">
                <tr>
                  <td colSpan={4} className="px-3 py-4 uppercase text-xs">
                    Totales del Período ({totals.batchCount} lotes)
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap">
                    {fmtNum(totals.totalPurchaseWeightKg)} kg
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap">
                    {totals.totalSlaughterWeightKg > 0
                      ? `${fmtNum(totals.totalSlaughterWeightKg)} kg`
                      : "-"}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap text-emerald-400 print:text-black">
                    {totals.globalYieldPercent !== null
                      ? `${totals.globalYieldPercent.toFixed(2)}%`
                      : "-"}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap text-zinc-400">
                    {totals.totalPurchaseWeightKg > 0
                      ? fmtGs(
                          totals.totalPurchaseAmountGs /
                            totals.totalPurchaseWeightKg
                        )
                      : "-"}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap">
                    {fmtGs(totals.totalPurchaseAmountGs)}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap text-rose-400 print:text-black">
                    {fmtGs(totals.totalExpensesGs)}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap text-sky-400 print:text-black">
                    {fmtGs(totals.totalSalesGs)}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap">
                    <div
                      className={
                        totals.totalProfitabilityGs >= 0
                          ? "text-emerald-400 print:text-emerald-800"
                          : "text-rose-400 print:text-rose-700"
                      }
                    >
                      {totals.totalProfitabilityGs > 0.5 ? "+" : ""}
                      {fmtGs(totals.totalProfitabilityGs)}
                    </div>
                    {totals.totalRemainingStockCostGs > 1 && (
                      <div className="purchases-print-sub text-[10px] font-normal text-zinc-400 print:text-gray-600">
                        Stock a costo: {fmtGs(totals.totalRemainingStockCostGs)}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-4 text-right font-mono whitespace-nowrap">
                    <span
                      className={
                        totals.globalUtCompraPercent >= 0
                          ? "text-emerald-400 print:text-emerald-800"
                          : "text-rose-400 print:text-rose-700"
                      }
                    >
                      {totals.globalUtCompraPercent > 0.005 ? "+" : ""}
                      {totals.globalUtCompraPercent.toFixed(2)}%
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* PANTALLITA FLOTANTE EMERGENTE: DETALLE DE GASTOS VINCULADOS */}
      {expensesModalRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm print:hidden"
          onClick={() => setExpensesModalRow(null)}
        >
          <div
            className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-zinc-800 flex items-start justify-between bg-zinc-900/60">
              <div>
                <h3 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                  <Receipt className="w-5 h-5 text-rose-400" />
                  Detalle de Gastos Vinculados — Lote #
                  {String(expensesModalRow.batchNumber).padStart(4, "0")} (
                  {expensesModalRow.categoryName})
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Proveedor: {expensesModalRow.providerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpensesModalRow(null)}
                className="p-2 text-zinc-400 hover:text-zinc-100 bg-zinc-900 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {expensesModalRow.isProportional && (
                <div className="bg-cyan-950/30 border border-cyan-500/30 rounded-xl p-4 text-xs space-y-1.5">
                  <p className="font-bold text-cyan-300 uppercase tracking-wide">
                    Cálculo de Proporcionalidad ({expensesModalRow.batchCategoryCount} categorías en el lote)
                  </p>
                  <p className="text-zinc-300">
                    La categoría{" "}
                    <span className="font-bold text-white">
                      {expensesModalRow.categoryName}
                    </span>{" "}
                    tiene una compra de{" "}
                    <span className="font-mono font-bold text-emerald-400">
                      {fmtGs(expensesModalRow.purchaseAmountGs)}
                    </span>{" "}
                    sobre el total del lote de{" "}
                    <span className="font-mono font-bold text-zinc-100">
                      {fmtGs(expensesModalRow.batchTotalPurchaseGs)}
                    </span>
                    , representando el{" "}
                    <span className="font-mono font-bold text-cyan-300">
                      {expensesModalRow.sharePercent.toFixed(2)}%
                    </span>{" "}
                    ({expensesModalRow.proportionBasis}).
                  </p>
                  <p className="text-zinc-400">
                    Gastos totales del Lote #
                    {String(expensesModalRow.batchNumber).padStart(4, "0")}:{" "}
                    <span className="font-mono text-zinc-200 font-semibold">
                      {fmtGs(expensesModalRow.batchTotalExpensesGs)}
                    </span>{" "}
                    × {expensesModalRow.sharePercent.toFixed(2)}% ={" "}
                    <span className="font-mono text-rose-400 font-bold">
                      {fmtGs(expensesModalRow.linkedExpensesGs)}
                    </span>
                  </p>
                </div>
              )}

              {expensesModalRow.expensesPopupItems.length === 0 ? (
                <div className="py-10 text-center text-zinc-500 text-sm bg-zinc-900/30 rounded-xl border border-zinc-800/50">
                  Este lote no tiene gastos vinculados registrados.
                </div>
              ) : (
                <div className="border border-zinc-800 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Fecha</th>
                        <th className="px-4 py-3 font-semibold">Categoría</th>
                        <th className="px-4 py-3 font-semibold">
                          Proveedor / Detalle
                        </th>
                        {expensesModalRow.isProportional && (
                          <th className="px-4 py-3 font-semibold text-right">
                            Total Lote
                          </th>
                        )}
                        <th className="px-4 py-3 font-semibold text-right">
                          {expensesModalRow.isProportional
                            ? `Asignado (${expensesModalRow.sharePercent.toFixed(1)}%)`
                            : "Monto"}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800 text-zinc-200">
                      {expensesModalRow.expensesPopupItems.map((exp) => (
                        <tr key={exp.id} className="hover:bg-zinc-900/50">
                          <td className="px-4 py-3 whitespace-nowrap text-zinc-400">
                            {exp.dateLabel}
                          </td>
                          <td className="px-4 py-3 font-medium">
                            {exp.categoryName}
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-zinc-200">{exp.providerName}</div>
                            {exp.description && exp.description !== "-" && (
                              <div className="text-xs text-zinc-500">
                                {exp.description}
                              </div>
                            )}
                          </td>
                          {expensesModalRow.isProportional && (
                            <td className="px-4 py-3 text-right font-mono text-zinc-400 whitespace-nowrap">
                              {fmtGs(exp.fullAmountGs)}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right font-mono font-bold text-rose-400 whitespace-nowrap">
                            {fmtGs(exp.allocatedAmountGs)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-zinc-900/80 border-t border-zinc-800 font-bold">
                      <tr>
                        <td colSpan={3} className="px-4 py-3 text-right text-zinc-300">
                          Total Gastos:
                        </td>
                        {expensesModalRow.isProportional && (
                          <td className="px-4 py-3 text-right font-mono text-zinc-300">
                            {fmtGs(expensesModalRow.batchTotalExpensesGs)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right font-mono text-rose-400">
                          {fmtGs(expensesModalRow.linkedExpensesGs)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PANTALLITA FLOTANTE EMERGENTE: DETALLE DE VENTAS */}
      {salesModalRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm print:hidden"
          onClick={() => setSalesModalRow(null)}
        >
          <div
            className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-zinc-800 flex items-start justify-between bg-zinc-900/60">
              <div>
                <h3 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                  <CircleDollarSign className="w-5 h-5 text-emerald-400" />
                  Detalle de Ventas — Lote #
                  {String(salesModalRow.batchNumber).padStart(4, "0")} (
                  {salesModalRow.categoryName})
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Proveedor del lote: {salesModalRow.providerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSalesModalRow(null)}
                className="p-2 text-zinc-400 hover:text-zinc-100 bg-zinc-900 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto">
              {/* 1. Ventas Directas de la Categoría */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Ventas de {salesModalRow.categoryName} (
                  {fmtNum(salesModalRow.directSoldKg)} kg vendidos)
                </h4>

                {salesModalRow.directSalesPopupItems.length === 0 ? (
                  <div className="py-6 text-center text-zinc-500 text-sm bg-zinc-900/30 rounded-xl border border-zinc-800/50">
                    No se registraron ventas de {salesModalRow.categoryName} para
                    este lote aún.
                  </div>
                ) : (
                  <div className="border border-zinc-800 rounded-xl overflow-hidden">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Fecha</th>
                          <th className="px-4 py-3 font-semibold">Factura</th>
                          <th className="px-4 py-3 font-semibold">Cliente</th>
                          <th className="px-4 py-3 font-semibold text-right">
                            Cantidad
                          </th>
                          <th className="px-4 py-3 font-semibold text-right">
                            Precio Unit.
                          </th>
                          <th className="px-4 py-3 font-semibold text-right">
                            Subtotal
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800 text-zinc-200">
                        {salesModalRow.directSalesPopupItems.map((s) => (
                          <tr key={s.id} className="hover:bg-zinc-900/50">
                            <td className="px-4 py-3 whitespace-nowrap text-zinc-400">
                              {s.dateLabel}
                            </td>
                            <td className="px-4 py-3 font-mono whitespace-nowrap">
                              {s.invoiceNumber}
                            </td>
                            <td className="px-4 py-3 font-medium">
                              {s.clientName}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {fmtNum(s.quantityKg)} kg
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-zinc-400 whitespace-nowrap">
                              {fmtGs(s.unitPriceGs)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                              {fmtGs(s.totalGs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-zinc-900/80 border-t border-zinc-800 font-bold">
                        <tr>
                          <td
                            colSpan={3}
                            className="px-4 py-3 text-right text-zinc-300"
                          >
                            Subtotal {salesModalRow.categoryName}:
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-zinc-200">
                            {fmtNum(salesModalRow.directSoldKg)} kg
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-zinc-400">
                            {salesModalRow.directSoldKg > 0
                              ? fmtGs(
                                  salesModalRow.directSalesGs /
                                    salesModalRow.directSoldKg
                                )
                              : "-"}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-emerald-400">
                            {fmtGs(salesModalRow.directSalesGs)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              {/* 2. Ventas de Menudencias del Lote (si existen) */}
              {salesModalRow.menudenciasPopupItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                      Ventas de Menudencias del Lote
                      {salesModalRow.isProportional
                        ? ` (Prorrateadas al ${salesModalRow.sharePercent.toFixed(2)}%)`
                        : " (100% asignadas)"}
                    </h4>
                    {salesModalRow.isProportional && (
                      <span className="text-xs text-zinc-400">
                        Total menudencias del lote:{" "}
                        <span className="font-mono text-zinc-200 font-semibold">
                          {fmtGs(salesModalRow.batchMenudenciasSalesGs)}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="border border-zinc-800 rounded-xl overflow-hidden">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Fecha</th>
                          <th className="px-4 py-2.5 font-semibold">Factura</th>
                          <th className="px-4 py-2.5 font-semibold">Cliente</th>
                          <th className="px-4 py-2.5 font-semibold text-right">
                            Unid.
                          </th>
                          {salesModalRow.isProportional && (
                            <th className="px-4 py-2.5 font-semibold text-right">
                              Total Lote
                            </th>
                          )}
                          <th className="px-4 py-2.5 font-semibold text-right">
                            {salesModalRow.isProportional
                              ? `Asignado (${salesModalRow.sharePercent.toFixed(1)}%)`
                              : "Subtotal"}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800 text-zinc-200">
                        {salesModalRow.menudenciasPopupItems.map((m) => (
                          <tr key={m.id} className="hover:bg-zinc-900/50">
                            <td className="px-4 py-2.5 text-zinc-400 whitespace-nowrap">
                              {m.dateLabel}
                            </td>
                            <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                              {m.invoiceNumber}
                            </td>
                            <td className="px-4 py-2.5">{m.clientName}</td>
                            <td className="px-4 py-2.5 text-right font-mono">
                              {fmtNum(m.quantityUn)} UN
                            </td>
                            {salesModalRow.isProportional && (
                              <td className="px-4 py-2.5 text-right font-mono text-zinc-400">
                                {fmtGs(m.fullTotalGs)}
                              </td>
                            )}
                            <td className="px-4 py-2.5 text-right font-mono font-bold text-cyan-400">
                              {fmtGs(m.allocatedTotalGs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Resumen Total Ventas + Stock Restante */}
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs text-zinc-400 space-y-1">
                  {salesModalRow.cameraStockKg >= 0.2 && (
                    <p>
                      Stock restante en cámara:{" "}
                      <span className="font-mono font-semibold text-amber-400">
                        {fmtNum(salesModalRow.cameraStockKg)} kg (
                        {fmtGs(salesModalRow.cameraStockCostGs)} a costo)
                      </span>
                    </p>
                  )}
                  {salesModalRow.liveStockCostGs > 1 && (
                    <p>
                      Pendiente en pie sin faenar:{" "}
                      <span className="font-mono font-semibold text-amber-400">
                        {salesModalRow.liveStockPendingHeads} cbz (
                        {fmtGs(salesModalRow.liveStockCostGs)} a costo)
                      </span>
                    </p>
                  )}
                </div>
                <div className="text-right ml-auto">
                  <p className="text-xs text-zinc-400 uppercase">
                    Total Ventas de la Línea
                  </p>
                  <p className="text-xl font-bold font-mono text-emerald-400">
                    {fmtGs(salesModalRow.totalSalesGs)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
