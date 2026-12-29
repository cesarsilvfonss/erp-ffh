"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { checkPeriodClosure, assertNotFutureDate } from "@/lib/closure";
import { dateFromInputPY } from "@/lib/dates";

function revalidateAdvancePaths() {
  revalidatePath("/operaciones/finanzas");
  revalidatePath("/operaciones/finanzas/cuentas-pagar");
  revalidatePath("/operaciones/finanzas/bancos");
  revalidatePath("/operaciones/finanzas/cierre-mensual");
  revalidatePath("/terceros/proveedores");
  revalidatePath("/");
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

export async function createSupplierAdvance(data: {
  providerId: string;
  bankAccountId: string;
  date: string;
  method: "TRANSFER" | "CASH";
  amount: number;
  reference?: string;
  notes?: string;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (
      !session?.user?.id ||
      (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION")
    ) {
      return { success: false, error: "No autorizado" };
    }

    if (!data.providerId || !data.bankAccountId) {
      return { success: false, error: "Seleccione el proveedor y la cuenta de origen" };
    }

    if (!data.amount || data.amount <= 0) {
      return { success: false, error: "El monto del anticipo debe ser mayor a 0" };
    }

    const opDate = dateFromInputPY(data.date);
    await checkPeriodClosure(opDate);
    assertNotFutureDate(opDate);

    const cleanRef = data.reference?.trim() ? data.reference.trim().toUpperCase() : null;
    const cleanNotes = data.notes?.trim() ? data.notes.trim().toUpperCase() : null;

    const advance = await prisma.$transaction(
      async (tx) => {
        const [provider, bank] = await Promise.all([
          tx.provider.findUnique({ where: { id: data.providerId } }),
          tx.bankAccount.findUnique({ where: { id: data.bankAccountId } }),
        ]);

        if (!provider) throw new Error("Proveedor no encontrado");
        if (!bank) throw new Error("Cuenta bancaria/caja no encontrada");

        const txRecord = await tx.transaction.create({
          data: {
            bankAccountId: data.bankAccountId,
            date: opDate,
            type: "EXPENSE",
            amount: data.amount,
            reference: cleanRef,
            concept: cleanNotes
              ? `ANTICIPO A PROVEEDOR: ${provider.legalName} - ${cleanNotes}`
              : `ANTICIPO A PROVEEDOR: ${provider.legalName}`,
            userId: session.user.id,
          },
        });

        return tx.supplierAdvance.create({
          data: {
            providerId: data.providerId,
            bankAccountId: data.bankAccountId,
            transactionId: txRecord.id,
            date: opDate,
            method: data.method,
            amount: data.amount,
            appliedAmount: 0,
            refundedAmount: 0,
            status: "AVAILABLE",
            reference: cleanRef,
            notes: cleanNotes,
            userId: session.user.id,
          },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    revalidateAdvancePaths();
    return { success: true, data: advance };
  } catch (error: any) {
    console.error("Error creating supplier advance:", error);
    return { success: false, error: error.message || "Error al registrar el anticipo" };
  }
}

export async function refundSupplierAdvance(data: {
  advanceId: string;
  bankAccountId: string;
  date: string;
  method: "TRANSFER" | "CASH";
  amount: number;
  reference?: string;
  notes?: string;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (
      !session?.user?.id ||
      (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION")
    ) {
      return { success: false, error: "No autorizado" };
    }

    if (!data.advanceId || !data.bankAccountId) {
      return { success: false, error: "Faltan datos requeridos para la devolución" };
    }

    if (!data.amount || data.amount <= 0) {
      return { success: false, error: "El monto a devolver debe ser mayor a 0" };
    }

    const opDate = dateFromInputPY(data.date);
    await checkPeriodClosure(opDate);
    assertNotFutureDate(opDate);

    const cleanRef = data.reference?.trim() ? data.reference.trim().toUpperCase() : null;
    const cleanNotes = data.notes?.trim() ? data.notes.trim().toUpperCase() : null;

    await prisma.$transaction(
      async (tx) => {
        const [advance, bank] = await Promise.all([
          tx.supplierAdvance.findUnique({
            where: { id: data.advanceId },
            include: { provider: true },
          }),
          tx.bankAccount.findUnique({ where: { id: data.bankAccountId } }),
        ]);

        if (!advance) throw new Error("Anticipo no encontrado");
        if (!bank) throw new Error("Cuenta bancaria/caja destino no encontrada");

        const remaining = advance.amount - advance.appliedAmount - advance.refundedAmount;
        if (remaining <= 0.5) {
          throw new Error("Este anticipo ya no tiene saldo disponible para devolver");
        }
        if (data.amount > remaining + 0.5) {
          throw new Error("El monto ingresado supera el saldo disponible del anticipo");
        }

        const actualRefund = Math.min(data.amount, remaining);
        const newRefunded = advance.refundedAmount + actualRefund;
        const newStatus = computeAdvanceStatus(
          advance.amount,
          advance.appliedAmount,
          newRefunded
        );

        const txRecord = await tx.transaction.create({
          data: {
            bankAccountId: data.bankAccountId,
            date: opDate,
            type: "INCOME",
            amount: actualRefund,
            reference: cleanRef,
            concept: cleanNotes
              ? `DEVOLUCIÓN DE ANTICIPO: ${advance.provider.legalName} - ${cleanNotes}`
              : `DEVOLUCIÓN DE ANTICIPO: ${advance.provider.legalName}`,
            userId: session.user.id,
          },
        });

        await tx.supplierAdvanceRefund.create({
          data: {
            advanceId: advance.id,
            bankAccountId: data.bankAccountId,
            transactionId: txRecord.id,
            date: opDate,
            method: data.method,
            amount: actualRefund,
            reference: cleanRef,
            notes: cleanNotes,
            userId: session.user.id,
          },
        });

        await tx.supplierAdvance.update({
          where: { id: advance.id },
          data: {
            refundedAmount: newRefunded,
            status: newStatus,
          },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    revalidateAdvancePaths();
    return { success: true };
  } catch (error: any) {
    console.error("Error refunding supplier advance:", error);
    return { success: false, error: error.message || "Error al registrar la devolución" };
  }
}

export async function deleteSupplierAdvance(advanceId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.role !== "ADMIN") {
      return { success: false, error: "Solo un Administrador puede anular un anticipo" };
    }

    const advance = await prisma.supplierAdvance.findUnique({
      where: { id: advanceId },
      include: { applications: true, refunds: true },
    });

    if (!advance) {
      return { success: false, error: "Anticipo no encontrado" };
    }

    if (
      advance.appliedAmount > 0 ||
      advance.refundedAmount > 0 ||
      advance.applications.length > 0 ||
      advance.refunds.length > 0
    ) {
      return {
        success: false,
        error:
          "No se puede anular un anticipo que ya fue aplicado o devuelto. Si el proveedor devolvió el dinero, registre una Devolución.",
      };
    }

    await checkPeriodClosure(advance.date);

    await prisma.$transaction(
      async (tx) => {
        await tx.supplierAdvance.delete({ where: { id: advance.id } });
        await tx.transaction.delete({ where: { id: advance.transactionId } });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    revalidateAdvancePaths();
    return { success: true };
  } catch (error: any) {
    console.error("Error deleting supplier advance:", error);
    return { success: false, error: error.message || "Error al anular el anticipo" };
  }
}

export async function revertAdvanceApplication(applicationId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.role !== "ADMIN") {
      return {
        success: false,
        error: "Solo un Administrador puede desaplicar un anticipo",
      };
    }

    const application = await prisma.supplierAdvanceApplication.findUnique({
      where: { id: applicationId },
      include: { advance: true, accountPayable: true },
    });

    if (!application) {
      return { success: false, error: "Aplicación de anticipo no encontrada" };
    }

    await checkPeriodClosure(application.date);

    await prisma.$transaction(
      async (tx) => {
        await tx.supplierAdvanceApplication.delete({
          where: { id: application.id },
        });
        await tx.payablePayment.delete({
          where: { id: application.payablePaymentId },
        });

        const newApplied = Math.max(0, application.advance.appliedAmount - application.amount);
        const newAdvanceStatus = computeAdvanceStatus(
          application.advance.amount,
          newApplied,
          application.advance.refundedAmount
        );

        await tx.supplierAdvance.update({
          where: { id: application.advanceId },
          data: {
            appliedAmount: newApplied,
            status: newAdvanceStatus,
          },
        });

        const newPaid = Math.max(0, application.accountPayable.paidAmount - application.amount);
        const newPayableStatus =
          newPaid <= 0.5
            ? "PENDING"
            : newPaid >= application.accountPayable.amount - 0.5
            ? "PAID"
            : "PARTIAL";

        await tx.accountPayable.update({
          where: { id: application.accountPayableId },
          data: {
            paidAmount: newPaid,
            status: newPayableStatus,
          },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    revalidateAdvancePaths();
    return { success: true };
  } catch (error: any) {
    console.error("Error reverting advance application:", error);
    return { success: false, error: error.message || "Error al desaplicar el anticipo" };
  }
}
