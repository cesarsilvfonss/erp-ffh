"use client";

import { useState } from "react";
import { CheckCircle, X, AlertTriangle, Split, CheckCircle2 } from "lucide-react";
import { closeFaena } from "@/actions/faena";
import { useRouter } from "next/navigation";

export type CategoryProgressRow = {
  itemName: string;
  bought: number;
  prev: number;
  current: number;
  remaining: number;
};

export function CloseFaenaButton({
  slaughterId,
  batchNumber,
  sequenceIndex,
  totalBoughtHeads,
  previousSlaughteredHeads,
  totalFaenaHeads,
  pendingByCategory = [],
  disabled,
  userRole,
}: {
  slaughterId: string;
  batchNumber: number;
  sequenceIndex: number;
  totalBoughtHeads: number;
  previousSlaughteredHeads: number;
  totalFaenaHeads: number;
  pendingByCategory?: CategoryProgressRow[];
  disabled?: boolean;
  userRole?: string;
}) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [faenaDate, setFaenaDate] = useState("");
  const [error, setError] = useState("");

  const accumulatedHeads = previousSlaughteredHeads + totalFaenaHeads;
  const remainingHeads = Math.max(0, totalBoughtHeads - accumulatedHeads);
  const hasRemaining = remainingHeads > 0;

  const [closeMode, setCloseMode] = useState<"partial" | "final">(
    hasRemaining ? "partial" : "final"
  );

  const isAdmin = userRole === "ADMIN" || userRole === "ADMINISTRATION";

  function openModal() {
    setError("");
    setCloseMode(remainingHeads > 0 ? "partial" : "final");
    setIsOpen(true);
  }

  async function handleConfirmClose(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const dateObj = isAdmin && faenaDate ? new Date(faenaDate + "T12:00:00Z") : undefined;
    const isPartial = hasRemaining && closeMode === "partial";

    const res = await closeFaena(slaughterId, {
      date: dateObj,
      isPartial,
    });

    if (res.success) {
      setIsOpen(false);
      router.refresh();
    } else {
      setError(res.error || "Error cerrando faena.");
    }

    setLoading(false);
  }

  const categoriesStillPending = pendingByCategory.filter((c) => c.remaining > 0);

  return (
    <>
      <button
        onClick={openModal}
        disabled={disabled || loading}
        className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 px-6 py-2.5 rounded-lg font-bold transition-all shadow-lg shadow-emerald-500/20"
      >
        <CheckCircle className="w-5 h-5" />
        Cerrar Faena
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl shadow-2xl my-auto overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-zinc-800 bg-zinc-950/60">
              <div>
                <h3 className="text-lg font-bold text-zinc-100">
                  Cerrar Faena #{sequenceIndex} — Lote #{batchNumber}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Confirma cómo impactará esta faena en el inventario y el saldo del lote.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !loading && setIsOpen(false)}
                className="text-zinc-500 hover:text-zinc-300 transition-colors p-1"
                disabled={loading}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmClose} className="p-6 space-y-5">
              {error && (
                <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 p-3.5 rounded-lg text-sm flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <p>{error}</p>
                </div>
              )}

              {/* Resumen de cabezas */}
              <div className="grid grid-cols-3 gap-3 bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-center">
                <div>
                  <p className="text-[11px] uppercase text-zinc-500 font-medium">Esta Faena</p>
                  <p className="text-xl font-bold text-emerald-400 mt-0.5">{totalFaenaHeads}</p>
                  <p className="text-[11px] text-zinc-500">cabezas</p>
                </div>
                <div className="border-x border-zinc-800">
                  <p className="text-[11px] uppercase text-zinc-500 font-medium">Acumulado Lote</p>
                  <p className="text-xl font-bold text-zinc-100 mt-0.5">
                    {accumulatedHeads}{" "}
                    <span className="text-sm font-normal text-zinc-500">/ {totalBoughtHeads}</span>
                  </p>
                  <p className="text-[11px] text-zinc-500">cabezas</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase text-zinc-500 font-medium">Pendientes</p>
                  <p
                    className={`text-xl font-bold mt-0.5 ${
                      hasRemaining ? "text-amber-400" : "text-emerald-400"
                    }`}
                  >
                    {remainingHeads}
                  </p>
                  <p className="text-[11px] text-zinc-500">cabezas</p>
                </div>
              </div>

              {hasRemaining ? (
                <div className="space-y-3">
                  <p className="text-sm font-medium text-zinc-200">
                    Quedan <span className="text-amber-400 font-bold">{remainingHeads} cabezas</span> sin faenar en este lote. ¿Cómo deseas cerrar esta jornada?
                  </p>

                  {categoriesStillPending.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {categoriesStillPending.map((c) => (
                        <span
                          key={c.itemName}
                          className="text-xs px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/20"
                        >
                          {c.itemName}: {c.remaining} pend.
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Opción 1: Parcial */}
                  <label
                    className={`block cursor-pointer rounded-xl border p-4 transition-all ${
                      closeMode === "partial"
                        ? "bg-amber-500/10 border-amber-500/50 ring-1 ring-amber-500/30"
                        : "bg-zinc-950 border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="closeMode"
                        value="partial"
                        checked={closeMode === "partial"}
                        onChange={() => setCloseMode("partial")}
                        className="mt-1 accent-amber-500"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <Split className="w-4 h-4 text-amber-400" />
                          <span className="font-bold text-zinc-100 text-sm">
                            Faena Parcial — Dejar {remainingHeads} cabezas pendientes
                          </span>
                          <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            Recomendado
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                          La carne de estas <strong className="text-zinc-200">{totalFaenaHeads} cabezas</strong> entra hoy al inventario lista para vender, con su costo proporcional exacto. El lote seguirá disponible en Faena para faenar las <strong className="text-amber-300">{remainingHeads} cabezas restantes</strong> otro día (y su valor sigue en Stock en Pie).
                        </p>
                      </div>
                    </div>
                  </label>

                  {/* Opción 2: Final */}
                  <label
                    className={`block cursor-pointer rounded-xl border p-4 transition-all ${
                      closeMode === "final"
                        ? "bg-rose-500/10 border-rose-500/50 ring-1 ring-rose-500/30"
                        : "bg-zinc-950 border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="closeMode"
                        value="final"
                        checked={closeMode === "final"}
                        onChange={() => setCloseMode("final")}
                        className="mt-1 accent-rose-500"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-rose-400" />
                          <span className="font-bold text-zinc-100 text-sm">
                            Cierre Final — No se faenarán más cabezas de este lote
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                          Usar solo si los animales faltantes no serán faenados (ej. mortandad o diferencia definitiva). Todo el saldo de costo pendiente del lote se absorberá en esta faena y el lote quedará cerrado definitivamente.
                        </p>
                      </div>
                    </div>
                  </label>
                </div>
              ) : (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
                  <div className="text-sm text-zinc-200">
                    <p className="font-bold text-emerald-400">¡Lote completado!</p>
                    <p className="text-xs text-zinc-300 mt-1">
                      Se faenaron las {accumulatedHeads} de {totalBoughtHeads} cabezas compradas. Al cerrar, la carne ingresará al inventario con el saldo exacto de costo del lote y la faena quedará finalizada.
                    </p>
                  </div>
                </div>
              )}

              {isAdmin && (
                <div className="pt-2 border-t border-zinc-800">
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Fecha de faena (Opcional — por defecto hoy)
                  </label>
                  <input
                    type="date"
                    value={faenaDate}
                    onChange={(e) => setFaenaDate(e.target.value)}
                    disabled={loading}
                    className="w-full bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  disabled={loading}
                  className="px-5 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-sm font-medium transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className={`px-6 py-2.5 rounded-lg text-sm font-bold transition-all flex items-center gap-2 disabled:opacity-50 ${
                    hasRemaining && closeMode === "partial"
                      ? "bg-amber-500 hover:bg-amber-600 text-zinc-950 shadow-lg shadow-amber-500/20"
                      : "bg-emerald-500 hover:bg-emerald-600 text-zinc-950 shadow-lg shadow-emerald-500/20"
                  }`}
                >
                  {loading
                    ? "Cerrando..."
                    : hasRemaining && closeMode === "partial"
                      ? "Confirmar Faena Parcial"
                      : "Confirmar Cierre Final"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
