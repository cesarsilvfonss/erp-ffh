import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { generateBatchExcelTemplate } from "@/lib/excel-batch-template";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (
    !session?.user ||
    (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION")
  ) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const [items, expenseCategories, providers, clients] = await Promise.all([
    prisma.item.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        unit: true,
        status: true,
        isSlaughterable: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.expenseCategory.findMany({
      select: { id: true, name: true, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.provider.findMany({
      select: {
        id: true,
        ruc: true,
        legalName: true,
        tradeName: true,
        isSlaughterhouse: true,
      },
      orderBy: { legalName: "asc" },
    }),
    prisma.client.findMany({
      select: {
        id: true,
        ruc: true,
        legalName: true,
        tradeName: true,
        paymentTermDays: true,
        isIvaRetainer: true,
        isRentRetainer: true,
      },
      orderBy: { legalName: "asc" },
    }),
  ]);

  const buffer = await generateBatchExcelTemplate({
    items,
    expenseCategories,
    providers,
    clients,
  });

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="Plantilla_Padron_Carga_Rapida_Lote_FFH.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
