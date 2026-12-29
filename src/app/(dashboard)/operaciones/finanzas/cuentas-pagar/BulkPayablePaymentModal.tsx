"use client";

import { todayPY } from "@/lib/dates";
import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import { X, AlertCircle, Sparkles } from "lucide-react";
import { processBulkPayablePayment } from "@/actions/finance";

export function BulkPayablePaymentModal({
  isOpen,
  onClose,
  payables,
  banks,
  advances = [],
  userRole = "ADMINISTRATION",
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  payables: any[];
  banks: any[];
  advances?: any[];
  userRole?: string;
  onSuccess: () => void;
}) {
  const router = useRouter();
  const [method, setMethod] = useState("TRANSFER");
  const [bankAccountId, setBankAccountId] = useState(banks[0]?.id || "");
  const [date, setDate] = useState(todayPY());
  const [reference, setReference] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [useAdvance, setUseAdvance] = useState(false);
  const [advanceAmountStr, setAdvanceAmountStr] = useState("");
  const [payRemainingWithBank, setPayRemainingWithBank] = useState(true);
  const [useCrossProvider, setUseCrossProvider] = useState(false);
  const [crossProviderId, setCrossProviderId] = useState("");

  const isAdmin = userRole === "ADMIN";

  const uniqueProviderIds = useMemo(
    () => Array.from(new Set(payables.map((p) => p.providerId))),
    [payables]
  );
  const singleProviderId = uniqueProviderIds.length === 1 ? uniqueProviderIds[0] : "";

  const providersWithAdvances = useMemo(() => {
    const map = new Map<string, { providerId: string; legalName: string; available: number }>();
    for (const adv of advances) {
      const rem = Math.max(0, adv.amount - adv.appliedAmount - adv.refundedAmount);
      if (rem <= 0.5) continue;
      const prev = map.get(adv.providerId);
      if (prev) prev.available += rem;
      else {
        map.set(adv.providerId, {
          providerId: adv.providerId,
          legalName: adv.provider?.legalName || "PROVEEDOR",
          available: rem,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.legalName.localeCompare(b.legalName));
  }, [advances]);

  const sameProviderAvailable = useMemo(() => {
    if (!singleProviderId) return 0;
    const entry = providersWithAdvances.find((p) => p.providerId === singleProviderId);
    return entry ? Math.round(entry.available * 100) / 100 : 0;
  }, [providersWithAdvances, singleProviderId]);

  const selectedAdvanceProviderId =
    useCrossProvider && isAdmin ? crossProviderId : singleProviderId;

  const availableAdvance = useMemo(() => {
    if (!selectedAdvanceProviderId) return 0;
    const entry = providersWithAdvances.find((p) => p.providerId === selectedAdvanceProviderId);
    return entry ? Math.round(entry.available * 100) / 100 : 0;
  }, [providersWithAdvances, selectedAdvanceProviderId]);

  useEffect(() => {
    if (isOpen) {
      setMethod("TRANSFER");
      setBankAccountId(banks[0]?.id || "");
      setDate(todayPY());
      setReference("");
      setUseAdvance(false);
      setAdvanceAmountStr("");
      setPayRemainingWithBank(true);
      setUseCrossProvider(false);
      setCrossProviderId("");
      setError("");
    }
  }, [isOpen, banks]);

  if (!isOpen) return null;

  const totalToPay = Math.round(
    payables.reduce((acc, p) => acc + (p.amount - p.paidAmount), 0) * 100
  ) / 100;

  const advApplied = useAdvance
    ? Math.min(Math.max(0, parseFloat(advanceAmountStr) || 0), availableAdvance, totalToPay)
    : 0;
  const remainingAfterAdvance = Math.max(0, Math.round((totalToPay - advApplied) * 100) / 100);
  const bankPortion = useAdvance
    ? payRemainingWithBank
      ? remainingAfterAdvance
      : 0
    : totalToPay;

  function handleToggleAdvance(checked: boolean) {
    setUseAdvance(checked);
    if (checked) {
      const def = Math.min(availableAdvance, totalToPay);
      setAdvanceAmountStr(def > 0 ? String(def) : "");
      setPayRemainingWithBank(true);
    } else {
      setAdvanceAmountStr("");
      setPayRemainingWithBank(true);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const res = await processBulkPayablePayment({
      payableIds: payables.map((p) => p.id),
      method,
      date,
      reference,
      bankAccountId:
        bankPortion > 0.5 && (method === "TRANSFER" || method === "CASH")
          ? bankAccountId
          : undefined,
      advanceAmount: advApplied > 0 ? advApplied : undefined,
      advanceProviderId:
        advApplied > 0 && selectedAdvanceProviderId ? selectedAdvanceProviderId : undefined,
      payRemainingWithBank: useAdvance ? payRemainingWithBank : true,
    });

    setLoading(false);

    if (res.success) {
      router.refresh();
      onSuccess();
    } else {
      setError("error" in res ? (res.error as string) : "Ocurrió un error al procesar el pago");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex justify-between items-center p-6 border-b border-zinc-800 bg-zinc-900/50 flex-shrink-0">
          <div>
            <h2 className="text-xl font-bold text-zinc-100">Pago Múltiple</h2>
            <p className="text-sm text-zinc-400 mt-1">
              {payables.length} cuentas seleccionadas por{" "}
              <span className="font-bold text-emerald-400">
                ₲ {Math.round(totalToPay).toLocaleString("es-PY")}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          {error && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-400 text-sm flex items-start gap-2">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}

          {(sameProviderAvailable > 0.5 || (isAdmin && providersWithAdvances.length > 0)) && (
            <div className="bg-cyan-950/30 border border-cyan-500/30 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-bold text-cyan-300">Anticipos a Favor</span>
                </div>
                {!useCrossProvider && sameProviderAvailable > 0.5 && (
                  <span className="text-sm font-mono font-bold text-cyan-400">
                    ₲ {Math.round(sameProviderAvailable).toLocaleString("es-PY")}
                  </span>
                )}
              </div>

              {isAdmin && providersWithAdvances.length > 0 && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useCrossProvider}
                      onChange={(e) => {
                        setUseCrossProvider(e.target.checked);
                        if (!e.target.checked) {
                          setCrossProviderId("");
                          if (sameProviderAvailable <= 0.5) setUseAdvance(false);
                        }
                      }}
                      className="rounded border-zinc-700 bg-zinc-900 text-cyan-500"
                    />
                    Elegir anticipo de otro proveedor (solo Admin)
                  </label>
                  {useCrossProvider && (
                    <select
                      value={crossProviderId}
                      onChange={(e) => {
                        setCrossProviderId(e.target.value);
                        const entry = providersWithAdvances.find(
                          (p) => p.providerId === e.target.value
                        );
                        if (entry) {
                          setUseAdvance(true);
                          setAdvanceAmountStr(String(Math.min(entry.available, totalToPay)));
                        }
                      }}
                      className="w-full bg-zinc-900 border border-cyan-500/40 rounded-lg px-3 py-2 text-sm text-zinc-100"
                    >
                      <option value="">Seleccione proveedor con anticipo...</option>
                      {providersWithAdvances.map((p) => (
                        <option key={p.providerId} value={p.providerId}>
                          {p.legalName} — Disponible: ₲{" "}
                          {Math.round(p.available).toLocaleString("es-PY")}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {availableAdvance > 0.5 && (
                <>
                  <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAdvance}
                      onChange={(e) => handleToggleAdvance(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-cyan-500 w-4 h-4"
                    />
                    Aplicar anticipo (disponible: ₲{" "}
                    {Math.round(availableAdvance).toLocaleString("es-PY")})
                  </label>

                  {useAdvance && (
                    <div className="space-y-3 pt-2 border-t border-cyan-500/20">
                      <div>
                        <label className="block text-xs font-medium text-cyan-300 mb-1">
                          Monto a cubrir con Anticipo (₲) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={Math.min(availableAdvance, totalToPay)}
                          step="any"
                          required
                          value={advanceAmountStr}
                          onChange={(e) => setAdvanceAmountStr(e.target.value)}
                          className="w-full bg-zinc-900 border border-cyan-500/40 rounded-lg px-3 py-2 text-zinc-100 font-mono"
                        />
                      </div>

                      {remainingAfterAdvance > 0.5 && (
                        <div className="space-y-1.5 text-xs bg-zinc-950/70 border border-zinc-800 rounded-lg p-3">
                          <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                            <input
                              type="radio"
                              name="bulkRestOption"
                              checked={payRemainingWithBank}
                              onChange={() => setPayRemainingWithBank(true)}
                            />
                            Pagar la diferencia (₲{" "}
                            {Math.round(remainingAfterAdvance).toLocaleString("es-PY")}) ahora por
                            Banco / Caja
                          </label>
                          <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                            <input
                              type="radio"
                              name="bulkRestOption"
                              checked={!payRemainingWithBank}
                              onChange={() => setPayRemainingWithBank(false)}
                            />
                            Aplicar solo el anticipo (dejar la diferencia pendiente)
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {bankPortion > 0.5 && (
              <div className="space-y-2">
                <label className="text-sm font-medium text-zinc-300">Método de Pago</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  required
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50"
                >
                  <option value="TRANSFER">Transferencia</option>
                  <option value="CASH">Efectivo</option>
                </select>
              </div>
            )}

            <div className={bankPortion > 0.5 ? "space-y-2" : "sm:col-span-2 space-y-2"}>
              <label className="text-sm font-medium text-zinc-300">Fecha de Pago</label>
              <input
                type="date"
                max={todayPY()}
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50 [color-scheme:dark]"
              />
            </div>
          </div>

          {bankPortion > 0.5 && (method === "TRANSFER" || method === "CASH") && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-zinc-300">
                Cuenta de Origen (por ₲ {Math.round(bankPortion).toLocaleString("es-PY")})
              </label>
              <select
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                required
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="">Seleccione cuenta...</option>
                {banks.map((bank: any) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.bankName} - {bank.accountName} ({bank.currency?.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-sm font-medium text-zinc-300">
              Nro. Comprobante / Referencia
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Ej. TRANSFERENCIA NRO 12345"
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 uppercase focus:outline-none focus:border-emerald-500/50 placeholder:text-zinc-600"
            />
          </div>

          <div className="flex gap-4 pt-4 border-t border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 font-medium rounded-lg transition-colors border border-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading || advApplied + bankPortion <= 0}
              className="flex-1 px-4 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50"
            >
              {loading ? "Procesando..." : "Confirmar Pago Múltiple"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
