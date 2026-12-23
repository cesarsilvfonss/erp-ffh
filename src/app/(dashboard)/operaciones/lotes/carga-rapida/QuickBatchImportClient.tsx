"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  UploadCloud,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  RefreshCw,
  Store,
  Factory,
  Receipt,
  CircleDollarSign,
  Package,
  TrendingUp,
  UserPlus,
  FileText,
  Sparkles,
} from "lucide-react";
import {
  validateBatchExcelAction,
  confirmBatchExcelImportAction,
  ConfirmBatchExcelResponse,
} from "@/actions/batchImport";
import type {
  BatchImportPreview,
  ImportIssue,
  ImportSection,
} from "@/lib/excel-batch-import";

const SECTION_LABELS: Record<ImportSection, string> = {
  ARCHIVO: "Archivo Excel",
  PARAMETROS: "Parámetros Generales",
  COMPRA: "Detalle de Compra",
  FAENA: "Detalle de Faena",
  GASTOS: "Gastos",
  VENTAS: "Ventas",
};

function fmtGs(n: number): string {
  return `₲ ${Math.round(n || 0).toLocaleString("es-PY")}`;
}

function fmtNum(n: number, maxDecimals = 2): string {
  return Number(n || 0).toLocaleString("es-PY", {
    maximumFractionDigits: maxDecimals,
  });
}

function fmtYmd(ymd: string | null): string {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

export function QuickBatchImportClient() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validating, setValidating] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [errors, setErrors] = useState<ImportIssue[]>([]);
  const [warnings, setWarnings] = useState<ImportIssue[]>([]);
  const [preview, setPreview] = useState<BatchImportPreview | null>(null);
  const [createdResult, setCreatedResult] =
    useState<ConfirmBatchExcelResponse["created"] | null>(null);

  async function processFile(file: File) {
    setSelectedFile(file);
    setCreatedResult(null);
    setErrors([]);
    setWarnings([]);
    setPreview(null);

    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setErrors([
        {
          section: "ARCHIVO",
          message:
            "El archivo debe estar en formato Excel moderno (.xlsx). Descargue la Plantilla Padrón oficial arriba a la derecha.",
        },
      ]);
      return;
    }

    setValidating(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await validateBatchExcelAction(fd);
      setErrors(res.errors || []);
      setWarnings(res.warnings || []);
      setPreview(res.valid ? res.preview : null);
    } catch (err: unknown) {
      setErrors([
        {
          section: "ARCHIVO",
          message:
            err instanceof Error
              ? err.message
              : "Error de conexión al analizar el archivo.",
        },
      ]);
    } finally {
      setValidating(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  function handleReset() {
    setSelectedFile(null);
    setErrors([]);
    setWarnings([]);
    setPreview(null);
    setCreatedResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleConfirmImport() {
    if (!selectedFile || !preview || confirming) return;
    setConfirming(true);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      const res = await confirmBatchExcelImportAction(fd);

      if (res.success && res.created) {
        setCreatedResult(res.created);
        setPreview(null);
      } else if (res.errors && res.errors.length > 0) {
        setErrors(res.errors);
        setPreview(null);
      } else {
        setErrors([
          {
            section: "ARCHIVO",
            message: res.error || "No se pudo completar la importación.",
          },
        ]);
      }
    } catch (err: unknown) {
      setErrors([
        {
          section: "ARCHIVO",
          message:
            err instanceof Error
              ? err.message
              : "Error inesperado al confirmar la importación.",
        },
      ]);
    } finally {
      setConfirming(false);
    }
  }

  // Agrupar errores por sección
  const errorsBySection = errors.reduce(
    (acc, issue) => {
      if (!acc[issue.section]) acc[issue.section] = [];
      acc[issue.section].push(issue);
      return acc;
    },
    {} as Record<ImportSection, ImportIssue[]>
  );

  return (
    <div className="space-y-6 pb-12">
      {/* CABECERA */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            href="/operaciones/lotes"
            className="p-2.5 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-zinc-100 flex items-center gap-2">
              <FileSpreadsheet className="w-6 h-6 text-emerald-400" />
              Carga Rápida de Lote (Excel Padrón)
            </h1>
            <p className="text-zinc-400 text-sm mt-1">
              Sube la planilla padrón para validar y registrar automáticamente Compra, Faena, Gastos y Ventas.
            </p>
          </div>
        </div>

        <a
          href="/api/lotes/plantilla-excel"
          download
          className="inline-flex items-center justify-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-emerald-400 border border-emerald-500/30 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors shadow-sm"
        >
          <Download className="w-4 h-4" />
          Descargar Plantilla Padrón (.xlsx)
        </a>
      </div>

      {/* PANTALLA DE ÉXITO POST-IMPORTACIÓN */}
      {createdResult && (
        <div className="bg-emerald-950/20 border border-emerald-500/40 rounded-2xl p-8 text-center space-y-6 shadow-[0_0_30px_rgba(16,185,129,0.08)]">
          <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9 text-emerald-400" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-zinc-100">
              ¡Lote #{String(createdResult.batchNumber).padStart(4, "0")} importado con éxito!
            </h2>
            <p className="text-zinc-400 text-sm max-w-xl mx-auto">
              Se registró el Lote Interno{" "}
              <span className="text-emerald-400 font-semibold">
                {createdResult.internalLot}
              </span>
              , junto con su liquidación de compra, faena/inventario,{" "}
              <span className="text-zinc-200 font-medium">
                {createdResult.expensesCount} gasto(s)
              </span>{" "}
              y{" "}
              <span className="text-zinc-200 font-medium">
                {createdResult.salesCount} venta(s)
              </span>
              .
            </p>
            {createdResult.createdProviderName && (
              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 inline-block px-3 py-1 rounded-full mt-2">
                Proveedor creado automáticamente: {createdResult.createdProviderName}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href={`/operaciones/lotes/reporte?batchId=${createdResult.batchId}`}
              className="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-zinc-950 font-bold px-6 py-2.5 rounded-xl transition-colors shadow-lg shadow-emerald-500/20"
            >
              <FileText className="w-4 h-4" />
              Ver Reporte Completo del Lote
            </Link>
            <Link
              href={`/operaciones/lotes/${createdResult.batchId}`}
              className="inline-flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 font-medium px-5 py-2.5 rounded-xl transition-colors"
            >
              Ver Ficha de Compra
            </Link>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium px-5 py-2.5 rounded-xl transition-colors"
            >
              <UploadCloud className="w-4 h-4" />
              Importar otro archivo
            </button>
          </div>
        </div>
      )}

      {/* ZONA DE SUBIDA DE ARCHIVO */}
      {!createdResult && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !validating && !confirming && fileInputRef.current?.click()}
          className={`cursor-pointer border-2 border-dashed rounded-2xl p-8 text-center transition-all ${
            isDragging
              ? "border-emerald-400 bg-emerald-500/10"
              : selectedFile
                ? "border-zinc-700 bg-zinc-900/60 hover:border-emerald-500/50"
                : "border-zinc-800 bg-zinc-900/40 hover:border-emerald-500/50 hover:bg-zinc-900/70"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFileChange}
            className="hidden"
          />

          {validating ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <div className="w-10 h-10 border-3 border-emerald-500/30 border-t-emerald-400 rounded-full animate-spin" />
              <p className="text-zinc-200 font-medium">
                Validando estructura, catálogos, stock y cálculos del Excel...
              </p>
            </div>
          ) : selectedFile ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 max-w-2xl mx-auto">
              <div className="flex items-center gap-3 text-left">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                  <FileSpreadsheet className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-zinc-100 font-semibold">{selectedFile.name}</p>
                  <p className="text-xs text-zinc-500">
                    {(selectedFile.size / 1024).toFixed(1)} KB — Haz clic aquí o arrastra otro archivo para reemplazarlo
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void processFile(selectedFile);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Re-validar
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReset();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 transition-colors"
                >
                  Quitar
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 py-4">
              <div className="w-12 h-12 rounded-2xl bg-zinc-800/80 border border-zinc-700 flex items-center justify-center mx-auto text-emerald-400">
                <UploadCloud className="w-6 h-6" />
              </div>
              <div>
                <p className="text-zinc-200 font-semibold">
                  Arrastra tu archivo Excel Padrón (.xlsx) aquí o haz clic para seleccionarlo
                </p>
                <p className="text-zinc-500 text-xs mt-1">
                  El sistema verificará todos los datos y te mostrará un resumen completo antes de guardar cualquier registro.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PANEL DE ERRORES BLOQUEANTES */}
      {errors.length > 0 && (
        <div className="bg-rose-950/25 border border-rose-500/40 rounded-2xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <XCircle className="w-6 h-6 text-rose-400 flex-shrink-0 mt-0.5" />
            <div>
              <h2 className="text-lg font-bold text-rose-300">
                Importación bloqueada: se detectaron {errors.length}{" "}
                {errors.length === 1 ? "error" : "errores"} en el archivo
              </h2>
              <p className="text-sm text-rose-200/80 mt-0.5">
                No se realizó ningún registro en el sistema. Corrija los siguientes puntos en su Excel y vuelva a subirlo:
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {(Object.keys(errorsBySection) as ImportSection[]).map((sec) => (
              <div
                key={sec}
                className="bg-zinc-950/70 border border-rose-500/20 rounded-xl p-4 space-y-2"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-rose-400">
                  {SECTION_LABELS[sec]} ({errorsBySection[sec].length})
                </h3>
                <ul className="space-y-1.5 text-sm text-zinc-200">
                  {errorsBySection[sec].map((err, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-rose-400 font-bold">•</span>
                      <span>
                        {err.row && (
                          <span className="inline-block font-mono text-xs bg-rose-500/15 text-rose-300 border border-rose-500/30 px-1.5 py-0.5 rounded mr-2">
                            Fila {err.row}
                          </span>
                        )}
                        {err.field && (
                          <span className="font-semibold text-zinc-100 mr-1.5">
                            [{err.field}]
                          </span>
                        )}
                        {err.message}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RESUMEN DE VERIFICACIÓN PRE-IMPORTACIÓN */}
      {preview && errors.length === 0 && (
        <div className="space-y-6">
          {/* Banner de verificación lista */}
          <div className="bg-emerald-950/20 border border-emerald-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <h2 className="font-bold text-emerald-300">
                  Archivo validado sin errores — Verifique el resumen antes de confirmar
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Revise que las cantidades, montos, gastos y ventas coincidan con su liquidación. Nada se guardará hasta pulsar &ldquo;Confirmar y Registrar Lote&rdquo;.
                </p>
              </div>
            </div>
          </div>

          {/* Advertencias / Acciones automáticas (ej. Nuevo Proveedor por RUC) */}
          {warnings.length > 0 && (
            <div className="bg-amber-950/25 border border-amber-500/30 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4" />
                Avisos importantes a tener en cuenta al confirmar:
              </div>
              <ul className="space-y-1 text-sm text-amber-100/90 pl-6 list-disc">
                {warnings.map((w, i) => (
                  <li key={i}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 1. PARÁMETROS GENERALES */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-4">
              1. Parámetros Generales del Lote
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
              <div>
                <p className="text-xs text-zinc-500">Lote Interno</p>
                <p className="font-bold text-emerald-400 text-base">
                  #{preview.general.internalLot}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-500">Modalidad</p>
                <p className="font-semibold text-zinc-100">
                  {preview.general.modeLabel}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-500">Fecha Compra</p>
                <p className="font-medium text-zinc-200">
                  {fmtYmd(preview.general.purchaseDateYmd)}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-500">Fecha Faena</p>
                <p className="font-medium text-zinc-200">
                  {fmtYmd(preview.general.slaughterDateYmd)}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-500">Proveedor (Ganadero)</p>
                <p className="font-semibold text-zinc-100 flex items-center gap-1.5 flex-wrap">
                  <span>{preview.general.provider.legalName}</span>
                  {preview.general.provider.willCreate && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded">
                      <UserPlus className="w-3 h-3" /> NUEVO
                    </span>
                  )}
                </p>
                {preview.general.provider.ruc && (
                  <p className="text-xs text-zinc-500">
                    RUC: {preview.general.provider.ruc}
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-zinc-500">Lugar de Faena</p>
                <p className="font-medium text-zinc-200">
                  {preview.general.slaughterhouse?.legalName ?? "—"}
                </p>
                {preview.general.discountPercent > 0 && (
                  <p className="text-xs text-amber-400">
                    Desbaste: {preview.general.discountPercent}%
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* TARJETAS KPI RESUMEN */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4">
              <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium mb-1">
                <Store className="w-4 h-4 text-emerald-400" />
                Total Compra
              </div>
              <p className="text-lg font-bold text-zinc-100 font-mono">
                {fmtGs(preview.purchase.totalAmount)}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {preview.purchase.totalHeads} cbz ·{" "}
                {fmtNum(preview.purchase.totalLiquidWeight)} kg
              </p>
            </div>

            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4">
              <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium mb-1">
                <Factory className="w-4 h-4 text-cyan-400" />
                Faena / Rendimiento
              </div>
              <p className="text-lg font-bold text-zinc-100 font-mono">
                {preview.slaughter.hasSlaughter
                  ? `${fmtNum(preview.slaughter.totalCarcassWeight)} kg`
                  : "Sin Faena"}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {preview.slaughter.hasSlaughter
                  ? `Rend: ${preview.slaughter.overallYieldPercent.toFixed(2)}% · Menud: ${preview.slaughter.totalMenudencias} un.`
                  : preview.general.mode === "VENTA_EN_PIE"
                    ? "Venta directa en pie"
                    : "Quedará listo para faenar"}
              </p>
            </div>

            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4">
              <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium mb-1">
                <Receipt className="w-4 h-4 text-rose-400" />
                Total Gastos
              </div>
              <p className="text-lg font-bold text-rose-400 font-mono">
                {fmtGs(preview.expenses.totalAmount)}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {preview.expenses.rows.length} concepto(s) con monto
              </p>
            </div>

            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4">
              <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium mb-1">
                <CircleDollarSign className="w-4 h-4 text-emerald-400" />
                Total Ventas (Bruto)
              </div>
              <p className="text-lg font-bold text-emerald-400 font-mono">
                {fmtGs(preview.sales.totalGrossRevenue)}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {preview.sales.groupedSales.length} venta(s) ·{" "}
                {fmtNum(preview.sales.totalMeatKgSold)} kg carne
              </p>
            </div>

            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4">
              <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium mb-1">
                <Package className="w-4 h-4 text-amber-400" />
                Saldo en Cámara
              </div>
              <p className="text-lg font-bold text-amber-400 font-mono">
                {fmtGs(preview.financialSummary.remainingStockValue)}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {preview.stockSummary
                  .map((s) => `${fmtNum(s.remainingStock)} ${s.unit} ${s.itemName}`)
                  .join(" · ") || "Sin stock remanente"}
              </p>
            </div>
          </div>

          {/* DETALLE TABULAR: COMPRA Y FAENA */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 2. DETALLE DE COMPRA */}
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex justify-between items-center">
                <h3 className="font-semibold text-zinc-200 text-sm">
                  2. Detalle de Compra (Cuenta por Pagar)
                </h3>
                <span className="text-xs font-mono text-emerald-400 font-bold">
                  {fmtGs(preview.purchase.totalAmount)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950/60 text-zinc-400">
                    <tr>
                      <th className="px-3 py-2.5">Clasificación</th>
                      <th className="px-3 py-2.5 text-right">Cant.</th>
                      <th className="px-3 py-2.5 text-right">KG Líquidos</th>
                      <th className="px-3 py-2.5 text-right">Precio/KG</th>
                      <th className="px-3 py-2.5 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                    {preview.purchase.rows.map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2.5 font-medium">{r.itemName}</td>
                        <td className="px-3 py-2.5 text-right">{r.heads}</td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {fmtNum(r.liquidWeight)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {fmtGs(r.pricePerKg)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-400">
                          {fmtGs(r.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 3. DETALLE DE FAENA Y STOCK */}
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex justify-between items-center">
                <h3 className="font-semibold text-zinc-200 text-sm">
                  3. Faena e Inventario del Lote
                </h3>
                {preview.slaughter.hasSlaughter && (
                  <span className="text-xs text-cyan-400 font-semibold">
                    {preview.slaughter.totalHeads * 2} medias reses
                  </span>
                )}
              </div>
              {preview.stockSummary.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500">
                  El archivo no incluye Detalle de Faena; el lote quedará cerrado en Compra y disponible en el módulo de Faena.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-950/60 text-zinc-400">
                      <tr>
                        <th className="px-3 py-2.5">Artículo</th>
                        <th className="px-3 py-2.5 text-right">Producido</th>
                        <th className="px-3 py-2.5 text-right">Costo Unit.</th>
                        <th className="px-3 py-2.5 text-right">Vendido</th>
                        <th className="px-3 py-2.5 text-right">En Cámara</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                      {preview.stockSummary.map((st, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2.5 font-medium">{st.itemName}</td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {fmtNum(st.initialStock)} {st.unit}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-zinc-400">
                            {fmtGs(st.unitCost)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-emerald-400">
                            {fmtNum(st.soldQuantity)} {st.unit}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-amber-400">
                            {fmtNum(st.remainingStock)} {st.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* DETALLE TABULAR: GASTOS Y VENTAS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 4. GASTOS */}
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex justify-between items-center">
                <h3 className="font-semibold text-zinc-200 text-sm">
                  4. Gastos del Lote ({fmtYmd(preview.expenses.dateYmd)})
                </h3>
                <span className="text-xs font-mono text-rose-400 font-bold">
                  {fmtGs(preview.expenses.totalAmount)}
                </span>
              </div>
              {preview.expenses.rows.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500">
                  No hay gastos con monto mayor a 0 en este archivo.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-950/60 text-zinc-400 sticky top-0">
                      <tr>
                        <th className="px-3 py-2.5">Categoría</th>
                        <th className="px-3 py-2.5">Proveedor</th>
                        <th className="px-3 py-2.5 text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                      {preview.expenses.rows.map((e, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-medium">{e.categoryName}</td>
                          <td className="px-3 py-2 text-zinc-400">
                            {e.providerName}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-rose-400 font-semibold">
                            {fmtGs(e.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 5. VENTAS */}
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex justify-between items-center">
                <h3 className="font-semibold text-zinc-200 text-sm">
                  5. Ventas y Cuentas por Cobrar ({preview.sales.groupedSales.length})
                </h3>
                <span className="text-xs font-mono text-emerald-400 font-bold">
                  {fmtGs(preview.sales.totalGrossRevenue)}
                </span>
              </div>
              {preview.sales.groupedSales.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500">
                  No se incluyeron ventas en este archivo.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-950/60 text-zinc-400 sticky top-0">
                      <tr>
                        <th className="px-3 py-2.5">Fecha / Comp.</th>
                        <th className="px-3 py-2.5">Cliente</th>
                        <th className="px-3 py-2.5">Detalle</th>
                        <th className="px-3 py-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                      {preview.sales.groupedSales.map((s, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div>{fmtYmd(s.dateYmd)}</div>
                            <div className="text-[10px] font-mono text-zinc-500">
                              {s.invoiceNumber || "S/N"}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-medium">
                            <div>{s.clientName}</div>
                            {(s.ivaRetention > 0 || s.rentRetention > 0) && (
                              <div className="text-[10px] text-amber-400">
                                Neto c/ ret.: {fmtGs(s.netAmount)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-zinc-300">
                            {s.items.map((it, j) => (
                              <div key={j}>
                                {it.itemName}: {fmtNum(it.quantity)} {it.unit} ×{" "}
                                {fmtGs(it.unitPrice)}
                              </div>
                            ))}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-400 whitespace-nowrap">
                            {fmtGs(s.grossAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* 6. ANÁLISIS FINAL COMPARATIVO */}
          <div className="bg-zinc-900/70 border border-emerald-500/25 rounded-xl p-5">
            <h3 className="text-sm font-bold text-emerald-400 flex items-center gap-2 mb-4">
              <TrendingUp className="w-4 h-4" />
              6. Análisis Final del Lote (Comparativo Planilla vs Contabilidad ERP)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-4 space-y-2">
                <p className="text-xs font-semibold uppercase text-zinc-400 mb-2">
                  Cuadro Análisis Final (Ventas − Compra − Gastos)
                </p>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Compra Total:</span>
                  <span className="font-mono text-zinc-200">
                    {fmtGs(preview.financialSummary.totalPurchase)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Gastos Totales:</span>
                  <span className="font-mono text-rose-400">
                    {fmtGs(preview.financialSummary.totalExpenses)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Ventas Totales:</span>
                  <span className="font-mono text-emerald-400">
                    {fmtGs(preview.financialSummary.totalSalesGross)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-zinc-800 font-bold">
                  <span className="text-zinc-100">Diferencia Neta Planilla:</span>
                  <span
                    className={`font-mono ${
                      preview.financialSummary.cashFlowDifference >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {fmtGs(preview.financialSummary.cashFlowDifference)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-zinc-500 pt-1">
                  <span>
                    UT/Ventas:{" "}
                    {preview.financialSummary.utOverSalesPercent !== null
                      ? `${preview.financialSummary.utOverSalesPercent.toFixed(2)}%`
                      : "0.00%"}
                  </span>
                  <span>
                    UT/Compras:{" "}
                    {preview.financialSummary.utOverPurchasePercent !== null
                      ? `${preview.financialSummary.utOverPurchasePercent.toFixed(2)}%`
                      : "0.00%"}
                  </span>
                </div>
              </div>

              <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-4 space-y-2">
                <p className="text-xs font-semibold uppercase text-zinc-400 mb-2">
                  Resultado Contable Realizado en ERP
                </p>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Ingresos por Ventas:</span>
                  <span className="font-mono text-emerald-400">
                    {fmtGs(preview.sales.totalGrossRevenue)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">(-) Costo Mercadería Vendida:</span>
                  <span className="font-mono text-rose-400">
                    -{fmtGs(preview.sales.totalCostOfGoodsSold)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">(-) Gastos del Lote:</span>
                  <span className="font-mono text-rose-400">
                    -{fmtGs(preview.expenses.totalAmount)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-zinc-800 font-bold">
                  <span className="text-zinc-100">Resultado Neto Realizado:</span>
                  <span
                    className={`font-mono ${
                      preview.financialSummary.realizedNetProfit >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {fmtGs(preview.financialSummary.realizedNetProfit)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-amber-400 pt-1">
                  <span>Stock remanente valorizado en cámara:</span>
                  <span className="font-mono font-semibold">
                    {fmtGs(preview.financialSummary.remainingStockValue)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* BARRA DE ACCIÓN FINAL */}
          <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-4 border-t border-zinc-800">
            <button
              type="button"
              onClick={handleReset}
              disabled={confirming}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-medium transition-colors disabled:opacity-50"
            >
              Cancelar / Cambiar Archivo
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={confirming}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-zinc-950 font-bold transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-50"
            >
              {confirming ? (
                <>
                  <div className="w-5 h-5 border-2 border-zinc-950/30 border-t-zinc-950 rounded-full animate-spin" />
                  Registrando Lote Completo...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  Confirmar y Registrar Lote Completo
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
