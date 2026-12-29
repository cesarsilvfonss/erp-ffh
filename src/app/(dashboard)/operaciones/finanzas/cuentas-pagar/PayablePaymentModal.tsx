"use client";

import { todayPY } from "@/lib/dates";
import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { X, CheckCircle2, Sparkles, AlertCircle } from "lucide-react";
import { processPayablePayment } from "@/actions/finance";

export function PayablePaymentModal({
  isOpen,
  onClose,
  payable,
  banks,
  advances = [],
  userRole = "ADMINISTRATION",
}: {
  isOpen: boolean;
  onClose: () => void;
  payable: any;
  banks: any[];
  advances?: any[];
  userRole?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("TRANSFER");
  const [date, setDate] = useState(todayPY());
  const [bankAccountId, setBankAccountId] = useState(banks[0]?.id || "");
  const [reference, setReference] = useState("");

  // Anticipos
  const [useAdvance, setUseAdvance] = useState(false);
  const [advanceAmountStr, setAdvanceAmountStr] = useState("");
  const [payRestWithBank, setPayRestWithBank] = useState(true);
  const [useCrossProvider, setUseCrossProvider] = useState(false);
  const [crossProviderId, setCrossProviderId] = useState("");

  const isAdmin = userRole === "ADMIN";

  // Agrupar anticipos activos por proveedor
  const providersWithAdvances = useMemo(() => {
    const map = new Map<string, { providerId: string; legalName: string; available: number }>();
    for (const adv of advances) {
      const rem = Math.max(0, adv.amount - adv.appliedAmount - adv.refundedAmount);
      if (rem <= 0.5) continue;
      const prev = map.get(adv.providerId);
      if (prev) {
        prev.available += rem;
      } else {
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
    if (!payable) return 0;
    const entry = providersWithAdvances.find((p) => p.providerId === payable.providerId);
    return entry ? Math.round(entry.available * 100) / 100 : 0;
  }, [providersWithAdvances, payable]);

  const otherProvidersWithAdvances = useMemo(() => {
    if (!payable) return [];
    return providersWithAdvances.filter((p) => p.providerId !== payable.providerId);
  }, [providersWithAdvances, payable]);

  const selectedAdvanceProviderId =
    useCrossProvider && isAdmin ? crossProviderId : payable?.providerId || "";

  const availableAdvance = useMemo(() => {
    if (!selectedAdvanceProviderId) return 0;
    const entry = providersWithAdvances.find((p) => p.providerId === selectedAdvanceProviderId);
    return entry ? Math.round(entry.available * 100) / 100 : 0;
  }, [providersWithAdvances, selectedAdvanceProviderId]);

  useEffect(() => {
    if (isOpen && payable) {
      const pending = Math.round((payable.amount - payable.paidAmount) * 100) / 100;
      setAmount(pending > 0 ? String(pending) : "");
      setMethod("TRANSFER");
      setDate(todayPY());
      setReference("");
      setBankAccountId(banks[0]?.id || "");
      setUseAdvance(false);
      setAdvanceAmountStr("");
      setPayRestWithBank(true);
      setUseCrossProvider(false);
      setCrossProviderId("");
      setError("");
    }
  }, [payable, isOpen, banks]);

  if (!isOpen || !payable) return null;

  const balance = Math.round((payable.amount - payable.paidAmount) * 100) / 100;

  const advApplied = useAdvance
    ? Math.min(Math.max(0, parseFloat(advanceAmountStr) || 0), availableAdvance, balance)
    : 0;

  const remainingAfterAdvance = Math.max(0, Math.round((balance - advApplied) * 100) / 100);

  // Si usa anticipo y eligió NO pagar el resto con banco hoy, el total abonado hoy es solo el anticipo
  const effectiveTotalPay = useAdvance
    ? payRestWithBank
      ? Math.min(Math.max(advApplied, parseFloat(amount) || 0), balance)
      : advApplied
    : parseFloat(amount) || 0;

  const bankPortion = Math.max(0, Math.round((effectiveTotalPay - advApplied) * 100) / 100);

  function handleToggleAdvance(checked: boolean) {
    setUseAdvance(checked);
    if (checked) {
      const defaultAdv = Math.min(availableAdvance, balance);
      setAdvanceAmountStr(defaultAdv > 0 ? String(defaultAdv) : "");
      setAmount(String(balance));
      setPayRestWithBank(defaultAdv < balance - 0.5);
    } else {
      setAdvanceAmountStr("");
      setAmount(String(balance));
    }
  }

  function handleCrossProviderChange(newProvId: string) {
    setCrossProviderId(newProvId);
    const entry = providersWithAdvances.find((p) => p.providerId === newProvId);
    const avail = entry ? Math.round(entry.available * 100) / 100 : 0;
    if (avail > 0) {
      setUseAdvance(true);
      const def = Math.min(avail, balance);
      setAdvanceAmountStr(String(def));
      setAmount(String(balance));
      setPayRestWithBank(def < balance - 0.5);
    } else {
      setAdvanceAmountStr("");
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (effectiveTotalPay <= 0) {
      setError("El monto total a abonar debe ser mayor a 0.");
      return;
    }
    if (effectiveTotalPay > balance + 0.5) {
      setError("El monto ingresado supera el saldo pendiente.");
      return;
    }
    if (useAdvance && (parseFloat(advanceAmountStr) || 0) > availableAdvance + 0.5) {
      setError("El monto de anticipo supera el saldo a favor disponible.");
      return;
    }
    if (bankPortion > 0.5 && !bankAccountId) {
      setError("Seleccione la cuenta bancaria o caja de origen para el pago.");
      return;
    }

    setLoading(true);
    const res = await processPayablePayment({
      payableId: payable.id,
      amount: effectiveTotalPay,
      advanceAmount: advApplied > 0 ? advApplied : undefined,
      advanceProviderId:
        advApplied > 0 && selectedAdvanceProviderId ? selectedAdvanceProviderId : undefined,
      method,
      date,
      bankAccountId:
        bankPortion > 0.5 && (method === "CASH" || method === "TRANSFER")
          ? bankAccountId
          : undefined,
      reference,
    });

    setLoading(false);
    if (res.success) {
      onClose();
      router.refresh();
    } else {
      setError("error" in res && res.error ? res.error : "Error al registrar el pago");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        <div className="p-6 border-b border-zinc-800 flex justify-between items-center bg-zinc-900/50">
          <div>
            <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
              Registrar Pago
            </h2>
            <p className="text-sm text-zinc-400 mt-1">{payable.provider.legalName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-100 transition-colors bg-zinc-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-400 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex justify-between items-center">
            <div>
              <p className="text-sm font-medium text-amber-500/80">Saldo Pendiente de la Cuenta</p>
              <p className="text-2xl font-bold text-amber-400 font-mono mt-1">
                ₲ {Math.round(balance).toLocaleString("es-PY")}
              </p>
            </div>
          </div>

          {/* Bloque de Anticipos a Favor */}
          {(sameProviderAvailable > 0.5 || (isAdmin && otherProvidersWithAdvances.length > 0)) && (
            <div className="bg-cyan-950/30 border border-cyan-500/30 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-bold text-cyan-300">
                    Anticipo a Favor Disponible
                  </span>
                </div>
                {!useCrossProvider && sameProviderAvailable > 0.5 && (
                  <span className="text-sm font-mono font-bold text-cyan-400">
                    ₲ {Math.round(sameProviderAvailable).toLocaleString("es-PY")}
                  </span>
                )}
              </div>

              {isAdmin && otherProvidersWithAdvances.length > 0 && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useCrossProvider}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setUseCrossProvider(checked);
                        if (!checked) {
                          setCrossProviderId("");
                          if (sameProviderAvailable > 0.5 && useAdvance) {
                            const def = Math.min(sameProviderAvailable, balance);
                            setAdvanceAmountStr(String(def));
                          } else {
                            setUseAdvance(false);
                            setAdvanceAmountStr("");
                          }
                        }
                      }}
                      className="rounded border-zinc-700 bg-zinc-900 text-cyan-500 focus:ring-cyan-500/50"
                    />
                    Usar anticipo de otro proveedor (otra razón social — solo Admin)
                  </label>

                  {useCrossProvider && (
                    <select
                      value={crossProviderId}
                      onChange={(e) => handleCrossProviderChange(e.target.value)}
                      className="w-full bg-zinc-900 border border-cyan-500/40 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none"
                    >
                      <option value="">Seleccione proveedor con anticipo...</option>
                      {otherProvidersWithAdvances.map((p) => (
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
                  <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-100 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={useAdvance}
                      onChange={(e) => handleToggleAdvance(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-cyan-500 focus:ring-cyan-500/50 w-4 h-4"
                    />
                    Aplicar anticipo a este pago (disponible: ₲{" "}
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
                          max={Math.min(availableAdvance, balance)}
                          step="any"
                          required
                          value={advanceAmountStr}
                          onChange={(e) => setAdvanceAmountStr(e.target.value)}
                          className="w-full bg-zinc-900 border border-cyan-500/40 rounded-lg px-3 py-2 text-zinc-100 font-mono focus:outline-none focus:border-cyan-400"
                        />
                      </div>

                      {remainingAfterAdvance > 0.5 && (
                        <div className="space-y-2 bg-zinc-950/70 border border-zinc-800 rounded-lg p-3">
                          <p className="text-xs text-zinc-400">
                            Quedan{" "}
                            <span className="font-mono font-bold text-amber-400">
                              ₲ {Math.round(remainingAfterAdvance).toLocaleString("es-PY")}
                            </span>{" "}
                            sin cubrir con el anticipo:
                          </p>
                          <div className="flex flex-col gap-1.5 text-xs">
                            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                              <input
                                type="radio"
                                name="restOption"
                                checked={payRestWithBank}
                                onChange={() => {
                                  setPayRestWithBank(true);
                                  setAmount(String(balance));
                                }}
                                className="text-emerald-500"
                              />
                              Pagar la diferencia ahora desde Banco / Caja
                            </label>
                            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                              <input
                                type="radio"
                                name="restOption"
                                checked={!payRestWithBank}
                                onChange={() => setPayRestWithBank(false)}
                                className="text-cyan-500"
                              />
                              Aplicar solo el anticipo (dejar la diferencia pendiente)
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(!useAdvance || payRestWithBank) && (
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                  {useAdvance ? "Total a Abonar Hoy (₲) *" : "Monto a Pagar (₲) *"}
                </label>
                <input
                  type="number"
                  required
                  max={balance}
                  min={useAdvance ? Math.max(1, advApplied) : 1}
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 font-mono focus:outline-none focus:border-emerald-500/50"
                />
              </div>
            )}
            <div className={!useAdvance || payRestWithBank ? "" : "sm:col-span-2"}>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Fecha de Pago / Aplicación *
              </label>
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

          {bankPortion > 0.5 && (
            <>
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                  Método de Pago Bancario *
                </label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50"
                >
                  <option value="TRANSFER">Transferencia Bancaria</option>
                  <option value="CASH">Efectivo (Caja)</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                  Cuenta de Origen (por ₲ {Math.round(bankPortion).toLocaleString("es-PY")}) *
                </label>
                <select
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  required
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50"
                >
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName} - {b.accountNumber} ({b.currency?.symbol || "₲"})
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-1.5">
              N° Comprobante / Referencia
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Ej: LIQUIDACIÓN LOTE / TRANSF 123456"
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 uppercase focus:outline-none focus:border-emerald-500/50"
            />
          </div>

          {useAdvance && advApplied > 0 && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Cubierto con Anticipo (sin salida bancaria):</span>
                <span className="font-mono font-bold text-cyan-400">
                  ₲ {Math.round(advApplied).toLocaleString("es-PY")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Salida de Banco / Caja hoy:</span>
                <span className="font-mono font-bold text-emerald-400">
                  ₲ {Math.round(bankPortion).toLocaleString("es-PY")}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-800 pt-1.5">
                <span className="text-zinc-400">Saldo que quedará pendiente en la cuenta:</span>
                <span className="font-mono font-bold text-amber-400">
                  ₲ {Math.round(Math.max(0, balance - effectiveTotalPay)).toLocaleString("es-PY")}
                </span>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-zinc-800 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-5 py-2.5 text-sm font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading || effectiveTotalPay <= 0}
              className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-zinc-950 text-sm font-bold rounded-lg transition-all"
            >
              {loading ? (
                <div className="w-4 h-4 border-2 border-zinc-950/30 border-t-zinc-950 rounded-full animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Confirmar Pago
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
