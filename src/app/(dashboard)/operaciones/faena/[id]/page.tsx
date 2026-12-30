import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Split, Clock, ArrowRight } from "lucide-react";
import { FaenaForm } from "./FaenaForm";
import { MenudenciaForm } from "./MenudenciaForm";
import { CloseFaenaButton, type CategoryProgressRow } from "@/components/faena/CloseFaenaButton";
import { CloseHookPurchaseButton } from "./CloseHookPurchaseButton";
import { CancelFaenaButton } from "./CancelFaenaButton";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { GenerateFaenaPdfButton } from "@/components/faena/GenerateFaenaPdfButton";
import { getSlaughterSequence, isSlaughterOpen } from "@/lib/livestock";

export const dynamic = "force-dynamic";

export default async function FaenaDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  const userRole = session?.user?.role || "WEIGHER";

  const slaughter = await prisma.slaughter.findUnique({
    where: { id },
    include: {
      batch: {
        include: {
          provider: true,
          details: {
            include: { item: true },
          },
          closure: {
            include: {
              prices: {
                include: { item: true },
              },
            },
          },
          slaughters: {
            orderBy: { createdAt: "asc" },
            include: {
              details: {
                include: { item: true },
              },
            },
          },
          inventoryLots: {
            include: { item: true },
          },
        },
      },
      details: {
        orderBy: { createdAt: "desc" },
        include: { item: true },
      },
    },
  });

  if (!slaughter) return notFound();

  const isOpen = isSlaughterOpen(slaughter, slaughter.batch);
  const isHookPurchase = slaughter.batch.isHookPurchase;
  const seq = getSlaughterSequence(slaughter.batch.slaughters, slaughter.id);
  const isMultiSession = seq.total > 1 || slaughter.isPartial;

  // Calcular totales del Lote (Compra)
  const totalBoughtHeads = slaughter.batch.details.reduce((acc, d) => acc + d.quantity, 0);

  // Otras faenas cerradas del mismo lote (para progreso acumulado)
  const otherClosedSlaughters = slaughter.batch.slaughters.filter(
    (s) => s.id !== slaughter.id && !isSlaughterOpen(s, slaughter.batch)
  );
  const otherSlaughters = slaughter.batch.slaughters.filter((s) => s.id !== slaughter.id);

  const previousClosedHeads = otherClosedSlaughters.reduce(
    (acc, s) => acc + s.details.length * 0.5,
    0
  );

  // Peso líquido pagado por artículo (si existe cierre de compra)
  const liquidWeightByItemId: Record<string, number> = {};
  if (slaughter.batch.closure?.prices) {
    for (const p of slaughter.batch.closure.prices) {
      liquidWeightByItemId[p.itemId] = (liquidWeightByItemId[p.itemId] || 0) + p.liquidWeight;
    }
  }

  // Agrupar por artículo en la compra (usando peso líquido pagado cuando hay cierre)
  const boughtStats = slaughter.batch.details.reduce(
    (acc, d) => {
      if (!acc[d.item.name]) {
        acc[d.item.name] = { itemId: d.itemId, heads: 0, weight: 0 };
      }
      acc[d.item.name].heads += d.quantity;
      acc[d.item.name].weight += d.netWeight;
      return acc;
    },
    {} as Record<string, { itemId: string; heads: number; weight: number }>
  );
  if (slaughter.batch.closure?.prices?.length) {
    for (const stat of Object.values(boughtStats)) {
      if (liquidWeightByItemId[stat.itemId] !== undefined) {
        stat.weight = liquidWeightByItemId[stat.itemId];
      }
    }
  }

  // Agrupar por artículo en otras faenas cerradas del lote
  const prevStats = otherClosedSlaughters.reduce(
    (acc, s) => {
      for (const d of s.details) {
        if (!acc[d.item.name]) acc[d.item.name] = { heads: 0, weight: 0 };
        acc[d.item.name].heads += 0.5;
        acc[d.item.name].weight += d.weight;
      }
      return acc;
    },
    {} as Record<string, { heads: number; weight: number }>
  );

  // Agrupar por artículo en ESTA faena (cada línea = 0.5 cabeza)
  const faenaStats = slaughter.details.reduce(
    (acc, d) => {
      if (!acc[d.item.name]) acc[d.item.name] = { heads: 0, weight: 0 };
      acc[d.item.name].heads += 0.5;
      acc[d.item.name].weight += d.weight;
      return acc;
    },
    {} as Record<string, { heads: number; weight: number }>
  );

  const totalFaenaHeads = slaughter.details.length * 0.5;
  const totalFaenaWeight = slaughter.details.reduce((acc, d) => acc + d.weight, 0);

  const totalAccumulatedHeads = previousClosedHeads + totalFaenaHeads;
  const pendingHeads = Math.max(0, totalBoughtHeads - totalAccumulatedHeads);

  // Pendientes por itemId (para el formulario y modal de cierre)
  const pendingByItemId: Record<string, number> = {};
  const pendingByCategory: CategoryProgressRow[] = [];

  for (const [itemName, bStat] of Object.entries(boughtStats)) {
    const prevH = prevStats[itemName]?.heads || 0;
    const currH = faenaStats[itemName]?.heads || 0;
    const remH = Math.max(0, bStat.heads - prevH - currH);
    pendingByItemId[bStat.itemId] = remH;
    pendingByCategory.push({
      itemName,
      bought: bStat.heads,
      prev: prevH,
      current: currH,
      remaining: remH,
    });
  }

  // Artículos presentes en la compra (para pasarlos al form)
  let availableItems = slaughter.batch.details
    .map((d) => d.item)
    .filter((v, i, a) => a.findIndex((t) => t.id === v.id) === i);
  if (isHookPurchase) {
    availableItems = await prisma.item.findMany({
      where: { isSlaughterable: true, status: true },
    });
  }

  const prevPercent =
    totalBoughtHeads > 0 ? Math.min(100, (previousClosedHeads / totalBoughtHeads) * 100) : 0;
  const currentPercent =
    totalBoughtHeads > 0
      ? Math.min(100 - prevPercent, (totalFaenaHeads / totalBoughtHeads) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            href="/operaciones/faena"
            className="p-2 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-zinc-100">
                Faena - Lote #{slaughter.batch.batchNumber}
              </h1>
              {isMultiSession && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-200 border border-zinc-700">
                  Faena #{seq.index}
                  {seq.total > 1 ? ` de ${seq.total}` : ""}
                </span>
              )}
              {isHookPurchase && (
                <span className="text-rose-400 text-xs border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 rounded-full">
                  Compra al Gancho
                </span>
              )}
              {!isOpen && slaughter.isPartial && (
                <span className="inline-flex items-center gap-1 text-cyan-400 text-xs border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 rounded-full font-medium">
                  <Split className="w-3 h-3" /> Faena Parcial
                </span>
              )}
            </div>
            <p className="text-zinc-400 text-sm mt-1">
              Proveedor: {slaughter.batch.provider.legalName} · Fecha:{" "}
              {new Date(slaughter.date).toLocaleDateString()}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <MenudenciaForm
            batchId={slaughter.batchId}
            slaughterId={slaughter.id}
            maxQuantity={isHookPurchase ? Math.ceil(totalFaenaHeads) : totalBoughtHeads}
            existingQuantity={
              slaughter.batch.inventoryLots.find((l) => l.item.code === "MENUDENCIA-LOTE")
                ?.initialStock || 0
            }
            isAdmin={userRole === "ADMIN"}
          />

          {isOpen && !isHookPurchase && slaughter.details.length === 0 && (
            <CancelFaenaButton slaughterId={slaughter.id} />
          )}

          {isOpen ? (
            isHookPurchase ? (
              <CloseHookPurchaseButton
                slaughterId={slaughter.id}
                slaughterDetails={slaughter.details}
                disabled={slaughter.details.length === 0}
              />
            ) : (
              <CloseFaenaButton
                slaughterId={slaughter.id}
                batchNumber={slaughter.batch.batchNumber}
                sequenceIndex={seq.index}
                totalBoughtHeads={totalBoughtHeads}
                previousSlaughteredHeads={previousClosedHeads}
                totalFaenaHeads={totalFaenaHeads}
                pendingByCategory={pendingByCategory}
                disabled={slaughter.details.length === 0}
                userRole={userRole}
              />
            )
          ) : (
            <div className="flex flex-col md:flex-row gap-2">
              <div className="flex items-center gap-2 px-4 py-2 bg-zinc-800/50 text-zinc-300 rounded-lg border border-zinc-700/50">
                {slaughter.isPartial ? (
                  <>
                    <Split className="w-4 h-4 text-cyan-400" />
                    <span className="font-medium text-cyan-300">Faena Parcial Cerrada</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    <span className="font-medium">Faena Cerrada</span>
                  </>
                )}
              </div>
              <GenerateFaenaPdfButton
                slaughter={slaughter}
                sequenceIndex={seq.index}
                totalSessions={seq.total}
              />
            </div>
          )}
        </div>
      </div>

      <div className={`grid grid-cols-1 ${isHookPurchase ? "lg:grid-cols-2" : "lg:grid-cols-3"} gap-6`}>
        {/* COLUMNA IZQ: RESUMEN DE AVANCE */}
        {!isHookPurchase && (
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between">
                <h2 className="font-semibold text-zinc-100">Avance de Faena</h2>
                {pendingHeads > 0 && (
                  <span className="text-xs font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/25">
                    {pendingHeads} pend.
                  </span>
                )}
              </div>
              <div className="p-4 space-y-5">
                {/* Tarjetas de métricas */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3">
                    <span className="text-[11px] uppercase text-zinc-500 block">
                      Esta Faena (#{seq.index})
                    </span>
                    <span className="text-xl font-bold text-emerald-400">
                      {totalFaenaHeads} <span className="text-xs font-normal text-zinc-500">cbz</span>
                    </span>
                    <span className="block text-[11px] text-zinc-400 mt-0.5">
                      {totalFaenaWeight.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg gancho
                    </span>
                  </div>
                  <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3">
                    <span className="text-[11px] uppercase text-zinc-500 block">
                      Pendientes Lote
                    </span>
                    <span
                      className={`text-xl font-bold ${
                        pendingHeads > 0 ? "text-amber-400" : "text-emerald-400"
                      }`}
                    >
                      {pendingHeads} <span className="text-xs font-normal text-zinc-500">cbz</span>
                    </span>
                    <span className="block text-[11px] text-zinc-400 mt-0.5">
                      de {totalBoughtHeads} compradas
                    </span>
                  </div>
                </div>

                {/* Barra acumulada */}
                <div>
                  <div className="flex justify-between items-end mb-2">
                    <span className="text-xs text-zinc-400">Acumulado del Lote</span>
                    <span className="text-sm font-bold text-zinc-100">
                      {totalAccumulatedHeads}{" "}
                      <span className="font-normal text-zinc-500">/ {totalBoughtHeads} cbz</span>
                    </span>
                  </div>
                  <div className="w-full bg-zinc-800 rounded-full h-2.5 overflow-hidden flex">
                    {prevPercent > 0 && (
                      <div
                        className="bg-cyan-500 h-2.5 transition-all"
                        style={{ width: `${prevPercent}%` }}
                        title={`Faenas anteriores: ${previousClosedHeads} cabezas`}
                      />
                    )}
                    {currentPercent > 0 && (
                      <div
                        className="bg-emerald-500 h-2.5 transition-all"
                        style={{ width: `${currentPercent}%` }}
                        title={`Esta faena: ${totalFaenaHeads} cabezas`}
                      />
                    )}
                  </div>
                  {previousClosedHeads > 0 && (
                    <div className="flex items-center gap-4 mt-2 text-[11px] text-zinc-400">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-cyan-500 inline-block" />
                        Otras faenas: {previousClosedHeads}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                        Esta faena: {totalFaenaHeads}
                      </span>
                    </div>
                  )}
                </div>

                {/* Desglose por Categoría */}
                <div className="space-y-3 pt-2 border-t border-zinc-800/70">
                  <h3 className="text-xs font-medium uppercase text-zinc-500">
                    Desglose por Categoría
                  </h3>
                  {Object.keys(boughtStats).map((itemName) => {
                    const bHeads = boughtStats[itemName]?.heads || 0;
                    const bWeight = boughtStats[itemName]?.weight || 0;
                    const prevH = prevStats[itemName]?.heads || 0;
                    const fHeads = faenaStats[itemName]?.heads || 0;
                    const fWeight = faenaStats[itemName]?.weight || 0;
                    const remH = Math.max(0, bHeads - prevH - fHeads);

                    const prevPct = bHeads > 0 ? Math.min(100, (prevH / bHeads) * 100) : 0;
                    const currPct =
                      bHeads > 0 ? Math.min(100 - prevPct, (fHeads / bHeads) * 100) : 0;

                    // Rendimiento estimado proporcional para las cabezas faenadas en ESTA faena
                    const estLiveWeightForThis = bHeads > 0 ? (bWeight / bHeads) * fHeads : 0;
                    const yieldPercent =
                      estLiveWeightForThis > 0 ? (fWeight / estLiveWeightForThis) * 100 : 0;

                    return (
                      <div
                        key={itemName}
                        className="bg-zinc-950 border border-zinc-800/60 rounded-lg p-3"
                      >
                        <div className="flex justify-between items-center mb-1">
                          <span className="font-medium text-zinc-200">{itemName}</span>
                          <span className="text-xs text-zinc-100 font-semibold">
                            {prevH + fHeads} / {bHeads} cbz
                          </span>
                        </div>
                        <div className="w-full bg-zinc-800 rounded-full h-1.5 mb-2 overflow-hidden flex">
                          {prevPct > 0 && (
                            <div
                              className="bg-cyan-500 h-1.5"
                              style={{ width: `${prevPct}%` }}
                            />
                          )}
                          {currPct > 0 && (
                            <div
                              className={`h-1.5 ${
                                prevH + fHeads > bHeads ? "bg-amber-400" : "bg-emerald-400"
                              }`}
                              style={{ width: `${currPct}%` }}
                            />
                          )}
                        </div>
                        <div className="flex justify-between text-xs text-zinc-400">
                          <span>
                            Esta: <strong className="text-emerald-400">{fHeads}</strong>
                            {prevH > 0 ? ` · Ant: ${prevH}` : ""}
                          </span>
                          <span className={remH > 0 ? "text-amber-400 font-medium" : "text-zinc-500"}>
                            Pend: {remH}
                          </span>
                        </div>
                        <div className="flex justify-between text-xs text-zinc-500 mt-1 pt-1 border-t border-zinc-900">
                          <span>Gancho: {fWeight.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg</span>
                          <span className="text-emerald-500/80">
                            Rend{fHeads < bHeads && fHeads > 0 ? " est." : ""}:{" "}
                            {yieldPercent.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Otras faenas del mismo lote */}
            {otherSlaughters.length > 0 && (
              <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-zinc-800 bg-zinc-950">
                  <h2 className="font-semibold text-zinc-100 text-sm">
                    Otras Faenas del Lote #{slaughter.batch.batchNumber}
                  </h2>
                </div>
                <div className="divide-y divide-zinc-800/70">
                  {otherSlaughters.map((other) => {
                    const otherSeq = getSlaughterSequence(slaughter.batch.slaughters, other.id);
                    const otherOpen = isSlaughterOpen(other, slaughter.batch);
                    const otherHeads = other.details.length * 0.5;
                    const otherWeight = other.details.reduce((acc, d) => acc + d.weight, 0);

                    return (
                      <Link
                        key={other.id}
                        href={`/operaciones/faena/${other.id}`}
                        className="flex items-center justify-between p-3.5 hover:bg-zinc-800/40 transition-colors"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-zinc-200">
                              Faena #{otherSeq.index}
                            </span>
                            {otherOpen ? (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">
                                <Clock className="w-2.5 h-2.5" /> En Proceso
                              </span>
                            ) : other.isPartial ? (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400">
                                <Split className="w-2.5 h-2.5" /> Parcial
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                                <CheckCircle2 className="w-2.5 h-2.5" /> Final
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            {new Date(other.date).toLocaleDateString()} · {otherHeads} cbz ·{" "}
                            {otherWeight.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-zinc-500" />
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* COLUMNA DER: FORMULARIO Y TABLA */}
        <div
          className={`lg:col-span-2 space-y-6 ${
            isHookPurchase ? "lg:col-span-2 lg:mx-auto lg:w-full lg:max-w-4xl" : ""
          }`}
        >
          {isOpen && (
            <FaenaForm
              slaughterId={slaughter.id}
              availableItems={availableItems}
              pendingByItemId={isHookPurchase ? {} : pendingByItemId}
              userRole={userRole}
            />
          )}

          <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-zinc-800 bg-zinc-950 flex justify-between items-center">
              <h2 className="font-semibold text-zinc-100">
                Registros de Medias Reses {isMultiSession ? `(Faena #${seq.index})` : ""}
              </h2>
              <span className="text-xs text-zinc-500 bg-zinc-800 px-2 py-1 rounded">
                Total: {slaughter.details.length} líneas ({totalFaenaHeads} cbz)
              </span>
            </div>

            <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
              <table className="w-full text-left text-sm relative">
                <thead className="bg-zinc-950 text-zinc-400 sticky top-0 shadow-md">
                  <tr>
                    <th className="px-4 py-3 font-medium">Categoría</th>
                    <th className="px-4 py-3 font-medium text-right">Peso (KG)</th>
                    <th className="px-4 py-3 font-medium text-right">Hora</th>
                    {isOpen && <th className="px-4 py-3 font-medium text-right">Acciones</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800 text-zinc-300">
                  {slaughter.details.map((d) => (
                    <tr key={d.id} className="hover:bg-zinc-800/50">
                      <td className="px-4 py-2 font-medium">{d.item.name}</td>
                      <td className="px-4 py-2 text-right font-medium text-emerald-400">
                        {d.weight.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-2 text-right text-xs text-zinc-500">
                        {new Date(d.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      {isOpen && (
                        <td className="px-4 py-2 text-right">
                          <form
                            action={async () => {
                              "use server";
                              const { deleteFaenaDetail } = await import("@/actions/faena");
                              await deleteFaenaDetail(d.id, slaughter.id);
                            }}
                          >
                            <button className="text-zinc-500 hover:text-rose-400 transition-colors p-1 rounded hover:bg-rose-500/10">
                              Eliminar
                            </button>
                          </form>
                        </td>
                      )}
                    </tr>
                  ))}
                  {slaughter.details.length === 0 && (
                    <tr>
                      <td colSpan={isOpen ? 4 : 3} className="px-4 py-8 text-center text-zinc-500">
                        No hay medias reses registradas en esta faena. Usa el formulario de arriba para comenzar.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
