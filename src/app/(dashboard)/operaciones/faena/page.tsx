import { prisma } from "@/lib/prisma";
import { ArrowRight, Search, Clock, CheckCircle2, Split } from "lucide-react";
import Link from "next/link";
import { InitiateFaenaButton } from "./InitiateFaenaButton";
import { LiveSaleButton } from "./LiveSaleButton";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { NewHookPurchaseModal } from "./NewHookPurchaseModal";
import {
  getBatchSlaughterProgress,
  getSlaughterSequence,
  isSlaughterOpen,
} from "@/lib/livestock";

export const dynamic = "force-dynamic";

export default async function FaenaListPage() {
  const session = await getServerSession(authOptions);
  const userRole = session?.user?.role || "WEIGHER";
  const isAdmin = userRole === "ADMIN" || userRole === "ADMINISTRATION";

  const slaughters = await prisma.slaughter.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      batch: {
        include: {
          provider: true,
          details: true,
          slaughters: {
            orderBy: { createdAt: "asc" },
            include: { details: true },
          },
          inventoryLots: {
            include: { item: true },
          },
        },
      },
      details: true,
    },
  });

  const candidateBatches = await prisma.batch.findMany({
    where: {
      status: "CLOSED",
      closure: { isNot: null },
      isLiveSale: false,
      isHookPurchase: false,
      OR: [
        { slaughters: { none: {} } },
        { slaughters: { some: { isPartial: true } } },
      ],
    },
    include: {
      provider: true,
      details: { include: { item: true } },
      slaughters: {
        include: { details: true },
      },
      inventoryLots: true,
    },
    orderBy: { date: "desc" },
  });

  const availableBatches = candidateBatches
    .map((batch) => {
      const progress = getBatchSlaughterProgress(batch);

      // Desglose pendiente por categoría para mostrar claramente qué falta faenar
      const itemNamesById: Record<string, string> = {};
      for (const d of batch.details) {
        itemNamesById[d.itemId] = d.item.name;
      }
      const pendingByCategory = Object.entries(progress.boughtHeadsByItem)
        .map(([itemId, bought]) => {
          const done = progress.closedHeadsByItem[itemId] || 0;
          return {
            itemId,
            itemName: itemNamesById[itemId] || "Categoría",
            bought,
            done,
            pending: Math.max(0, bought - done),
          };
        })
        .filter((c) => c.pending > 0);

      return { batch, progress, pendingByCategory };
    })
    .filter(
      ({ progress }) =>
        !progress.hasOpenSlaughter &&
        !progress.isComplete &&
        progress.pendingHeadsAfterClosed > 0
    );

  const providers = await prisma.provider.findMany();

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100">Módulo de Faena</h1>
          <p className="text-zinc-400 text-sm mt-1">
            Gestión del romaneo de planta, faenas parciales y rendimiento al gancho.
          </p>
        </div>
        <NewHookPurchaseModal providers={providers} />
      </div>

      {availableBatches.length > 0 && (
        <div className="bg-emerald-950/20 border border-emerald-900/50 rounded-xl overflow-hidden p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-emerald-400">
              Lotes Disponibles / Pendientes de Faena
            </h2>
            <span className="text-xs text-zinc-400">
              {availableBatches.length}{" "}
              {availableBatches.length === 1 ? "lote listo" : "lotes listos"}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {availableBatches.map(({ batch, progress, pendingByCategory }) => {
              const isPartial = progress.isPartiallySlaughtered;
              return (
                <div
                  key={batch.id}
                  className={`bg-zinc-900 rounded-lg p-4 flex flex-col justify-between transition-colors border ${
                    isPartial
                      ? "border-amber-500/40 hover:border-amber-400/70"
                      : "border-zinc-800 hover:border-emerald-500/50"
                  }`}
                >
                  <div>
                    <div className="flex justify-between items-start gap-2 mb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-zinc-200">
                          Lote #{batch.batchNumber}
                        </span>
                        {isPartial && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            <Split className="w-3 h-3" /> Faena Parcial
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-zinc-500 whitespace-nowrap">
                        {new Date(batch.date).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-400 truncate mb-2">
                      Prov: {batch.provider.legalName}
                    </p>

                    {isPartial ? (
                      <div className="space-y-1.5">
                        <p className="text-sm text-amber-400 font-bold">
                          {progress.pendingHeadsAfterClosed} Cabezas Pendientes
                        </p>
                        <p className="text-xs text-zinc-400">
                          Ya faenadas: {progress.closedSlaughteredHeads} / {progress.totalBoughtHeads} cab.
                        </p>
                        <div className="w-full bg-zinc-800 rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-amber-400 h-1.5 rounded-full"
                            style={{
                              width: `${Math.min(
                                100,
                                (progress.closedSlaughteredHeads /
                                  Math.max(1, progress.totalBoughtHeads)) *
                                  100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-emerald-500/80 font-medium">
                        {progress.totalBoughtHeads} Cabezas
                      </p>
                    )}

                    {pendingByCategory.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {pendingByCategory.map((c) => (
                          <span
                            key={c.itemId}
                            className="text-[11px] px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300"
                          >
                            {c.pending} {c.itemName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 mt-4">
                    <InitiateFaenaButton
                      batchId={batch.id}
                      isPartialContinuation={isPartial}
                      label={
                        isPartial
                          ? `Continuar Faena (${progress.pendingHeadsAfterClosed} pend.)`
                          : "Iniciar Faena"
                      }
                    />
                    {isAdmin && !isPartial && <LiveSaleButton batchId={batch.id} />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-zinc-800 flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              placeholder="Buscar por lote o proveedor..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-10 pr-4 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500/50 transition-all"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-950 text-zinc-400">
              <tr>
                <th className="px-6 py-3 font-medium">Lote de Origen</th>
                <th className="px-6 py-3 font-medium">Proveedor</th>
                <th className="px-6 py-3 font-medium">Fecha Faena</th>
                <th className="px-6 py-3 font-medium">Estado</th>
                <th className="px-6 py-3 font-medium">Cabezas (Faena / Lote)</th>
                <th className="px-6 py-3 font-medium text-right">KG Gancho</th>
                <th className="px-6 py-3 font-medium text-center">Menudencias</th>
                <th className="px-6 py-3 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 text-zinc-300">
              {slaughters.map((slaughter) => {
                const open = isSlaughterOpen(slaughter, slaughter.batch);
                const seq = getSlaughterSequence(slaughter.batch.slaughters, slaughter.id);
                const isMulti = seq.total > 1 || slaughter.isPartial;

                const totalBoughtHeads = slaughter.batch.details.reduce(
                  (acc, d) => acc + d.quantity,
                  0
                );
                const faenadasThisSession = slaughter.details.length * 0.5;
                const totalBatchFaenadas = slaughter.batch.slaughters.reduce(
                  (acc, s) => acc + s.details.length * 0.5,
                  0
                );
                const carcassWeight = slaughter.details.reduce((acc, d) => acc + d.weight, 0);

                const menudenciasLot = slaughter.batch.inventoryLots.find(
                  (l) => l.item.code === "MENUDENCIA-LOTE"
                );
                const menudenciasCount = menudenciasLot ? menudenciasLot.initialStock : 0;

                return (
                  <tr key={slaughter.id} className="hover:bg-zinc-800/50 transition-colors">
                    <td className="px-6 py-4 font-bold text-zinc-200">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>Lote #{slaughter.batch.batchNumber}</span>
                        {isMulti && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                            Faena #{seq.index}
                          </span>
                        )}
                        {slaughter.batch.isHookPurchase && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            Gancho
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 truncate max-w-[200px]">
                      {slaughter.batch.provider.legalName}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-zinc-400">
                      {new Date(slaughter.date).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      {open ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium text-amber-400 bg-amber-400/10 border-amber-400/20">
                          <Clock className="w-3.5 h-3.5" /> En Proceso
                        </span>
                      ) : slaughter.isPartial ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium text-cyan-400 bg-cyan-400/10 border-cyan-400/20">
                          <Split className="w-3.5 h-3.5" /> Parcial
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium text-emerald-400 bg-emerald-400/10 border-emerald-400/20">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Finalizado
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-zinc-100">{faenadasThisSession}</span>
                          {!slaughter.batch.isHookPurchase && (
                            <span className="text-zinc-500 text-xs">
                              {isMulti
                                ? `cab. (Lote: ${totalBatchFaenadas}/${totalBoughtHeads})`
                                : `/ ${totalBoughtHeads}`}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right font-mono text-emerald-400/90">
                      {carcassWeight.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span
                        className={`px-2 py-1 rounded-full text-xs font-bold ${
                          menudenciasCount > 0
                            ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                            : "text-zinc-600"
                        }`}
                      >
                        {menudenciasCount} un.
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        href={`/operaciones/faena/${slaughter.id}`}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          open
                            ? "bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                            : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                        }`}
                      >
                        {open ? "Continuar" : "Ver Detalle"}
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {slaughters.length === 0 && (
            <div className="p-8 text-center text-zinc-500">
              No hay faenas registradas. Selecciona un Lote Disponible para comenzar.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
