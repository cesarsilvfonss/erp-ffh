import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import ExcelJS from "exceljs";
import { getPurchasesReportData } from "@/lib/purchases-report";
import { formatDatePY, startOfDayPY } from "@/lib/dates";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (
    !session?.user ||
    (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION")
  ) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const report = await getPurchasesReportData({
    from: searchParams.get("from") || undefined,
    to: searchParams.get("to") || undefined,
    providerId: searchParams.get("providerId") || undefined,
    category: searchParams.get("category") || undefined,
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = "Sistema FFH";
  wb.created = new Date();

  const ws = wb.addWorksheet("Reporte de Compras", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  const fromLabel = formatDatePY(startOfDayPY(report.from));
  const toLabel = formatDatePY(startOfDayPY(report.to));

  ws.mergeCells("A1:N1");
  const titleCell = ws.getCell("A1");
  titleCell.value = `FFH ASOCIADOS — REPORTE DE COMPRAS Y RENTABILIDAD (${fromLabel} AL ${toLabel})`;
  titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF064E3B" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(1).height = 26;

  ws.mergeCells("A2:N2");
  const subCell = ws.getCell("A2");
  subCell.value = `Lotes incluidos: ${report.totals.batchCount} • Líneas por categoría: ${report.totals.rowCount} • Generado: ${formatDatePY(new Date(), true)}`;
  subCell.font = { size: 10, italic: true, color: { argb: "FF374151" } };
  ws.getRow(2).height = 18;

  const headers = [
    "LOTE",
    "PROVEEDOR",
    "FECHA FAENA",
    "CATEGORÍA",
    "PESO COMPRA (KG)",
    "PESO FAENA (KG)",
    "RENDIMIENTO (%)",
    "PRECIO COMPRA (GS/KG)",
    "MONTO COMPRA (GS)",
    "GASTOS VINCULADOS (GS)",
    "VENTAS (GS)",
    "STOCK RESTANTE COSTO (GS)",
    "RENTABILIDAD (GS)",
    "UT/COMPRA (%)",
  ];

  const headerRow = ws.getRow(4);
  headerRow.values = headers;
  headerRow.height = 22;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF18181B" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  for (const r of report.rows) {
    const excelRow = ws.addRow([
      `#${String(r.batchNumber).padStart(4, "0")}`,
      r.providerName,
      r.slaughterSubLabel
        ? `${r.slaughterDateLabel} (${r.slaughterSubLabel})`
        : r.slaughterDateLabel,
      r.categoryName,
      r.purchaseWeightKg,
      r.hasSlaughterWeight ? r.slaughterWeightKg : null,
      r.yieldPercent !== null ? Number(r.yieldPercent.toFixed(2)) : null,
      Math.round(r.purchasePricePerKg),
      Math.round(r.purchaseAmountGs),
      Math.round(r.linkedExpensesGs),
      Math.round(r.totalSalesGs),
      Math.round(r.remainingStockCostGs),
      Math.round(r.profitabilityGs),
      Number(r.utCompraPercent.toFixed(2)),
    ]);

    excelRow.getCell(5).numFmt = "#,##0.00";
    excelRow.getCell(6).numFmt = "#,##0.00";
    excelRow.getCell(7).numFmt = '0.00"%"';
    for (const c of [8, 9, 10, 11, 12, 13]) {
      excelRow.getCell(c).numFmt = "#,##0";
    }
    excelRow.getCell(14).numFmt = '0.00"%"';
    const profitColor = r.profitabilityGs >= 0 ? "FF047857" : "FFBE123C";
    excelRow.getCell(13).font = { bold: true, color: { argb: profitColor } };
    excelRow.getCell(14).font = { bold: true, color: { argb: profitColor } };
  }

  const tot = report.totals;
  const totalRow = ws.addRow([
    "TOTALES",
    `${tot.batchCount} LOTES`,
    "",
    "",
    tot.totalPurchaseWeightKg,
    tot.totalSlaughterWeightKg > 0 ? tot.totalSlaughterWeightKg : null,
    tot.globalYieldPercent !== null
      ? Number(tot.globalYieldPercent.toFixed(2))
      : null,
    tot.totalPurchaseWeightKg > 0
      ? Math.round(tot.totalPurchaseAmountGs / tot.totalPurchaseWeightKg)
      : null,
    Math.round(tot.totalPurchaseAmountGs),
    Math.round(tot.totalExpensesGs),
    Math.round(tot.totalSalesGs),
    Math.round(tot.totalRemainingStockCostGs),
    Math.round(tot.totalProfitabilityGs),
    Number(tot.globalUtCompraPercent.toFixed(2)),
  ]);

  totalRow.height = 22;
  totalRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE5E7EB" },
    };
  });
  totalRow.getCell(5).numFmt = "#,##0.00";
  totalRow.getCell(6).numFmt = "#,##0.00";
  totalRow.getCell(7).numFmt = '0.00"%"';
  for (const c of [8, 9, 10, 11, 12, 13]) {
    totalRow.getCell(c).numFmt = "#,##0";
  }
  totalRow.getCell(14).numFmt = '0.00"%"';

  const widths = [12, 34, 22, 16, 18, 18, 15, 20, 20, 22, 20, 22, 20, 16];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buffer = await wb.xlsx.writeBuffer();

  return new Response(new Uint8Array(buffer as ArrayBuffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Reporte_Compras_${report.from}_al_${report.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
