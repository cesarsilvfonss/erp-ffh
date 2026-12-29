"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { X, CheckCircle2, AlertCircle, ArrowUpRight, Search } from "lucide-react";
import { todayPY } from "@/lib/dates";
import { createSupplierAdvance } from "@/actions/advances";

export function CreateAdvanceModal({
  isOpen,
  onClose,
  providers,
  banks,
}: {
  isOpen: boolean;
  onClose: () => void;
  providers: any[];
  banks: any[];
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [providerSearch, setProviderSearch] = useState("");
  const [providerId, setProviderId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayPY());
  const [method, setMethod] = useState<"TRANSFER" | "CASH">("TRANSFER");
  const [bankAccountId, setBankAccountId] = useState(banks[0]?.id || "");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (isOpen) {
      setProviderSearch("");
      setProviderId("");
      setAmount("");
      setDate(todayPY());
      setMethod("TRANSFER");
      setBankAccountId(banks[0]?.id || "");
      setReference("");
      setNotes("");
      setError("");
    }
  }, [isOpen, banks]);

  const filteredProviders = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter(
      (p) =>
        p.legalName.toLowerCase().includes(q) ||
        (p.tradeName && p.tradeName.toLowerCase().includes(q)) ||
        (p.ruc && p.ruc.toLowerCase().includes(q))
    );
  }, [providers, providerSearch]);

  if (!isOpen) return null;

  const numericAmount = parseFloat(amount) || 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!providerId) {
      setError("Seleccione un proveedor.");
      return;
    }
    if (numericAmount <= 0) {
      setError("Ingrese un monto mayor a 0.");
      return;
    }
    if (!bankAccountId) {
      setError("Seleccione la cuenta bancaria o caja de origen.");
      return;
    }

    setLoading(true);
    const res = await createSupplierAdvance({
      providerId,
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
      setError(res.error || "No se pudo registrar el anticipo.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        <div className="p-6 border-b border-zinc-800 flex justify-between items-center bg-zinc-900/50">
          <div>
            <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
              <ArrowUpRight className="w-5 h-5 text-cyan-400" />
              Registrar Anticipo a Proveedor
            </h2>
            <p className="text-sm text-zinc-400 mt-1">
              Entrega de fondos a cuenta de futuras compras de hacienda o servicios.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-100 transition-colors bg-zinc-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-400 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-1.5">
              Proveedor *
            </label>
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={providerSearch}
                  onChange={(e) => setProviderSearch(e.target.value)}
                  placeholder="Filtrar proveedor por nombre o RUC..."
                  className="w-full bg-zinc-900/60 border border-zinc-800 rounded-lg pl-9 pr-4 py-2 text-sm text-zinc-100 focus:outline-none focus:border-cyan-500/50"
                />
              </div>
              <select
                required
                value={providerId}
                onChange={(e) => setProviderId(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-cyan-500/50"
              >
                <option value="">
                  Seleccione proveedor ({filteredProviders.length})...
                </option>
                {filteredProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.legalName} {p.ruc ? `(${p.ruc})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Monto del Anticipo (₲) *
              </label>
              <input
                type="number"
                required
                min={1}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Ej: 260000000"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 font-mono focus:outline-none focus:border-cyan-500/50"
              />
              {numericAmount > 0 && (
                <p className="text-xs text-cyan-400 font-mono mt-1">
                  ₲ {Math.round(numericAmount).toLocaleString("es-PY")}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Fecha de Entrega *
              </label>
              <input
                type="date"
                required
                max={todayPY()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-cyan-500/50 [color-scheme:dark]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Método de Pago *
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as "TRANSFER" | "CASH")}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-cyan-500/50"
              >
                <option value="TRANSFER">Transferencia Bancaria</option>
                <option value="CASH">Efectivo (Caja)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Cuenta de Origen *
              </label>
              <select
                required
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 focus:outline-none focus:border-cyan-500/50"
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
                placeholder="Ej: TRANSF 984512"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 uppercase focus:outline-none focus:border-cyan-500/50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                Concepto / Observación
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej: ADELANTO TROPA NOVILLOS"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-zinc-100 uppercase focus:outline-none focus:border-cyan-500/50"
              />
            </div>
          </div>

          <div className="bg-cyan-500/10 border border-cyan-500/20 rounded-xl p-3.5 text-xs text-cyan-300">
            El importe se descontará de la cuenta seleccionada y sumará como activo en{" "}
            <span className="font-bold">Anticipos a Proveedores</span>, manteniendo sin cambios
            la variación del capital hasta su aplicación o devolución.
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
              disabled={loading || numericAmount <= 0 || !providerId}
              className="flex items-center gap-2 px-5 py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-zinc-950 text-sm font-bold rounded-lg transition-all"
            >
              {loading ? (
                <div className="w-4 h-4 border-2 border-zinc-950/30 border-t-zinc-950 rounded-full animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Confirmar Anticipo
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
