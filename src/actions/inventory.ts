"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

import { checkPeriodClosure } from "@/lib/closure";

export async function registerMerma(data: {
  inventoryLotId: string;
  quantityKg: number;
  description?: string;
}) {
  try {
    const { inventoryLotId, quantityKg, description } = data;

    if (!quantityKg || isNaN(quantityKg) || quantityKg <= 0) {
      throw new Error("La cantidad debe ser mayor a 0.");
    }

    await checkPeriodClosure(new Date());

    await prisma.$transaction(async (tx) => {
      const lot = await tx.inventoryLot.findUnique({
        where: { id: inventoryLotId }
      });

      if (!lot) {
        throw new Error("Lote no encontrado.");
      }

      const round2 = (v: number) => Math.round(v * 100) / 100;
      const available = round2(lot.currentStock);
      const qty = round2(quantityKg);

      if (available + 0.005 < qty) {
        throw new Error(`Stock insuficiente. Stock actual: ${available} kg.`);
      }

      const remaining = available - qty;
      const nextStock = remaining <= 0.005 ? 0 : round2(remaining);

      // Descontar stock redondeado a 2 decimales
      await tx.inventoryLot.update({
        where: { id: inventoryLotId },
        data: { currentStock: nextStock }
      });

      // Crear movimiento de salida
      await tx.inventoryMovement.create({
        data: {
          inventoryLotId: lot.id,
          itemId: lot.itemId,
          type: "OUT",
          quantity: qty,
          concept: `MERMA DE CAMARA${description ? ': ' + description : ''}`
        }
      });
    });

    revalidatePath("/inventario");
    revalidatePath("/operaciones/inventario");
    revalidatePath("/");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
