"use client";

import React, { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  HandCoins,
  Plus,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ArrowDownLeft,
  Trash2,
  RotateCcw,
} from "lucide-react";
import { formatDatePY } from "@/lib/dates";
import { deleteSupplierAdvance, revertAdvanceApplication } from "@/actions/advances";
import { PayablePaymentModal } from "./PayablePaymentModal";
import { BulkPayablePaymentModal } from "./BulkPayablePaymentModal";
import { CreateAdvanceModal } from "./CreateAdvanceModal";
import { RefundAdvanceModal } from "./RefundAdvanceModal";

type TabType = "ALL" | "BATCH_PURCHASE" | "EXPENSE" | "LOAN" | "ADVANCES";

export function PayableList({
  payables,
  bankAccounts,
  providers = [],
  advances = [],
  userRole = "ADMINISTRATION",
  initialTab = "ALL",
}: {
  payables: any[];
  bankAccounts: any[];
  providers?: any[];
  advances?: any[];
  userRole?: string;
  initialTab?: TabType;
}) {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedPayable, setSelectedPayable] = useState<any>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [batchFilter, setBatchFilter] = useState<string>("");

  // Anticipos modales y estado
  const [isCreateAdvanceOpen, setIsCreateAdvanceOpen] = useState(false);
  const [refundingAdvance, setRefundingAdvance] = useState<any>(null);
  const [expandedAdvanceIds, setExpandedAdvanceIds] = useState<Set<string>>(new Set());
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const isAdmin = userRole === "ADMIN";

  // Mapa de saldo de anticipo disponible por proveedor
  const advanceByProvider = useMemo(() => {
    const map = new Map<string, number>();
    for (const adv of advances) {
      const rem = Math.max(0, adv.amount - adv.appliedAmount - adv.refundedAmount);
      if (rem > 0.5) {
        map.set(adv.providerId, (map.get(adv.providerId) || 0) + rem);
      }
    }
    return map;
  }, [advances]);

  const totalAdvancesAvailable = useMemo(() => {
    let total = 0;
    advanceByProvider.forEach((v) => (total += v));
    return total;
  }, [advanceByProvider]);

  const activeAdvancesCount = useMemo(
    () =>
      advances.filter((a) => a.amount - a.appliedAmount - a.refundedAmount > 0.5).length,
    [advances]
  );

  const batchOptions = Array.from(
    new Set(
      payables
        .map((p) => p.batchNumber)
        .filter((n: any) => n !== null && n !== undefined)
    )
  ).sort((a: any, b: any) => b - a) as number[];

  const filtered = payables.filter((p) => {
    const matchesSearch = p.provider.legalName
      .toLowerCase()
      .includes(searchTerm.toLowerCase());
    const matchesTab = activeTab === "ALL" || p.type === activeTab;
    const matchesBatch = !batchFilter || String(p.batchNumber) === batchFilter;
    return matchesSearch && matchesTab && matchesBatch;
  });

  const filteredAdvances = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return advances;
    return advances.filter(
      (a) =>
        a.provider?.legalName?.toLowerCase().includes(q) ||
        (a.notes && a.notes.toLowerCase().includes(q)) ||
        (a.reference && a.reference.toLowerCase().includes(q))
    );
  }, [advances, searchTerm]);

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    setSelectedIds(new Set());
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const allPendingIds = filtered
        .filter((p) => p.status !== "PAID")
        .map((p) => p.id);
      setSelectedIds(new Set(allPendingIds));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelectOne = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const toggleAdvanceExpand = (id: string) => {
    const next = new Set(expandedAdvanceIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedAdvanceIds(next);
  };

  async function handleDeleteAdvance(adv: any) {
    if (
      !confirm(
        `¿Anular el anticipo de ₲ ${Math.round(adv.amount).toLocaleString(
          "es-PY"
        )} a ${adv.provider?.legalName}?\n\nEsto eliminará también el egreso bancario asociado.`
      )
    ) {
      return;
    }
    setBusyActionId(adv.id);
    const res = await deleteSupplierAdvance(adv.id);
    setBusyActionId(null);
    if (res.success) {
      router.refresh();
    } else {
      alert(res.error || "No se pudo anular el anticipo.");
    }
  }

  async function handleRevertApplication(app: any) {
    if (
      !confirm(
        `¿Desaplicar ₲ ${Math.round(app.amount).toLocaleString(
          "es-PY"
        )} aplicados a ${app.payableLabel}?\n\nEl saldo volverá a quedar disponible en el anticipo y pendiente en la cuenta por pagar.`
      )
    ) {
      return;
    }
    setBusyActionId(app.id);
    const res = await revertAdvanceApplication(app.id);
    setBusyActionId(null);
    if (res.success) {
      router.refresh();
    } else {
      alert(res.error || "No se pudo desaplicar el anticipo.");
    }
  }

  const selectedPayablesData = payables.filter((p) => selectedIds.has(p.id));
  const totalBulkAmount = selectedPayablesData.reduce(
    (acc, p) => acc + (p.amount - p.paidAmount),
    0
  );

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100">Cuentas por Pagar</h1>
          <p className="text-zinc-400 text-sm mt-1">
            Gestión de pagos a proveedores, faena, préstamos y anticipos entregados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {totalAdvancesAvailable > 0.5 && (
            <button
              type="button"
              onClick={() => handleTabChange("ADVANCES")}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-semibold hover:bg-cyan-500/20 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-cyan-400" />
              Anticipos a favor: ₲{" "}
              {Math.round(totalAdvancesAvailable).toLocaleString("es-PY")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsCreateAdvanceOpen(true)}
            className="flex items-center gap-2 bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold px-4 py-2.5 rounded-lg text-sm transition-colors shadow-lg shadow-cyan-950/30"
          >
            <Plus className="w-4 h-4" />
            Registrar Anticipo
          </button>
        </div>
      </div>

      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden relative">
        <div className="border-b border-zinc-800">
          <div className="flex px-4 overflow-x-auto hide-scrollbar">
            {(
              ["ALL", "BATCH_PURCHASE", "EXPENSE", "LOAN", "ADVANCES"] as const
            ).map((tab) => (
              <button
                key={tab}
                onClick={() => handleTabChange(tab)}
                className={`px-4 py-4 text-sm font-medium border-b-2 whitespace-nowrap transition-colors flex items-center gap-2 ${
                  activeTab === tab
                    ? tab === "ADVANCES"
                      ? "border-cyan-400 text-cyan-300"
                      : "border-emerald-500 text-emerald-400"
                    : "border-transparent text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                }`}
              >
                {tab === "ALL" && "Todos"}
                {tab === "BATCH_PURCHASE" && "Compras de Hacienda"}
                {tab === "EXPENSE" && "Gastos Operativos"}
                {tab === "LOAN" && "Préstamos Adquiridos"}
                {tab === "ADVANCES" && (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Anticipos a Favor</span>
                    {activeAdvancesCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-cyan-500/20 text-cyan-300">
                        {activeAdvancesCount}
                      </span>
                    )}
                  </>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-4">
          <input
            type="text"
            placeholder={
              activeTab === "ADVANCES"
                ? "Buscar proveedor, concepto o referencia..."
                : "Buscar proveedor..."
            }
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500/50"
          />

          {activeTab !== "ADVANCES" && (
            <>
              <select
                value={batchFilter}
                onChange={(e) => {
                  setBatchFilter(e.target.value);
                  setSelectedIds(new Set());
                }}
                className="bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="">TODOS LOS LOTES</option>
                {batchOptions.map((n) => (
                  <option key={n} value={String(n)}>
                    LOTE #{n}
                  </option>
                ))}
              </select>

              <div className="flex-1" />

              {selectedIds.size > 0 && (
                <button
                  onClick={() => setIsBulkModalOpen(true)}
                  className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-lg shadow-emerald-900/20"
                >
                  Pagar {selectedIds.size} seleccionados (Total: ₲{" "}
                  {Math.round(totalBulkAmount).toLocaleString("es-PY")})
                </button>
              )}
            </>
          )}
        </div>

        {activeTab === "ADVANCES" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-950 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium w-8"></th>
                  <th className="px-6 py-3 font-medium">Fecha</th>
                  <th className="px-6 py-3 font-medium">Proveedor / Concepto</th>
                  <th className="px-6 py-3 font-medium">Cuenta Origen</th>
                  <th className="px-6 py-3 font-medium text-right">Entregado (₲)</th>
                  <th className="px-6 py-3 font-medium text-right">Aplicado / Dev. (₲)</th>
                  <th className="px-6 py-3 font-medium text-right">Disponible (₲)</th>
                  <th className="px-6 py-3 font-medium text-center">Estado</th>
                  <th className="px-6 py-3 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800 text-zinc-300">
                {filteredAdvances.map((adv) => {
                  const remaining = Math.max(
                    0,
                    adv.amount - adv.appliedAmount - adv.refundedAmount
                  );
                  const hasHistory =
                    (adv.applications?.length || 0) > 0 ||
                    (adv.refunds?.length || 0) > 0;
                  const isExpanded = expandedAdvanceIds.has(adv.id);
                  const canDelete =
                    isAdmin &&
                    adv.appliedAmount <= 0.01 &&
                    adv.refundedAmount <= 0.01 &&
                    !hasHistory;

                  return (
                    <React.Fragment key={adv.id}>
                      <tr className="hover:bg-zinc-800/50 transition-colors">
                        <td className="px-4 py-4">
                          {hasHistory && (
                            <button
                              type="button"
                              onClick={() => toggleAdvanceExpand(adv.id)}
                              className="text-zinc-400 hover:text-cyan-400 transition-colors"
                              title="Ver detalle de aplicaciones y devoluciones"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-zinc-300">
                          {formatDatePY(adv.date)}
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-medium text-zinc-100">
                            {adv.provider?.legalName}
                          </div>
                          {(adv.notes || adv.reference) && (
                            <div className="text-xs text-zinc-500 mt-0.5">
                              {[adv.notes, adv.reference ? `REF: ${adv.reference}` : null]
                                .filter(Boolean)
                                .join(" • ")}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4 text-zinc-400 text-xs">
                          <div className="font-medium text-zinc-300">
                            {adv.bankAccount?.bankName}
                          </div>
                          <div>{adv.method === "CASH" ? "EFECTIVO" : "TRANSFERENCIA"}</div>
                        </td>
                        <td className="px-6 py-4 text-right font-mono">
                          {Math.round(adv.amount).toLocaleString("es-PY")}
                        </td>
                        <td className="px-6 py-4 text-right font-mono text-zinc-400">
                          {Math.round(
                            adv.appliedAmount + adv.refundedAmount
                          ).toLocaleString("es-PY")}
                        </td>
                        <td className="px-6 py-4 text-right font-mono font-bold text-cyan-400">
                          {Math.round(remaining).toLocaleString("es-PY")}
                        </td>
                        <td className="px-6 py-4 text-center">
                          {remaining <= 0.5 ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Aplicado
                            </span>
                          ) : adv.status === "PARTIAL" ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                              <AlertCircle className="w-3.5 h-3.5" /> Parcial
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                              <Sparkles className="w-3.5 h-3.5" /> Disponible
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-3">
                            {remaining > 0.5 && (
                              <button
                                type="button"
                                onClick={() => setRefundingAdvance(adv)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 hover:underline"
                              >
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                                Devolución
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                disabled={busyActionId === adv.id}
                                onClick={() => handleDeleteAdvance(adv)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400 hover:text-rose-300 hover:underline disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Anular
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {hasHistory && isExpanded && (
                        <tr className="bg-zinc-950/60">
                          <td colSpan={9} className="px-10 py-4 border-l-2 border-cyan-500">
                            <div className="space-y-3 text-xs">
                              {adv.applications?.length > 0 && (
                                <div>
                                  <p className="text-zinc-400 font-semibold uppercase tracking-wider mb-1.5">
                                    Aplicaciones a Compras y Gastos
                                  </p>
                                  <div className="space-y-1.5">
                                    {adv.applications.map((app: any) => (
                                      <div
                                        key={app.id}
                                        className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2"
                                      >
                                        <div>
                                          <span className="font-medium text-zinc-200">
                                            {app.payableLabel}
                                          </span>
                                          <span className="text-zinc-500 ml-2">
                                            • {formatDatePY(app.date)}
                                          </span>
                                          {app.notes && (
                                            <span className="text-zinc-400 ml-2">
                                              • {app.notes}
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-3">
                                          <span className="font-mono font-bold text-cyan-400">
                                            ₲ {Math.round(app.amount).toLocaleString("es-PY")}
                                          </span>
                                          {isAdmin && (
                                            <button
                                              type="button"
                                              disabled={busyActionId === app.id}
                                              onClick={() => handleRevertApplication(app)}
                                              className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-medium disabled:opacity-50"
                                              title="Desaplicar este monto"
                                            >
                                              <RotateCcw className="w-3 h-3" />
                                              Desaplicar
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {adv.refunds?.length > 0 && (
                                <div>
                                  <p className="text-zinc-400 font-semibold uppercase tracking-wider mb-1.5">
                                    Devoluciones a Banco / Caja
                                  </p>
                                  <div className="space-y-1.5">
                                    {adv.refunds.map((ref: any) => (
                                      <div
                                        key={ref.id}
                                        className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2"
                                      >
                                        <div>
                                          <span className="font-medium text-zinc-200">
                                            Ingreso en {ref.bankAccount?.bankName}
                                          </span>
                                          <span className="text-zinc-500 ml-2">
                                            • {formatDatePY(ref.date)}
                                          </span>
                                          {ref.reference && (
                                            <span className="text-zinc-400 ml-2">
                                              • REF: {ref.reference}
                                            </span>
                                          )}
                                          {ref.notes && (
                                            <span className="text-zinc-400 ml-2">
                                              • {ref.notes}
                                            </span>
                                          )}
                                        </div>
                                        <span className="font-mono font-bold text-emerald-400">
                                          ₲ {Math.round(ref.amount).toLocaleString("es-PY")}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}

                {filteredAdvances.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-6 py-8 text-center text-zinc-500">
                      No hay anticipos a proveedores registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-950 text-zinc-400">
                <tr>
                  <th className="px-6 py-3 font-medium w-10">
                    <input
                      type="checkbox"
                      onChange={handleSelectAll}
                      checked={
                        selectedIds.size > 0 &&
                        selectedIds.size ===
                          filtered.filter((p) => p.status !== "PAID").length
                      }
                      className="rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500/50"
                    />
                  </th>
                  <th className="px-6 py-3 font-medium">Vencimiento</th>
                  <th className="px-6 py-3 font-medium">Proveedor</th>
                  <th className="px-6 py-3 font-medium">Tipo / Origen</th>
                  <th className="px-6 py-3 font-medium text-right">Total (₲)</th>
                  <th className="px-6 py-3 font-medium text-right">Pagado (₲)</th>
                  <th className="px-6 py-3 font-medium text-right">Saldo (₲)</th>
                  <th className="px-6 py-3 font-medium text-center">Estado</th>
                  <th className="px-6 py-3 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800 text-zinc-300">
                {filtered.map((payable) => {
                  const saldo = payable.amount - payable.paidAmount;
                  const isOverdue =
                    saldo > 0 && new Date(payable.dueDate) < new Date();
                  const isPaid = payable.status === "PAID";
                  const provAdv = advanceByProvider.get(payable.providerId) || 0;

                  return (
                    <tr
                      key={payable.id}
                      className="hover:bg-zinc-800/50 transition-colors"
                    >
                      <td className="px-6 py-4">
                        {!isPaid && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(payable.id)}
                            onChange={() => handleSelectOne(payable.id)}
                            className="rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500/50"
                          />
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col">
                          <span
                            className={`font-medium ${
                              isOverdue ? "text-rose-400" : "text-zinc-300"
                            }`}
                          >
                            {format(new Date(payable.dueDate), "dd MMM yyyy", {
                              locale: es,
                            })}
                          </span>
                          {isOverdue && (
                            <span className="text-[10px] text-rose-500 font-bold uppercase mt-0.5">
                              Vencido
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-medium text-zinc-100">
                          {payable.provider.legalName}
                        </div>
                        {!isPaid && provAdv > 0.5 && (
                          <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                            <Sparkles className="w-3 h-3 text-cyan-400" />
                            Anticipo a favor: ₲{" "}
                            {Math.round(provAdv).toLocaleString("es-PY")}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {payable.type === "LOAN" && (
                          <span className="px-2 py-1 rounded text-xs font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center gap-1 w-max">
                            <HandCoins className="w-3 h-3" /> Préstamo
                          </span>
                        )}
                        {payable.type === "BATCH_PURCHASE" && (
                          <span className="px-2 py-1 rounded text-xs font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            Compra Lote
                            {payable.batchNumber ? ` #${payable.batchNumber}` : ""}
                          </span>
                        )}
                        {payable.type === "EXPENSE" && (
                          <div className="flex flex-col items-start gap-1">
                            <span className="px-2 py-1 rounded text-xs font-bold bg-zinc-700/50 text-zinc-300 border border-zinc-600/50">
                              Gasto
                            </span>
                            {payable.expenseDetail && (
                              <div className="text-xs text-zinc-400">
                                <p>{payable.expenseDetail.category?.name}</p>
                                {payable.expenseDetail.batch && (
                                  <p className="text-[10px] text-zinc-500 mt-0.5">
                                    Lote #{payable.expenseDetail.batch.batchNumber}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right font-mono">
                        {Math.round(payable.amount).toLocaleString("es-PY")}
                      </td>
                      <td className="px-6 py-4 text-right font-mono text-emerald-400/80">
                        {Math.round(payable.paidAmount).toLocaleString("es-PY")}
                      </td>
                      <td className="px-6 py-4 text-right font-mono font-bold text-amber-400">
                        {Math.round(saldo).toLocaleString("es-PY")}
                      </td>
                      <td className="px-6 py-4 text-center">
                        {payable.status === "PENDING" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-500 border border-amber-500/20">
                            <Clock className="w-3.5 h-3.5" /> Pendiente
                          </span>
                        )}
                        {payable.status === "PARTIAL" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            <AlertCircle className="w-3.5 h-3.5" /> Parcial
                          </span>
                        )}
                        {payable.status === "PAID" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Pagado
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {!isPaid && (
                          <button
                            className="text-emerald-400 hover:text-emerald-300 text-sm font-medium hover:underline"
                            onClick={() => setSelectedPayable(payable)}
                          >
                            Pagar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-6 py-8 text-center text-zinc-500"
                    >
                      No hay cuentas por pagar registradas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <PayablePaymentModal
          isOpen={!!selectedPayable}
          onClose={() => setSelectedPayable(null)}
          payable={selectedPayable}
          banks={bankAccounts}
          advances={advances}
          userRole={userRole}
        />

        {isBulkModalOpen && (
          <BulkPayablePaymentModal
            isOpen={isBulkModalOpen}
            onClose={() => setIsBulkModalOpen(false)}
            payables={selectedPayablesData}
            banks={bankAccounts}
            advances={advances}
            userRole={userRole}
            onSuccess={() => {
              setIsBulkModalOpen(false);
              setSelectedIds(new Set());
            }}
          />
        )}

        <CreateAdvanceModal
          isOpen={isCreateAdvanceOpen}
          onClose={() => setIsCreateAdvanceOpen(false)}
          providers={providers}
          banks={bankAccounts}
        />

        <RefundAdvanceModal
          isOpen={!!refundingAdvance}
          onClose={() => setRefundingAdvance(null)}
          advance={refundingAdvance}
          banks={bankAccounts}
        />
      </div>
    </>
  );
}
