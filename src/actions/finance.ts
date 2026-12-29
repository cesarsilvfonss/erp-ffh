"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";

import { checkPeriodClosure, assertNotFutureDate } from "@/lib/closure";

export async function processPayment(data: {
  receivableId: string;
  date: string;
  payments: Array<{
    amount: number;
    method: string;
    reference?: string;
    bankAccountId?: string;
    checkBank?: string;
    checkNumber?: string;
    issueDate?: string;
    dueDate?: string;
  }>;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return { success: false, error: "No autenticado" };
    }

    await checkPeriodClosure(new Date(data.date + "T12:00:00Z"));
    assertNotFutureDate(new Date(data.date + "T12:00:00Z"));

    return await prisma.$transaction(async (tx) => {
      const receivable = await tx.accountReceivable.findUnique({
        where: { id: data.receivableId },
        include: { client: true }
      });

      if (!receivable) throw new Error("Cuenta a cobrar no encontrada");

      const balance = receivable.amount - receivable.paidAmount;
      
      const totalToPay = data.payments.reduce((acc, p) => acc + p.amount, 0);

      if (totalToPay <= 0) throw new Error("El monto total a pagar debe ser mayor a 0");
      // Permitimos un pequeño margen por problemas de redondeo en retenciones
      if (totalToPay > balance + 1) throw new Error("El monto de los pagos supera el saldo pendiente");

      let newPaidAmount = receivable.paidAmount;

      for (const p of data.payments) {
        newPaidAmount += p.amount;

        // 1. Create the Payment record
        const payment = await tx.payment.create({
          data: {
            accountReceivableId: data.receivableId,
            amount: p.amount,
            method: p.method === "RETENTION_IVA" || p.method === "RETENTION_RENTA" ? "RETENTION" : (p.method as any),
            date: new Date(data.date + "T12:00:00Z"),
            reference: p.method === "RETENTION_IVA" ? "RETENCION_IVA" : p.method === "RETENTION_RENTA" ? "RETENCION_RENTA" : (p.reference || null),
            bankAccountId: p.method === "CASH" || p.method === "TRANSFER" ? p.bankAccountId : null,
          }
        });

        // 2. If it's CASH or TRANSFER, create a Transaction to update Bank Balance
        if ((p.method === "CASH" || p.method === "TRANSFER") && p.bankAccountId) {
          const transaction = await tx.transaction.create({
            data: {
              bankAccountId: p.bankAccountId,
              date: new Date(data.date + "T12:00:00Z"),
              type: "INCOME",
              amount: p.amount,
              reference: p.reference,
              concept: `Cobro de Cliente: ${receivable.client.legalName}`,
              userId: session.user.id
            }
          });

          // Link payment to transaction
          await tx.payment.update({
            where: { id: payment.id },
            data: { transactionId: transaction.id }
          });
        }

        // 3. If it's CHECK, create Check record
        if (p.method === "CHECK" && p.checkBank && p.checkNumber && p.issueDate && p.dueDate) {
          await tx.check.create({
            data: {
              paymentId: payment.id,
              bankName: p.checkBank,
              checkNumber: p.checkNumber,
              issueDate: new Date(p.issueDate + "T12:00:00Z"),
              dueDate: new Date(p.dueDate + "T12:00:00Z"),
              amount: p.amount,
              status: "IN_PORTFOLIO"
            }
          });
        }
      }

      // 4. Update the Receivable
      const newStatus = newPaidAmount >= receivable.amount - 1 ? "PAID" : "PARTIAL";
      await tx.accountReceivable.update({
        where: { id: data.receivableId },
        data: {
          paidAmount: newPaidAmount,
          status: newStatus
        }
      });

      revalidatePath("/operaciones/finanzas/cuentas-cobrar");
      return { success: true };
    });
  } catch (error: any) {
    console.error("Error processing payment:", error);
    return { success: false, error: error.message };
  }
}

export async function createLoan(data: {
  providerId: string;
  bankAccountId: string;
  date: string;
  principalAmount: number;
  concept: string;
  quotas: { date: string; amount: number }[];
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return { success: false, error: "No autenticado" };
    }

    await checkPeriodClosure(new Date(data.date + "T12:00:00Z"));

    if (!data.providerId || !data.bankAccountId || data.quotas.length === 0) {
      throw new Error("Faltan datos requeridos para el préstamo");
    }

    const totalQuotas = data.quotas.reduce((acc, q) => acc + q.amount, 0);
    const interestRate = ((totalQuotas - data.principalAmount) / data.principalAmount) * 100;

    return await prisma.$transaction(async (tx) => {
      // 1. Create the Loan record
      const loan = await tx.loan.create({
        data: {
          providerId: data.providerId,
          bankAccountId: data.bankAccountId,
          date: new Date(data.date + "T12:00:00Z"),
          principalAmount: data.principalAmount,
          totalAmount: totalQuotas,
          interestRate,
          concept: data.concept.toUpperCase()
        }
      });

      // 2. Create the Bank Transaction (INCOME)
      await tx.transaction.create({
        data: {
          bankAccountId: data.bankAccountId,
          date: new Date(data.date + "T12:00:00Z"),
          type: "INCOME",
          amount: data.principalAmount,
          concept: `Préstamo Adquirido: ${data.concept}`,
          userId: session.user.id
        }
      });

      // 3. Create the Accounts Payable (Installments)
      for (let i = 0; i < data.quotas.length; i++) {
        const quota = data.quotas[i];
        await tx.accountPayable.create({
          data: {
            sourceId: loan.id,
            type: "LOAN",
            providerId: data.providerId,
            amount: quota.amount,
            dueDate: new Date(quota.date + "T12:00:00Z"),
            status: "PENDING"
          }
        });
      }

      revalidatePath("/operaciones/finanzas");
      return { success: true };
    });
  } catch (error: any) {
    console.error("Error creating loan:", error);
    return { success: false, error: error.message };
  }
}

export async function processCheckDeposit(checkId: string, bankAccountId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return { success: false, error: "No autenticado" };
    }

    await checkPeriodClosure(new Date());

    return await prisma.$transaction(async (tx) => {
      const check = await tx.check.findUnique({
        where: { id: checkId },
        include: { payment: { include: { accountReceivable: { include: { client: true } } } } }
      });

      if (!check) throw new Error("Cheque no encontrado");
      if (check.status !== "IN_PORTFOLIO") throw new Error("El cheque ya no está en cartera");

      const bank = await tx.bankAccount.findUnique({ where: { id: bankAccountId } });
      if (!bank) throw new Error("Banco destino no encontrado");

      // 1. Update Check
      await tx.check.update({
        where: { id: checkId },
        data: {
          status: "DEPOSITED",
          depositBankId: bankAccountId
        }
      });

      // 2. Create Transaction to update Bank Balance
      await tx.transaction.create({
        data: {
          bankAccountId: bankAccountId,
          date: new Date(), // Fecha de depósito
          type: "INCOME",
          amount: check.amount,
          reference: `Depósito Cheque ${check.checkNumber} - ${check.bankName}`,
          concept: `Cobro Cheque: ${check.payment.accountReceivable.client.legalName}`,
          userId: session.user.id
        }
      });

      revalidatePath("/operaciones/finanzas/cheques");
      return { success: true };
    });
  } catch (error: any) {
    console.error("Error processing check deposit:", error);
    return { success: false, error: error.message };
  }
}

function computeAdvanceStatus(
  amount: number,
  appliedAmount: number,
  refundedAmount: number
): "AVAILABLE" | "PARTIAL" | "COMPLETED" {
  const remaining = amount - appliedAmount - refundedAmount;
  if (remaining <= 0.5) return "COMPLETED";
  if (appliedAmount > 0.5 || refundedAmount > 0.5) return "PARTIAL";
  return "AVAILABLE";
}

export async function processPayablePayment(data: {
  payableId: string;
  amount: number;
  advanceAmount?: number;
  advanceProviderId?: string;
  advanceId?: string;
  method: string;
  date: string;
  reference?: string;
  bankAccountId?: string;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return { success: false, error: "No autenticado" };
    }

    const opDate = new Date(data.date + "T12:00:00Z");
    await checkPeriodClosure(opDate);
    assertNotFutureDate(opDate);

    const cleanRef = data.reference?.trim() ? data.reference.trim().toUpperCase() : null;

    return await prisma.$transaction(async (tx) => {
      const payable = await tx.accountPayable.findUnique({
        where: { id: data.payableId },
        include: { provider: true }
      });

      if (!payable) throw new Error("Cuenta por pagar no encontrada");

      const balance = payable.amount - payable.paidAmount;
      if (data.amount <= 0) {
        throw new Error("El monto a pagar debe ser mayor a 0");
      }
      if (data.amount > balance + 0.5) {
        throw new Error("El monto del pago supera el saldo pendiente");
      }

      const totalPay = Math.min(data.amount, balance);
      const advRequested = Math.max(0, data.advanceAmount || 0);
      if (advRequested > totalPay + 0.5) {
        throw new Error("El monto de anticipo a aplicar no puede superar el monto total a pagar");
      }

      const advToApply = Math.min(advRequested, totalPay);
      const bankToPay = Math.max(0, Math.round((totalPay - advToApply) * 100) / 100);

      if (bankToPay > 0.5 && (data.method === "CASH" || data.method === "TRANSFER") && !data.bankAccountId) {
        throw new Error("Seleccione una cuenta bancaria o caja para abonar el monto restante");
      }

      // 1. Aplicar Anticipos (FIFO sobre anticipos disponibles del proveedor elegido)
      if (advToApply > 0.5) {
        const targetProviderId = data.advanceProviderId || payable.providerId;
        if (targetProviderId !== payable.providerId && session.user.role !== "ADMIN") {
          throw new Error("Solo un Administrador puede aplicar anticipos de otro proveedor");
        }

        const candidateAdvances = await tx.supplierAdvance.findMany({
          where: {
            providerId: targetProviderId,
            ...(data.advanceId ? { id: data.advanceId } : {}),
            status: { not: "COMPLETED" }
          },
          include: { provider: true },
          orderBy: [{ date: "asc" }, { createdAt: "asc" }]
        });

        const totalAvailable = candidateAdvances.reduce(
          (sum, a) => sum + Math.max(0, a.amount - a.appliedAmount - a.refundedAmount),
          0
        );

        if (totalAvailable + 0.5 < advToApply) {
          throw new Error("El saldo de anticipo disponible es insuficiente para cubrir el monto indicado");
        }

        let remainingToAllocate = advToApply;
        for (const adv of candidateAdvances) {
          if (remainingToAllocate <= 0.01) break;
          const advAvail = Math.max(0, adv.amount - adv.appliedAmount - adv.refundedAmount);
          if (advAvail <= 0.01) continue;

          const alloc = Math.min(remainingToAllocate, advAvail);
          remainingToAllocate -= alloc;

          const pp = await tx.payablePayment.create({
            data: {
              accountPayableId: payable.id,
              date: opDate,
              amount: alloc,
              transactionId: null
            }
          });

          const crossNote =
            adv.providerId !== payable.providerId
              ? `APLICADO A CUENTA DE ${payable.provider.legalName} (ANTICIPO DE ${adv.provider.legalName})`
              : null;
          const appNotes = [crossNote, cleanRef].filter(Boolean).join(" • ") || null;

          await tx.supplierAdvanceApplication.create({
            data: {
              advanceId: adv.id,
              accountPayableId: payable.id,
              payablePaymentId: pp.id,
              date: opDate,
              amount: alloc,
              notes: appNotes,
              userId: session.user.id
            }
          });

          const newApplied = adv.appliedAmount + alloc;
          await tx.supplierAdvance.update({
            where: { id: adv.id },
            data: {
              appliedAmount: newApplied,
              status: computeAdvanceStatus(adv.amount, newApplied, adv.refundedAmount)
            }
          });
        }
      }

      // 2. Porción pagada por Banco / Caja (solo si bankToPay > 0)
      if (bankToPay > 0.5) {
        let transactionId: string | null = null;
        if ((data.method === "CASH" || data.method === "TRANSFER") && data.bankAccountId) {
          const txRecord = await tx.transaction.create({
            data: {
              bankAccountId: data.bankAccountId,
              date: opDate,
              type: "EXPENSE",
              amount: bankToPay,
              reference: cleanRef,
              concept: `Pago a Proveedor/Acreedor: ${payable.provider.legalName}`,
              userId: session.user.id
            }
          });
          transactionId = txRecord.id;
        }

        await tx.payablePayment.create({
          data: {
            accountPayableId: data.payableId,
            date: opDate,
            amount: bankToPay,
            transactionId
          }
        });
      }

      // 3. Actualizar Cuenta por Pagar
      const newPaidAmount = payable.paidAmount + totalPay;
      const newStatus = newPaidAmount >= payable.amount - 0.5 ? "PAID" : "PARTIAL";

      await tx.accountPayable.update({
        where: { id: data.payableId },
        data: {
          paidAmount: newPaidAmount,
          status: newStatus
        }
      });

      revalidatePath("/operaciones/finanzas");
      revalidatePath("/operaciones/finanzas/cuentas-pagar");
      revalidatePath("/operaciones/finanzas/bancos");
      revalidatePath("/operaciones/finanzas/cierre-mensual");
      revalidatePath("/terceros/proveedores");
      revalidatePath("/");
      return { success: true };
    }, { maxWait: 10000, timeout: 30000 });
  } catch (error: any) {
    console.error("Error processing payable payment:", error);
    return { success: false, error: error.message };
  }
}

export async function processBulkPayablePayment(data: {
  payableIds: string[];
  method: string;
  date: string;
  reference?: string;
  bankAccountId?: string;
  advanceAmount?: number;
  advanceProviderId?: string;
  payRemainingWithBank?: boolean;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return { success: false, error: "No autenticado" };
    }

    const opDate = new Date(data.date + "T12:00:00Z");
    await checkPeriodClosure(opDate);
    assertNotFutureDate(opDate);

    if (data.payableIds.length === 0) {
      throw new Error("No se han seleccionado cuentas para pagar");
    }

    const cleanRef = data.reference?.trim() ? data.reference.trim().toUpperCase() : null;

    return await prisma.$transaction(async (tx) => {
      // 1. Fetch all selected payables ordered by dueDate asc
      const payables = await tx.accountPayable.findMany({
        where: { id: { in: data.payableIds } },
        include: { provider: true },
        orderBy: { dueDate: "asc" }
      });

      if (payables.length === 0) throw new Error("Cuentas por pagar no encontradas");

      let totalPending = 0;
      const payableItems: { payable: (typeof payables)[number]; balance: number }[] = [];

      for (const payable of payables) {
        const balance = payable.amount - payable.paidAmount;
        if (balance > 0.5) {
          totalPending += balance;
          payableItems.push({ payable, balance });
        }
      }

      if (totalPending <= 0.5) {
        throw new Error("Las cuentas seleccionadas no tienen saldo pendiente");
      }

      const advRequested = Math.max(0, data.advanceAmount || 0);
      if (advRequested > totalPending + 0.5) {
        throw new Error("El monto de anticipo supera el total pendiente seleccionado");
      }
      const advToApply = Math.min(advRequested, totalPending);
      const payBankRest = data.payRemainingWithBank !== false;
      const bankTotalToPay = payBankRest ? Math.max(0, Math.round((totalPending - advToApply) * 100) / 100) : 0;

      if (advToApply <= 0.5 && bankTotalToPay <= 0.5) {
        throw new Error("El monto total a abonar debe ser mayor a 0");
      }

      if (bankTotalToPay > 0.5 && (data.method === "CASH" || data.method === "TRANSFER") && !data.bankAccountId) {
        throw new Error("Seleccione una cuenta bancaria o caja para abonar la diferencia");
      }

      // Cargar anticipos disponibles si se solicitó aplicar anticipo
      let candidateAdvances: any[] = [];
      if (advToApply > 0.5) {
        const uniqueProviders = Array.from(new Set(payableItems.map(i => i.payable.providerId)));
        const targetProviderId =
          data.advanceProviderId || (uniqueProviders.length === 1 ? uniqueProviders[0] : "");

        if (!targetProviderId) {
          throw new Error("Seleccione de qué proveedor tomar el anticipo");
        }

        const hasCrossProvider = payableItems.some(i => i.payable.providerId !== targetProviderId);
        if (hasCrossProvider && session.user.role !== "ADMIN") {
          throw new Error("Solo un Administrador puede aplicar anticipos a cuentas de otro proveedor");
        }

        candidateAdvances = await tx.supplierAdvance.findMany({
          where: {
            providerId: targetProviderId,
            status: { not: "COMPLETED" }
          },
          include: { provider: true },
          orderBy: [{ date: "asc" }, { createdAt: "asc" }]
        });

        const totalAvailable = candidateAdvances.reduce(
          (sum, a) => sum + Math.max(0, a.amount - a.appliedAmount - a.refundedAmount),
          0
        );
        if (totalAvailable + 0.5 < advToApply) {
          throw new Error("Saldo de anticipo insuficiente para cubrir el monto indicado");
        }
      }

      // 2. Crear UNA transacción bancaria por la diferencia pagada con banco (si corresponde)
      let transactionId: string | null = null;
      if (bankTotalToPay > 0.5 && (data.method === "CASH" || data.method === "TRANSFER") && data.bankAccountId) {
        const uniqueProviders = new Set(payableItems.map(i => i.payable.providerId));
        const providerName =
          uniqueProviders.size === 1 ? payableItems[0].payable.provider.legalName : "Varios Proveedores";

        const txRecord = await tx.transaction.create({
          data: {
            bankAccountId: data.bankAccountId,
            date: opDate,
            type: "EXPENSE",
            amount: bankTotalToPay,
            reference: cleanRef,
            concept: `Pago Múltiple a ${providerName}`,
            userId: session.user.id
          }
        });
        transactionId = txRecord.id;
      }

      // 3. Distribuir anticipos (FIFO) y luego banco sobre cada cuenta seleccionada
      let advPoolLeft = advToApply;
      let advIdx = 0;
      const advUsedMap = new Map<string, number>();
      let processedCount = 0;

      for (const item of payableItems) {
        let itemRemaining = item.balance;
        let itemPaidNow = 0;

        // 3a. Cubrir con anticipos disponibles
        while (itemRemaining > 0.01 && advPoolLeft > 0.01 && advIdx < candidateAdvances.length) {
          const adv = candidateAdvances[advIdx];
          const alreadyUsedHere = advUsedMap.get(adv.id) || 0;
          const advAvail = Math.max(
            0,
            adv.amount - adv.appliedAmount - adv.refundedAmount - alreadyUsedHere
          );
          if (advAvail <= 0.01) {
            advIdx++;
            continue;
          }

          const alloc = Math.min(itemRemaining, advPoolLeft, advAvail);
          itemRemaining -= alloc;
          advPoolLeft -= alloc;
          itemPaidNow += alloc;
          advUsedMap.set(adv.id, alreadyUsedHere + alloc);

          const pp = await tx.payablePayment.create({
            data: {
              accountPayableId: item.payable.id,
              date: opDate,
              amount: alloc,
              transactionId: null
            }
          });

          const crossNote =
            adv.providerId !== item.payable.providerId
              ? `APLICADO A CUENTA DE ${item.payable.provider.legalName} (ANTICIPO DE ${adv.provider.legalName})`
              : null;
          const appNotes = [crossNote, cleanRef].filter(Boolean).join(" • ") || null;

          await tx.supplierAdvanceApplication.create({
            data: {
              advanceId: adv.id,
              accountPayableId: item.payable.id,
              payablePaymentId: pp.id,
              date: opDate,
              amount: alloc,
              notes: appNotes,
              userId: session.user.id
            }
          });
        }

        // 3b. Cubrir el resto con banco (si payBankRest === true)
        if (payBankRest && itemRemaining > 0.5) {
          await tx.payablePayment.create({
            data: {
              accountPayableId: item.payable.id,
              date: opDate,
              amount: itemRemaining,
              transactionId
            }
          });
          itemPaidNow += itemRemaining;
          itemRemaining = 0;
        }

        if (itemPaidNow > 0.01) {
          processedCount++;
          const newPaid = item.payable.paidAmount + itemPaidNow;
          const newStatus = newPaid >= item.payable.amount - 0.5 ? "PAID" : "PARTIAL";
          await tx.accountPayable.update({
            where: { id: item.payable.id },
            data: {
              paidAmount: newPaid,
              status: newStatus
            }
          });
        }
      }

      // Actualizar acumulados de cada anticipo tocado
      for (const adv of candidateAdvances) {
        const usedNow = advUsedMap.get(adv.id) || 0;
        if (usedNow > 0.01) {
          const newApplied = adv.appliedAmount + usedNow;
          await tx.supplierAdvance.update({
            where: { id: adv.id },
            data: {
              appliedAmount: newApplied,
              status: computeAdvanceStatus(adv.amount, newApplied, adv.refundedAmount)
            }
          });
        }
      }

      revalidatePath("/operaciones/finanzas");
      revalidatePath("/operaciones/finanzas/cuentas-pagar");
      revalidatePath("/operaciones/finanzas/bancos");
      revalidatePath("/operaciones/finanzas/cierre-mensual");
      revalidatePath("/terceros/proveedores");
      revalidatePath("/");
      return { success: true, count: processedCount, total: advToApply + bankTotalToPay };
    }, {
      maxWait: 10000,
      timeout: 60000,
    });
  } catch (error: any) {
    console.error("Error processing bulk payable payment:", error);
    return { success: false, error: error.message };
  }
}

export async function processInternalTransfer(data: {
  fromBankId: string;
  toBankId: string;
  amountFrom: number;
  amountTo: number;
  date: string;
  concept: string;
  reference?: string;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return { success: false, error: "No autenticado" };
    }

    await checkPeriodClosure(new Date(data.date + "T12:00:00Z"));

    if (data.fromBankId === data.toBankId) {
      throw new Error("La cuenta de origen y destino no pueden ser la misma");
    }

    if (data.amountFrom <= 0 || data.amountTo <= 0) {
      throw new Error("Los montos deben ser mayores a 0");
    }

    return await prisma.$transaction(async (tx) => {
      // 1. Transaction OUT (Expense) on Source Bank
      await tx.transaction.create({
        data: {
          bankAccountId: data.fromBankId,
          date: new Date(data.date + "T12:00:00Z"),
          type: "EXPENSE",
          amount: data.amountFrom,
          reference: data.reference,
          concept: `Transferencia a cuenta externa: ${data.concept}`,
          userId: session.user.id
        }
      });

      // 2. Transaction IN (Income) on Destination Bank
      await tx.transaction.create({
        data: {
          bankAccountId: data.toBankId,
          date: new Date(data.date + "T12:00:00Z"),
          type: "INCOME",
          amount: data.amountTo,
          reference: data.reference,
          concept: `Transferencia recibida: ${data.concept}`,
          userId: session.user.id
        }
      });

      revalidatePath("/operaciones/finanzas/bancos");
      return { success: true };
    });
  } catch (error: any) {
    console.error("Error processing internal transfer:", error);
    return { success: false, error: error.message };
  }
}
