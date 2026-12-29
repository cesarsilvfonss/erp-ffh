"use server";

import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getLastClosure } from "@/lib/closure";
import { addDaysYmd, dateFromInputPY } from "@/lib/dates";
import {
  BatchImportPreview,
  buildBatchDescriptionWithInternalLot,
  CatalogSnapshot,
  ImportIssue,
  parseAndValidateBatchExcel,
  VIRTUAL_MENUDENCIA_ITEM_ID,
} from "@/lib/excel-batch-import";
import { getServerSession } from "next-auth/next";
import { revalidatePath } from "next/cache";

async function assertAuthorizedSession() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    throw new Error("No autenticado. Inicie sesión nuevamente.");
  }
  const role = session.user.role;
  if (role !== "ADMIN" && role !== "ADMINISTRATION") {
    throw new Error("No tiene permisos para utilizar la Carga Rápida de Lotes.");
  }
  return session;
}

async function loadCatalogSnapshot(db: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0]): Promise<CatalogSnapshot> {
  const [providers, clients, items, expenseCategories, existingBatches, lastClosureRecord] =
    await Promise.all([
      db.provider.findMany({
        select: {
          id: true,
          ruc: true,
          legalName: true,
          tradeName: true,
          isSlaughterhouse: true,
        },
      }),
      db.client.findMany({
        select: {
          id: true,
          ruc: true,
          legalName: true,
          tradeName: true,
          paymentTermDays: true,
          isIvaRetainer: true,
          isRentRetainer: true,
        },
      }),
      db.item.findMany({
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          unit: true,
          status: true,
          isSlaughterable: true,
        },
      }),
      db.expenseCategory.findMany({
        select: {
          id: true,
          name: true,
          isActive: true,
        },
      }),
      db.batch.findMany({
        select: {
          id: true,
          batchNumber: true,
          description: true,
        },
      }),
      db.monthlyClosure.findFirst({
        where: { status: "CLOSED" },
        orderBy: { periodEnd: "desc" },
        select: { closingDate: true, periodEnd: true },
      }),
    ]);

  return {
    providers,
    clients,
    items,
    expenseCategories,
    existingBatches,
    lastClosure: lastClosureRecord ?? (await getLastClosure()),
  };
}

export type ValidateBatchExcelResponse = {
  success: boolean;
  valid: boolean;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  preview: BatchImportPreview | null;
  error?: string;
};

/**
 * Paso 1 (Solo lectura): Valida el archivo Excel contra todos los catálogos,
 * reglas contables y cierres de período, devolviendo errores detallados o el resumen previo.
 */
export async function validateBatchExcelAction(
  formData: FormData
): Promise<ValidateBatchExcelResponse> {
  try {
    await assertAuthorizedSession();

    const file = formData.get("file");
    if (!file || !(file instanceof File) || file.size === 0) {
      return {
        success: false,
        valid: false,
        errors: [
          {
            section: "ARCHIVO",
            message: "Seleccione un archivo Excel (.xlsx) válido para analizar.",
          },
        ],
        warnings: [],
        preview: null,
      };
    }

    const arrayBuffer = await file.arrayBuffer();
    const catalogs = await loadCatalogSnapshot(prisma);
    const parsed = await parseAndValidateBatchExcel(Buffer.from(arrayBuffer), catalogs);

    return {
      success: true,
      valid: parsed.valid,
      errors: parsed.errors,
      warnings: parsed.warnings,
      preview: parsed.preview,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Error inesperado al validar el archivo.";
    console.error("Error validating batch excel:", error);
    return {
      success: false,
      valid: false,
      errors: [{ section: "ARCHIVO", message: msg }],
      warnings: [],
      preview: null,
      error: msg,
    };
  }
}

export type ConfirmBatchExcelResponse = {
  success: boolean;
  error?: string;
  errors?: ImportIssue[];
  created?: {
    batchId: string;
    batchNumber: number;
    internalLot: string;
    createdProviderName?: string;
    expensesCount: number;
    salesCount: number;
  };
};

/**
 * Paso 2 (Transacción Atómica): Re-valida el archivo dentro de prisma.$transaction y crea
 * Lote, Romaneo/Cierre, Faena, Inventario, Menudencias, Gastos, Ventas y Cuentas por Pagar/Cobrar.
 * Si cualquier paso falla, se hace rollback completo sin dejar registros parciales.
 */
export async function confirmBatchExcelImportAction(
  formData: FormData
): Promise<ConfirmBatchExcelResponse> {
  try {
    const session = await assertAuthorizedSession();

    const file = formData.get("file");
    if (!file || !(file instanceof File) || file.size === 0) {
      return {
        success: false,
        error: "No se recibió el archivo Excel para confirmar la importación.",
      };
    }

    const fileBuffer = Buffer.from(await file.arrayBuffer());

    const txResult = await prisma.$transaction(
      async (tx) => {
        const catalogs = await loadCatalogSnapshot(tx);
        const parsed = await parseAndValidateBatchExcel(fileBuffer, catalogs);

        if (!parsed.valid || !parsed.preview) {
          return {
            abortedWithValidationErrors: true as const,
            errors: parsed.errors,
          };
        }

        const pv = parsed.preview;
        const purchaseDate = dateFromInputPY(pv.general.purchaseDateYmd);
        const slaughterDate = pv.general.slaughterDateYmd
          ? dateFromInputPY(pv.general.slaughterDateYmd)
          : purchaseDate;
        const expenseDate = dateFromInputPY(pv.expenses.dateYmd || pv.general.purchaseDateYmd);

        // 1. Resolver o crear Proveedor del Lote
        let providerId = pv.general.provider.id;
        let createdProviderName: string | undefined;

        if (!providerId && pv.general.provider.willCreate) {
          const newProvider = await tx.provider.create({
            data: {
              legalName: pv.general.provider.legalName,
              ruc: pv.general.provider.ruc,
              isSlaughterhouse: false,
            },
          });
          providerId = newProvider.id;
          createdProviderName = `${newProvider.legalName} (RUC: ${newProvider.ruc})`;
        }

        if (!providerId) {
          throw new Error("No se pudo resolver el proveedor de la compra.");
        }

        // 2. Resolver o crear proveedor genérico "VARIOS" si algún gasto lo requiere
        let variosProviderId: string | null = null;
        if (pv.expenses.willCreateVariosProvider) {
          if (pv.general.provider.legalName === "VARIOS") {
            variosProviderId = providerId;
          } else {
            const existingVarios = await tx.provider.findFirst({
              where: { legalName: "VARIOS" },
            });
            if (existingVarios) {
              variosProviderId = existingVarios.id;
            } else {
              const createdVarios = await tx.provider.create({
                data: {
                  legalName: "VARIOS",
                  ruc: `INT-VARIOS-${Math.floor(100000 + Math.random() * 900000)}`,
                  isSlaughterhouse: false,
                },
              });
              variosProviderId = createdVarios.id;
            }
          }
        }

        // 3. Crear Lote (Batch)
        const isHookPurchase = pv.general.mode === "AL_GANCHO";
        const isLiveSale = pv.general.mode === "VENTA_EN_PIE";

        const batch = await tx.batch.create({
          data: {
            date: purchaseDate,
            providerId,
            slaughterhouseId: pv.general.slaughterhouse?.id ?? null,
            description: buildBatchDescriptionWithInternalLot(pv.general.internalLot),
            status: "CLOSED",
            isHookPurchase,
            isLiveSale,
          },
        });

        // 4. Crear Detalle de Romaneo (BatchDetail) para compras en pie
        if (!isHookPurchase) {
          await tx.batchDetail.createMany({
            data: pv.purchase.rows.map((r) => ({
              batchId: batch.id,
              itemId: r.itemId,
              condition: "GORDO",
              quantity: r.heads,
              netWeight: r.grossWeight,
            })),
          });
        }

        // 5. Crear Cierre de Compra (BatchClosure + BatchClosurePrice) y Cuenta por Pagar
        const discountWeight = Number(
          (pv.purchase.totalGrossWeight - pv.purchase.totalLiquidWeight).toFixed(2)
        );

        await tx.batchClosure.create({
          data: {
            batchId: batch.id,
            totalHeads: isHookPurchase ? pv.slaughter.totalHeads : pv.purchase.totalHeads,
            totalGrossWeight: pv.purchase.totalGrossWeight,
            discountWeight: Math.max(0, discountWeight),
            totalLiquidWeight: pv.purchase.totalLiquidWeight,
            totalValue: pv.purchase.totalAmount,
            discountAmount: 0,
            netValue: pv.purchase.totalAmount,
            prices: {
              create: pv.purchase.rows.map((r) => ({
                itemId: r.itemId,
                liquidWeight: r.liquidWeight,
                pricePerKg: r.pricePerKg,
              })),
            },
          },
        });

        const purchaseDueDate = dateFromInputPY(addDaysYmd(pv.general.purchaseDateYmd, 7));
        await tx.accountPayable.create({
          data: {
            sourceId: batch.id,
            type: "BATCH_PURCHASE",
            providerId,
            amount: pv.purchase.totalAmount,
            status: "PENDING",
            dueDate: purchaseDueDate,
          },
        });

        // Mapa de itemId -> inventoryLotId creado en este lote
        const inventoryLotIdByItem = new Map<string, string>();
        let realMenudenciaItemId: string | null = null;

        // 6. Registrar Faena + Stock en Cámara (o Stock directo en Venta en Pie)
        if (isLiveSale) {
          for (const st of pv.stockSummary) {
            const invLot = await tx.inventoryLot.create({
              data: {
                batchId: batch.id,
                itemId: st.itemId,
                initialStock: st.initialStock,
                currentStock: st.initialStock,
                unitCost: st.unitCost,
                createdAt: purchaseDate,
              },
            });
            inventoryLotIdByItem.set(st.itemId, invLot.id);

            await tx.inventoryMovement.create({
              data: {
                inventoryLotId: invLot.id,
                itemId: st.itemId,
                type: "IN",
                quantity: st.initialStock,
                referenceId: batch.id,
                concept: `Ingreso por Venta en Pie - Lote #${batch.batchNumber}`,
                createdAt: purchaseDate,
              },
            });
          }
        } else if (pv.slaughter.hasSlaughter) {
          const slaughter = await tx.slaughter.create({
            data: {
              batchId: batch.id,
              date: slaughterDate,
              status: "CLOSED",
              isPartial: false,
              totalCarcassWeight: pv.slaughter.totalCarcassWeight,
              performance: pv.slaughter.overallYieldPercent,
            },
          });

          // Generar medias reses (heads * 2) igual que en addBulkFaenaDetail
          const halfCarcassesData: {
            slaughterId: string;
            itemId: string;
            weight: number;
          }[] = [];

          for (const sr of pv.slaughter.rows) {
            const count = sr.heads * 2;
            const weightPerHalf = sr.carcassWeight / count;
            for (let i = 0; i < count; i++) {
              halfCarcassesData.push({
                slaughterId: slaughter.id,
                itemId: sr.itemId,
                weight: weightPerHalf,
              });
            }
          }

          if (halfCarcassesData.length > 0) {
            await tx.slaughterDetail.createMany({
              data: halfCarcassesData,
            });
          }

          // Crear InventoryLot para cada artículo cárnico
          for (const st of pv.stockSummary) {
            if (st.itemId === VIRTUAL_MENUDENCIA_ITEM_ID) continue;
            const catItem = catalogs.items.find((i) => i.id === st.itemId);
            if (catItem?.code === "MENUDENCIA-LOTE") continue;

            const cleanInitKg = Math.round(st.initialStock * 100) / 100;
            const invLot = await tx.inventoryLot.create({
              data: {
                batchId: batch.id,
                slaughterId: slaughter.id,
                itemId: st.itemId,
                initialStock: cleanInitKg,
                currentStock: cleanInitKg,
                unitCost: st.unitCost,
                createdAt: slaughterDate,
              },
            });
            inventoryLotIdByItem.set(st.itemId, invLot.id);

            await tx.inventoryMovement.create({
              data: {
                inventoryLotId: invLot.id,
                itemId: st.itemId,
                type: "IN",
                quantity: cleanInitKg,
                referenceId: slaughter.id,
                concept: isHookPurchase
                  ? `Compra al Gancho Lote #${batch.batchNumber}`
                  : `Faena Lote #${batch.batchNumber}`,
                createdAt: slaughterDate,
              },
            });
          }

          // Ingresar Menudencias (costo 0) si corresponde
          if (pv.slaughter.totalMenudencias > 0) {
            let menItem = await tx.item.findUnique({
              where: { code: "MENUDENCIA-LOTE" },
            });
            if (!menItem) {
              menItem = await tx.item.create({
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
            realMenudenciaItemId = menItem.id;

            const menLot = await tx.inventoryLot.create({
              data: {
                batchId: batch.id,
                itemId: menItem.id,
                initialStock: pv.slaughter.totalMenudencias,
                currentStock: pv.slaughter.totalMenudencias,
                unitCost: 0,
                createdAt: slaughterDate,
              },
            });
            inventoryLotIdByItem.set(menItem.id, menLot.id);
            inventoryLotIdByItem.set(VIRTUAL_MENUDENCIA_ITEM_ID, menLot.id);

            await tx.inventoryMovement.create({
              data: {
                inventoryLotId: menLot.id,
                itemId: menItem.id,
                type: "IN",
                quantity: pv.slaughter.totalMenudencias,
                referenceId: batch.id,
                concept: `Carga inicial de Menudencias Lote #${batch.batchNumber}`,
                createdAt: slaughterDate,
              },
            });
          }
        }

        // 7. Crear Gastos del Lote y sus Cuentas por Pagar
        for (const exp of pv.expenses.rows) {
          const expProvId = exp.providerId ?? variosProviderId;
          if (!expProvId) {
            throw new Error(`No se pudo resolver el proveedor para el gasto ${exp.categoryName}.`);
          }

          const createdExp = await tx.expense.create({
            data: {
              date: expenseDate,
              batchId: batch.id,
              categoryId: exp.categoryId,
              providerId: expProvId,
              description: `LOTE #${batch.batchNumber} (INTERNO ${pv.general.internalLot}) - ${exp.categoryName}`,
              amount: exp.amount,
            },
          });

          await tx.accountPayable.create({
            data: {
              sourceId: createdExp.id,
              type: "EXPENSE",
              providerId: expProvId,
              amount: exp.amount,
              status: "PENDING",
              dueDate: expenseDate,
            },
          });
        }

        // 8. Crear Ventas, Cuentas por Cobrar y descontar Stock en Cámara
        for (const gSale of pv.sales.groupedSales) {
          const saleDate = dateFromInputPY(gSale.dateYmd);
          const saleDueDate = dateFromInputPY(
            addDaysYmd(gSale.dateYmd, gSale.paymentTermDays)
          );

          const resolvedDetails = gSale.items.map((it) => {
            const actualItemId =
              it.itemId === VIRTUAL_MENUDENCIA_ITEM_ID ? realMenudenciaItemId : it.itemId;
            const invLotId = inventoryLotIdByItem.get(it.itemId);
            if (!actualItemId || !invLotId) {
              throw new Error(
                `No se encontró el lote de inventario para el artículo "${it.itemName}".`
              );
            }
            return {
              itemId: actualItemId,
              inventoryLotId: invLotId,
              quantityKg: it.quantity,
              salePrice: it.unitPrice,
              totalValue: it.subtotal,
              costAtSale: it.unitCost,
            };
          });

          const createdSale = await tx.sale.create({
            data: {
              clientId: gSale.clientId,
              date: saleDate,
              invoiceNumber: gSale.invoiceNumber,
              status: "CONFIRMED",
              totalValue: gSale.grossAmount,
              ivaRetention: gSale.ivaRetention,
              rentRetention: gSale.rentRetention,
              netValue: gSale.netAmount,
              isInitialSale: false,
              details: {
                create: resolvedDetails,
              },
            },
          });

          await tx.accountReceivable.create({
            data: {
              saleId: createdSale.id,
              clientId: gSale.clientId,
              amount: gSale.grossAmount,
              dueDate: saleDueDate,
              status: "PENDING",
            },
          });

          for (const d of resolvedDetails) {
            const currLot = await tx.inventoryLot.findUnique({
              where: { id: d.inventoryLotId },
              select: { currentStock: true },
            });
            const rem = (currLot?.currentStock || 0) - d.quantityKg;
            const cleanNext = rem <= 0.005 ? 0 : Math.round(rem * 100) / 100;
            await tx.inventoryLot.update({
              where: { id: d.inventoryLotId },
              data: {
                currentStock: cleanNext,
              },
            });

            await tx.inventoryMovement.create({
              data: {
                inventoryLotId: d.inventoryLotId,
                itemId: d.itemId,
                type: "OUT",
                quantity: d.quantityKg,
                referenceId: createdSale.id,
                concept: `Venta Factura ${gSale.invoiceNumber || "S/N"}`,
                createdAt: saleDate,
              },
            });
          }
        }

        // 9. Registrar en AuditLog para trazabilidad completa
        if (session.user.id) {
          const existingUser = await tx.user.findUnique({
            where: { id: session.user.id },
            select: { id: true },
          });
          if (existingUser) {
            await tx.auditLog.create({
              data: {
                userId: existingUser.id,
                action: "CREATE",
                entity: "BatchExcelImport",
                entityId: batch.id,
                newValue: JSON.stringify({
                  batchNumber: batch.batchNumber,
                  internalLot: pv.general.internalLot,
                  mode: pv.general.mode,
                  totalPurchase: pv.purchase.totalAmount,
                  totalExpenses: pv.expenses.totalAmount,
                  totalSales: pv.sales.totalGrossRevenue,
                  salesCount: pv.sales.groupedSales.length,
                }),
              },
            });
          }
        }

        return {
          abortedWithValidationErrors: false as const,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          internalLot: pv.general.internalLot,
          createdProviderName,
          expensesCount: pv.expenses.rows.length,
          salesCount: pv.sales.groupedSales.length,
        };
      },
      {
        maxWait: 10000,
        timeout: 30000,
      }
    );

    if (txResult.abortedWithValidationErrors) {
      return {
        success: false,
        error: "La validación detectó errores en el archivo. No se importó ningún registro.",
        errors: txResult.errors,
      };
    }

    revalidatePath("/");
    revalidatePath("/operaciones/lotes");
    revalidatePath("/operaciones/lotes/reporte");
    revalidatePath("/operaciones/faena");
    revalidatePath("/inventario");
    revalidatePath("/operaciones/gastos");
    revalidatePath("/operaciones/ventas");
    revalidatePath("/operaciones/finanzas/cuentas-pagar");
    revalidatePath("/operaciones/finanzas/cuentas-cobrar");
    revalidatePath("/operaciones/finanzas/reporte-saldos");
    revalidatePath("/terceros/proveedores");

    return {
      success: true,
      created: {
        batchId: txResult.batchId,
        batchNumber: txResult.batchNumber,
        internalLot: txResult.internalLot,
        createdProviderName: txResult.createdProviderName,
        expensesCount: txResult.expensesCount,
        salesCount: txResult.salesCount,
      },
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Error inesperado al registrar el lote.";
    console.error("Error confirming batch excel import:", error);
    return {
      success: false,
      error: msg,
    };
  }
}
