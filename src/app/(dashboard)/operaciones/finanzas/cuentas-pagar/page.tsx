import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { PayableList } from "./PayableList";

export const dynamic = "force-dynamic";

export default async function CuentasPagarPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role === "WEIGHER") {
    redirect("/");
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const initialTab =
    resolvedSearchParams.tab === "ADVANCES"
      ? "ADVANCES"
      : resolvedSearchParams.tab === "BATCH_PURCHASE"
      ? "BATCH_PURCHASE"
      : resolvedSearchParams.tab === "EXPENSE"
      ? "EXPENSE"
      : resolvedSearchParams.tab === "LOAN"
      ? "LOAN"
      : "ALL";

  const [payables, bankAccounts, providers, rawAdvances] = await Promise.all([
    prisma.accountPayable.findMany({
      include: { provider: true },
      orderBy: { dueDate: "asc" },
    }),
    prisma.bankAccount.findMany({
      where: { status: true },
      include: { currency: true },
    }),
    prisma.provider.findMany({
      orderBy: { legalName: "asc" },
    }),
    prisma.supplierAdvance.findMany({
      include: {
        provider: true,
        bankAccount: { include: { currency: true } },
        applications: {
          include: {
            accountPayable: {
              include: { provider: true },
            },
          },
          orderBy: { date: "desc" },
        },
        refunds: {
          include: { bankAccount: true },
          orderBy: { date: "desc" },
        },
      },
      orderBy: { date: "desc" },
    }),
  ]);

  const expenseIds = payables.filter((p) => p.type === "EXPENSE").map((p) => p.sourceId);
  const batchIds = payables.filter((p) => p.type === "BATCH_PURCHASE").map((p) => p.sourceId);

  const [expenses, batches] = await Promise.all([
    prisma.expense.findMany({
      where: { id: { in: expenseIds } },
      include: { category: true, batch: true },
    }),
    prisma.batch.findMany({
      where: { id: { in: batchIds } },
      select: { id: true, batchNumber: true },
    }),
  ]);

  const expenseMap = new Map(expenses.map((e) => [e.id, e]));
  const batchMap = new Map(batches.map((b) => [b.id, b.batchNumber]));

  const payablesWithDetails = payables.map((p) => {
    if (p.type === "EXPENSE") {
      const exp = expenseMap.get(p.sourceId);
      return { ...p, expenseDetail: exp, batchNumber: exp?.batch?.batchNumber ?? null };
    }
    if (p.type === "BATCH_PURCHASE") {
      return { ...p, batchNumber: batchMap.get(p.sourceId) ?? null };
    }
    return { ...p, batchNumber: null };
  });

  // Primero lo pendiente (por vencimiento más próximo) y después lo pagado (más reciente primero)
  payablesWithDetails.sort((a, b) => {
    const aPaid = a.status === "PAID" ? 1 : 0;
    const bPaid = b.status === "PAID" ? 1 : 0;
    if (aPaid !== bPaid) return aPaid - bPaid;
    const diff = new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    return aPaid ? -diff : diff;
  });

  // Enriquecer las aplicaciones de anticipos con la etiqueta legible de la cuenta pagada
  const payableLabelMap = new Map<string, string>();
  for (const p of payablesWithDetails) {
    if (p.type === "BATCH_PURCHASE") {
      payableLabelMap.set(
        p.id,
        `Compra Lote${p.batchNumber ? ` #${p.batchNumber}` : ""} (${p.provider.legalName})`
      );
    } else if (p.type === "EXPENSE") {
      const cat = (p as any).expenseDetail?.category?.name || "Gasto";
      const bn = p.batchNumber ? ` Lote #${p.batchNumber}` : "";
      payableLabelMap.set(p.id, `${cat}${bn} (${p.provider.legalName})`);
    } else {
      payableLabelMap.set(p.id, `Préstamo (${p.provider.legalName})`);
    }
  }

  const advancesWithDetails = rawAdvances
    .map((adv) => ({
      ...adv,
      applications: adv.applications.map((app) => ({
        ...app,
        payableLabel:
          payableLabelMap.get(app.accountPayableId) ||
          `Cuenta ${app.accountPayable.provider.legalName}`,
      })),
    }))
    // Primero anticipos disponibles / parciales, después los completados
    .sort((a, b) => {
      const aDone = a.status === "COMPLETED" ? 1 : 0;
      const bDone = b.status === "COMPLETED" ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });

  return (
    <div className="space-y-6">
      <PayableList
        payables={payablesWithDetails}
        bankAccounts={bankAccounts}
        providers={providers}
        advances={advancesWithDetails}
        userRole={session.user.role}
        initialTab={initialTab}
      />
    </div>
  );
}
