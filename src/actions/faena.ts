"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { checkPeriodClosure } from "@/lib/closure";
import {
  computeSlaughterCostAllocation,
  getBatchSlaughterProgress,
  getSlaughterSequence,
  isSlaughterOpen,
} from "@/lib/livestock";

export async function initiateFaena(batchId: string) {
  try {
    await checkPeriodClosure(new Date());

    const slaughter = await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({
        where: { id: batchId },
        include: {
          closure: true,
          details: true,
          slaughters: { include: { details: true } },
          inventoryLots: true,
        },
      });

      if (!batch) {
        throw new Error("Lote no encontrado.");
      }
      if (!batch.closure || batch.status === "OPEN") {
        throw new Error("El lote debe tener el romaneo de compra cerrado antes de iniciar la faena.");
      }
      if (batch.isLiveSale) {
        throw new Error("Este lote fue enviado a Venta en Pie y no puede faenarse.");
      }
      if (batch.isHookPurchase) {
        throw new Error("Este lote es una Compra al Gancho.");
      }

      const progress = getBatchSlaughterProgress(batch);
      if (progress.hasOpenSlaughter) {
        throw new Error("Este lote ya tiene una faena en proceso. Ciérrala antes de iniciar otra.");
      }
      if (progress.isComplete) {
        throw new Error("La faena de este lote ya fue finalizada completamente.");
      }
      if (progress.pendingHeadsAfterClosed <= 0) {
        throw new Error("No quedan cabezas pendientes por faenar en este lote.");
      }

      const created = await tx.slaughter.create({
        data: {
          batchId,
          date: new Date(),
          status: "OPEN",
          isPartial: false,
        },
      });

      await tx.batch.update({
        where: { id: batchId },
        data: { status: "IN_SLAUGHTER" },
      });

      return created;
    });

    revalidatePath("/operaciones/faena");
    revalidatePath("/operaciones/lotes");

    return { success: true, data: slaughter };
  } catch (error: any) {
    console.error("Error initiating faena:", error);
    return { success: false, error: error.message };
  }
}

export async function cancelEmptyFaena(slaughterId: string) {
  try {
    await prisma.$transaction(async (tx) => {
      const slaughter = await tx.slaughter.findUnique({
        where: { id: slaughterId },
        include: {
          details: true,
          batch: {
            include: {
              slaughters: { select: { id: true } },
              inventoryLots: { select: { unitCost: true } },
            },
          },
        },
      });

      if (!slaughter) {
        throw new Error("Faena no encontrada.");
      }
      if (!isSlaughterOpen(slaughter, slaughter.batch)) {
        throw new Error("No se puede cancelar una faena que ya está cerrada.");
      }
      if (slaughter.details.length > 0) {
        throw new Error("Elimina primero todas las medias reses cargadas antes de cancelar esta faena.");
      }
      if (slaughter.batch.isHookPurchase) {
        throw new Error("No se puede cancelar una Compra al Gancho desde aquí.");
      }

      await tx.slaughter.delete({ where: { id: slaughterId } });

      await tx.batch.update({
        where: { id: slaughter.batchId },
        data: { status: "CLOSED" },
      });
    });

    revalidatePath("/operaciones/faena");
    revalidatePath("/operaciones/lotes");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function addFaenaDetail(data: {
  slaughterId: string;
  itemId: string;
  weight: number;
}) {
  try {
    const slaughter = await prisma.slaughter.findUnique({
      where: { id: data.slaughterId },
      include: {
        batch: {
          include: {
            slaughters: { select: { id: true } },
            inventoryLots: { select: { unitCost: true } },
          },
        },
      },
    });

    if (!slaughter || !isSlaughterOpen(slaughter, slaughter.batch)) {
      throw new Error("Esta faena ya se encuentra cerrada.");
    }

    const detail = await prisma.slaughterDetail.create({
      data: {
        slaughterId: data.slaughterId,
        itemId: data.itemId,
        weight: data.weight,
      },
    });

    revalidatePath(`/operaciones/faena/${data.slaughterId}`);
    return { success: true, data: detail };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function addBulkFaenaDetail(data: {
  slaughterId: string;
  itemId: string;
  totalWeight: number;
  heads: number;
}) {
  try {
    const slaughter = await prisma.slaughter.findUnique({
      where: { id: data.slaughterId },
      include: {
        batch: {
          include: {
            slaughters: { select: { id: true } },
            inventoryLots: { select: { unitCost: true } },
          },
        },
      },
    });

    if (!slaughter || !isSlaughterOpen(slaughter, slaughter.batch)) {
      throw new Error("Esta faena ya se encuentra cerrada.");
    }

    // 1 res = 2 medias reses (2 details).
    const numberOfDetails = data.heads * 2;
    const weightPerDetail = data.totalWeight / numberOfDetails;

    const detailsToCreate = Array.from({ length: numberOfDetails }).map(() => ({
      slaughterId: data.slaughterId,
      itemId: data.itemId,
      weight: weightPerDetail,
    }));

    await prisma.slaughterDetail.createMany({
      data: detailsToCreate,
    });

    revalidatePath(`/operaciones/faena/${data.slaughterId}`);
    return { success: true, count: numberOfDetails };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function deleteFaenaDetail(id: string, slaughterId: string) {
  try {
    const slaughter = await prisma.slaughter.findUnique({
      where: { id: slaughterId },
      include: {
        batch: {
          include: {
            slaughters: { select: { id: true } },
            inventoryLots: { select: { unitCost: true } },
          },
        },
      },
    });

    if (!slaughter || !isSlaughterOpen(slaughter, slaughter.batch)) {
      throw new Error("No se pueden eliminar registros de una faena cerrada.");
    }

    await prisma.slaughterDetail.delete({ where: { id } });
    revalidatePath(`/operaciones/faena/${slaughterId}`);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function closeFaena(
  slaughterId: string,
  payload: { totalWeight?: number; yieldPercent?: number; date?: Date; isPartial?: boolean }
) {
  try {
    const actionDate = payload.date || new Date();
    await checkPeriodClosure(actionDate);

    await prisma.$transaction(async (tx) => {
      const slaughter = await tx.slaughter.findUnique({
        where: { id: slaughterId },
        include: {
          details: true,
          batch: {
            include: {
              details: true,
              closure: { include: { prices: true } },
              slaughters: { include: { details: true } },
              inventoryLots: true,
            },
          },
        },
      });

      if (!slaughter) {
        throw new Error("Faena no encontrada.");
      }

      if (!isSlaughterOpen(slaughter, slaughter.batch)) {
        throw new Error("Esta faena ya fue cerrada anteriormente.");
      }

      if (slaughter.details.length === 0) {
        throw new Error("No puedes cerrar una faena sin medias reses cargadas.");
      }

      const previousClosedSlaughters = slaughter.batch.slaughters.filter(
        (s) => s.id !== slaughterId && !isSlaughterOpen(s, slaughter.batch)
      );
      const previousClosedDetails = previousClosedSlaughters.flatMap((s) => s.details);

      const totalBoughtHeads = slaughter.batch.details.reduce((acc, d) => acc + d.quantity, 0);
      const previousHeads = previousClosedDetails.length * 0.5;
      const currentHeads = slaughter.details.length * 0.5;
      const totalAccumulatedHeads = previousHeads + currentHeads;

      // Si el usuario marcó parcial pero ya cubrió o superó el total de cabezas compradas, se cierra como final.
      const effectiveIsPartial = Boolean(payload.isPartial) && totalAccumulatedHeads < totalBoughtHeads;

      const allocation = computeSlaughterCostAllocation({
        batchDetails: slaughter.batch.details,
        closurePrices: slaughter.batch.closure?.prices ?? [],
        existingMeatLots: slaughter.batch.inventoryLots,
        previousClosedDetails,
        currentSlaughterDetails: slaughter.details,
        isPartial: effectiveIsPartial,
      });

      const seq = getSlaughterSequence(slaughter.batch.slaughters, slaughterId);
      const isMultiSession = effectiveIsPartial || seq.index > 1;

      await tx.slaughter.update({
        where: { id: slaughterId },
        data: {
          status: "CLOSED",
          isPartial: effectiveIsPartial,
          totalCarcassWeight: allocation.totalCarcassWeight,
          performance: allocation.performance,
          ...(payload.date && { date: payload.date }),
        },
      });

      for (const itemAlloc of allocation.items) {
        const cleanCarcassKg = Math.round(itemAlloc.carcassWeight * 100) / 100;
        const inventoryLot = await tx.inventoryLot.create({
          data: {
            batchId: slaughter.batchId,
            slaughterId: slaughter.id,
            itemId: itemAlloc.itemId,
            initialStock: cleanCarcassKg,
            currentStock: cleanCarcassKg,
            unitCost: itemAlloc.unitCost,
            createdAt: actionDate,
          },
        });

        const concept = isMultiSession
          ? `Faena #${seq.index}${effectiveIsPartial ? " (Parcial)" : " (Final)"} Lote #${slaughter.batch.batchNumber}`
          : `Faena Lote #${slaughter.batch.batchNumber}`;

        await tx.inventoryMovement.create({
          data: {
            inventoryLotId: inventoryLot.id,
            itemId: itemAlloc.itemId,
            type: "IN",
            quantity: cleanCarcassKg,
            createdAt: actionDate,
            referenceId: slaughterId,
            concept,
          },
        });
      }

      // Al cerrar esta faena no queda ninguna sesión abierta en curso: el lote vuelve a CLOSED.
      // Si effectiveIsPartial = true, seguirá disponible en el módulo de Faena y mantendrá
      // su remanente proporcional en Stock en Pie automáticamente.
      await tx.batch.update({
        where: { id: slaughter.batchId },
        data: { status: "CLOSED" },
      });
    });

    revalidatePath("/operaciones/faena");
    revalidatePath(`/operaciones/faena/${slaughterId}`);
    revalidatePath("/operaciones/lotes");
    revalidatePath("/inventario");
    revalidatePath("/operaciones/ventas/nuevo");
    revalidatePath("/operaciones/finanzas/cierre-mensual");
    revalidatePath("/");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function sendBatchToLiveSale(batchId: string) {
  try {
    await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({
        where: { id: batchId },
        include: {
          details: true,
          closure: { include: { prices: true } },
          slaughters: true,
        },
      });

      if (!batch || batch.status !== "CLOSED") {
        throw new Error("El lote debe estar cerrado (Romaneo) para enviarlo a Venta en Pie.");
      }

      if (batch.slaughters.length > 0) {
        throw new Error("No se puede enviar a Venta en Pie un lote que ya tiene faenas registradas.");
      }

      // Para cada artículo en el lote, creamos su InventoryLot
      const weightPerItem = batch.details.reduce((acc, d) => {
        if (!acc[d.itemId]) acc[d.itemId] = 0;
        acc[d.itemId] += d.netWeight; // usamos el peso neto de la compra
        return acc;
      }, {} as Record<string, number>);

      for (const [itemId, totalWeight] of Object.entries(weightPerItem)) {
        // Encontrar cuánto se pagó por este artículo en el romaneo (closure)
        let unitCost = 0;
        let liquidWeightToStock = totalWeight;

        if (batch.closure && batch.closure.prices) {
          const pricesForItem = batch.closure.prices.filter((p: any) => p.itemId === itemId);
          if (pricesForItem.length > 0) {
            liquidWeightToStock = pricesForItem.reduce((sum: number, p: any) => sum + p.liquidWeight, 0);
            const totalPaidForItem = pricesForItem.reduce(
              (sum: number, p: any) => sum + p.liquidWeight * p.pricePerKg,
              0
            );
            unitCost = liquidWeightToStock > 0 ? totalPaidForItem / liquidWeightToStock : 0;
          }
        }

        const cleanLiquidKg = Math.round(liquidWeightToStock * 100) / 100;

        // Crear InventoryLot para este batch
        const inventoryLot = await tx.inventoryLot.create({
          data: {
            batchId: batch.id,
            itemId: itemId,
            initialStock: cleanLiquidKg,
            currentStock: cleanLiquidKg,
            unitCost: unitCost,
          },
        });

        // Registrar movimiento de Entrada apuntando al lote
        await tx.inventoryMovement.create({
          data: {
            inventoryLotId: inventoryLot.id,
            itemId: itemId,
            type: "IN",
            quantity: cleanLiquidKg,
            referenceId: batchId,
            concept: `Ingreso por Venta en Pie - Lote #${batch.batchNumber}`,
          },
        });
      }

      // Marcamos el lote como isLiveSale para que no aparezca en Faena
      await tx.batch.update({
        where: { id: batchId },
        data: { isLiveSale: true },
      });
    });

    revalidatePath("/operaciones/faena");
    revalidatePath("/inventario");
    revalidatePath("/");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function registerMenudencias(data: {
  batchId: string;
  quantity: number;
  slaughterId?: string;
}) {
  try {
    const { batchId, quantity, slaughterId } = data;
    await checkPeriodClosure(new Date());

    if (!quantity || isNaN(quantity) || quantity <= 0) {
      throw new Error("La cantidad debe ser mayor a 0.");
    }

    await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({
        where: { id: batchId },
        include: { details: true, slaughters: { include: { details: true } } },
      });

      if (!batch) {
        throw new Error("Lote no encontrado.");
      }

      let totalHeads = batch.details.reduce((acc, d) => acc + d.quantity, 0);
      if (batch.isHookPurchase) {
        const allSlaughterDetails = batch.slaughters.reduce((acc, s) => acc + s.details.length, 0);
        totalHeads = Math.ceil(allSlaughterDetails / 2);
      }

      let item = await tx.item.findUnique({
        where: { code: "MENUDENCIA-LOTE" },
      });

      if (!item) {
        item = await tx.item.create({
          data: {
            code: "MENUDENCIA-LOTE",
            name: "Lote de Menudencias",
            category: "Menudencia",
            unit: "UN",
            isSlaughterable: false,
            description: "Menudencias generadas por faena de un lote",
          },
        });
      }

      const existingLot = await tx.inventoryLot.findFirst({
        where: {
          batchId: batchId,
          itemId: item.id,
        },
      });

      const alreadyLoaded = existingLot ? existingLot.initialStock : 0;

      if (totalHeads > 0 && alreadyLoaded + quantity > totalHeads) {
        throw new Error(
          `La suma de menudencias (${alreadyLoaded + quantity}) no puede superar la cantidad de animales del lote (${totalHeads}). Disponible para cargar: ${Math.max(0, totalHeads - alreadyLoaded)}.`
        );
      }

      if (existingLot) {
        await tx.inventoryLot.update({
          where: { id: existingLot.id },
          data: {
            initialStock: existingLot.initialStock + quantity,
            currentStock: existingLot.currentStock + quantity,
          },
        });

        await tx.inventoryMovement.create({
          data: {
            inventoryLotId: existingLot.id,
            itemId: item.id,
            type: "IN",
            quantity: quantity,
            referenceId: slaughterId || batchId,
            concept: `Carga adicional de Menudencias Lote #${batch.batchNumber}`,
          },
        });
      } else {
        const newLot = await tx.inventoryLot.create({
          data: {
            batchId: batchId,
            itemId: item.id,
            initialStock: quantity,
            currentStock: quantity,
            unitCost: 0, // Menudencias gratis como premio
          },
        });

        await tx.inventoryMovement.create({
          data: {
            inventoryLotId: newLot.id,
            itemId: item.id,
            type: "IN",
            quantity: quantity,
            referenceId: slaughterId || batchId,
            concept: `Carga inicial de Menudencias Lote #${batch.batchNumber}`,
          },
        });
      }
    });

    if (slaughterId) {
      revalidatePath(`/operaciones/faena/${slaughterId}`);
    }
    revalidatePath("/operaciones/faena");
    revalidatePath("/inventario");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createHookPurchase(data: {
  date: Date;
  providerId: string;
  slaughterhouseId?: string;
  description?: string;
}) {
  try {
    await checkPeriodClosure(new Date(data.date));

    const result = await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.create({
        data: {
          date: data.date,
          providerId: data.providerId,
          slaughterhouseId: data.slaughterhouseId?.trim() || null,
          description: data.description?.toUpperCase(),
          status: "IN_SLAUGHTER",
          isHookPurchase: true,
        },
      });

      const slaughter = await tx.slaughter.create({
        data: {
          batchId: batch.id,
          date: new Date(),
          status: "OPEN",
          isPartial: false,
        },
      });
      return slaughter;
    });

    revalidatePath("/operaciones/faena");
    return { success: true, data: result };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function closeHookPurchase(
  slaughterId: string,
  payload: {
    prices: { itemId: string; pricePerKg: number; liquidWeight: number }[];
  }
) {
  try {
    await checkPeriodClosure(new Date());

    await prisma.$transaction(async (tx) => {
      const slaughter = await tx.slaughter.findUnique({
        where: { id: slaughterId },
        include: {
          details: true,
          batch: {
            include: {
              slaughters: { select: { id: true } },
              inventoryLots: { select: { unitCost: true } },
            },
          },
        },
      });
      if (!slaughter) throw new Error("Faena no encontrada");
      if (!isSlaughterOpen(slaughter, slaughter.batch)) {
        throw new Error("Esta compra al gancho ya fue cerrada.");
      }

      const totalWeight = slaughter.details.reduce((acc, d) => acc + d.weight, 0);
      let totalValue = 0;

      payload.prices.forEach((segment) => {
        totalValue += segment.liquidWeight * segment.pricePerKg;
      });

      // 1. Update Slaughter
      await tx.slaughter.update({
        where: { id: slaughterId },
        data: {
          status: "CLOSED",
          isPartial: false,
          totalCarcassWeight: totalWeight,
          performance: 100,
        },
      });

      // 2. Create BatchClosure
      await tx.batchClosure.create({
        data: {
          batchId: slaughter.batchId,
          totalHeads: Math.ceil(slaughter.details.length / 2),
          totalGrossWeight: totalWeight,
          discountWeight: 0,
          totalLiquidWeight: totalWeight,
          totalValue,
          discountAmount: 0,
          netValue: totalValue,
          prices: {
            create: payload.prices.map((p) => ({
              itemId: p.itemId,
              liquidWeight: p.liquidWeight,
              pricePerKg: p.pricePerKg,
            })),
          },
        },
      });

      // 3. Create InventoryLots
      const weightPerItem = slaughter.details.reduce((acc, d) => {
        if (!acc[d.itemId]) acc[d.itemId] = 0;
        acc[d.itemId] += d.weight;
        return acc;
      }, {} as Record<string, number>);

      for (const [itemId, totalItemWeight] of Object.entries(weightPerItem)) {
        let totalPaidForItem = 0;
        const pricesForItem = payload.prices.filter((p: any) => p.itemId === itemId);
        totalPaidForItem = pricesForItem.reduce(
          (sum: number, p: any) => sum + p.liquidWeight * p.pricePerKg,
          0
        );

        const cleanHookKg = Math.round(totalItemWeight * 100) / 100;
        const unitCost = cleanHookKg > 0 ? totalPaidForItem / cleanHookKg : 0;

        const inventoryLot = await tx.inventoryLot.create({
          data: {
            batchId: slaughter.batchId,
            slaughterId: slaughter.id,
            itemId: itemId,
            initialStock: cleanHookKg, // Gancho
            currentStock: cleanHookKg,
            unitCost: unitCost,
          },
        });

        await tx.inventoryMovement.create({
          data: {
            inventoryLotId: inventoryLot.id,
            itemId: itemId,
            type: "IN",
            quantity: cleanHookKg,
            referenceId: slaughterId,
            concept: `Compra al Gancho Lote #${slaughter.batch.batchNumber}`,
          },
        });
      }

      // 4. Create AccountPayable
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 7);

      await tx.accountPayable.create({
        data: {
          sourceId: slaughter.batchId,
          type: "BATCH_PURCHASE",
          providerId: slaughter.batch.providerId,
          amount: totalValue,
          status: "PENDING",
          dueDate,
        },
      });

      // 5. Update Batch Status
      await tx.batch.update({
        where: { id: slaughter.batchId },
        data: { status: "CLOSED" },
      });
    });

    revalidatePath("/operaciones/faena");
    revalidatePath(`/operaciones/faena/${slaughterId}`);
    revalidatePath("/inventario");
    revalidatePath("/");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
