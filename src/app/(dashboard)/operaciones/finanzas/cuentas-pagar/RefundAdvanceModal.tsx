"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { X, CheckCircle2, AlertCircle, ArrowDownLeft } from "lucide-react";
import { todayPY } from "@/lib/dates";
import { refundSupplierAdvance } from "@/actions/advances";

export function RefundAdvanceModal({
  isOpen,
  onClose,
  advance,
  banks,
}: {
  isOpen: boolean;
  onClose: () => void;
  advance: any;
  banks: any[];
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayPY());
  const [method, setMethod] = useState<"TRANSFER" | "CASH">("TRANSFER");
  const [bankAccountId, setBankAccountId] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (isOpen && advance) {
      const rem = Math.max(
        0,
        Math.round((advance.amount - advance.appliedAmount - advance.refundedAmount) * 100) / 100
      );
      setAmount(rem > 0 ? String(rem) : "");
      setDate(todayPY());
      setMethod("TRANSFER");
      setBankAccountId(advance.bankAccountId || banks[0]?.id || "");
      setReference("");
      setNotes("");
      setError("");
    }
  }, [isOpen, advance, banks]);

  if (!isOpen || !advance) return null;

  const remaining = Math.max(
    0,
    Math.round((advance.amount - advance.appliedAmount - advance.refundedAmount) * 100) / 100
  );
  const numericAmount = parseFloat(amount) || 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (numericAmount <= 0 || numericAmount > remaining + 0.5) {
      setError("El monto a devolver debe ser mayor a 0 y no superar el saldo disponible.");
      return;
    }
    if (!bankAccountId) {
      setError("Seleccione la cuenta bancaria o caja donde ingresa la devolución.");
      return;
    }

    setLoading(true);
    const res = await refundSupplierAdvance({
      advanceId: advance.id,
      bankAccountId,
      date,
      method,
      amount: numericAmount,
      reference,
      notes,
    });
    setLoading(false);

    if (res.success) {
      onClose();
      router.refresh();
    } else {
      setError(res.error || "No se pudo registrar la devolución.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl">
        <div className="p-6 border-b border-zinc-800 flex justify-between items-center bg-zinc-900/50">
          <div>
            <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
              <ArrowDownLeft className="w-5 h-5 text-emerald-400" />
              Registrar Devolución de Anticipo
            </h2>
            <p className="text-sm text-zinc-400 mt-1">{advance.provider?.legalName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-100 transition-colors bg-zinc-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-400 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="bg-cyan-500/10 border border-cyan-500/20 rounded-xl p-4 flex justify-between items-center">
            <div>
              <p className="text-xs font-medium text-cyan-400/80 uppercase">
                Saldo de Anticipo Disponible
              </p>
              <p className="text-2xl font-bold text-cyan-300 font-mono mt-1">
                ₲ {Math.round(remaining).toLocaleString("es-PY")}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Monto Devuelto (₲) *
              </label>
              <input
                type="number"
                required
                min={1}
                max={remaining}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 font-mono focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Fecha de Devolución *
              </label>
              <input
                type="date"
                required
                max={todayPY()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50 [color-scheme:dark]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Método de Ingreso *
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as "TRANSFER" | "CASH")}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="TRANSFER">Transferencia Bancaria</option>
                <option value="CASH">Efectivo (Caja)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Cuenta Destino *
              </label>
              <select
                required
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="">Seleccione cuenta...</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} - {b.accountNumber} ({b.currency?.symbol || "₲"})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                N° Comprobante / Referencia
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Ej: TRANSF RECIBIDA"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 uppercase focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Observación
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej: DEVOLUCIÓN SALDO NO USADO"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 uppercase focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          </div>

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
              disabled={loading || numericAmount <= 0}
              className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-sm font-bold rounded-lg transition-all"
            >
              {loading ? (
                <div className="w-4 h-4 border-2 border-zinc-950/30 border-t-zinc-950 rounded-full animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Confirmar Devolución
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
