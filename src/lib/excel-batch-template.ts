import ExcelJS from "exceljs";
import type {
  CatalogClient,
  CatalogExpenseCategory,
  CatalogItem,
  CatalogProvider,
} from "./excel-batch-import";

export interface TemplateCatalogData {
  items: CatalogItem[];
  expenseCategories: CatalogExpenseCategory[];
  providers: CatalogProvider[];
  clients: CatalogClient[];
}

const DEFAULT_EXPENSE_CATEGORIES = [
  "BONO COLCAT",
  "BONO MUNICIPAL",
  "COMISION COMPRA DE GANADO",
  "COMISION VENTA",
  "CONTROL DE FAENA",
  "CONTROLADOR EXT FAENA",
  "FLETE GANADO VIVO",
  "FLETE REPARTO",
  "MENUDENCIAS POR GANCHO",
  "VIATICO COMPRA",
];

/**
 * Genera un archivo .xlsx estilizado con la estructura exacta del Padrón aprobado,
 * fórmulas dinámicas sin errores y hoja auxiliar de catálogos reales del ERP.
 */
export async function generateBatchExcelTemplate(
  data: TemplateCatalogData
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sistema ERP FFH Asociados";
  wb.created = new Date();

  const ws = wb.addWorksheet("Planilha1");
  ws.columns = [
    { width: 30 }, // A
    { width: 22 }, // B
    { width: 24 }, // C
    { width: 26 }, // D
    { width: 18 }, // E
    { width: 18 }, // F
    { width: 20 }, // G
  ];

  // Hoja 2: Catálogos de referencia + fuente de listas desplegables
  const catSheet = wb.addWorksheet("Catalogos");
  catSheet.columns = [
    { header: "ARTICULOS FAENABLES", width: 26 },
    { header: "ARTICULOS VENTA", width: 26 },
    { header: "FRIGORIFICOS", width: 28 },
    { header: "CATEGORIAS GASTO", width: 30 },
    { header: "PROVEEDORES", width: 30 },
    { header: "CLIENTES", width: 30 },
  ];
  catSheet.getRow(1).font = { bold: true };

  const slaughterItems = data.items
    .filter((i) => i.status && i.isSlaughterable)
    .map((i) => i.name);
  const saleItems = [
    ...slaughterItems,
    "MENUDENCIA-LOTE",
  ];
  const slaughterhouses = data.providers
    .filter((p) => p.isSlaughterhouse)
    .map((p) => p.legalName);
  const activeExpCats =
    data.expenseCategories.filter((c) => c.isActive).length > 0
      ? data.expenseCategories.filter((c) => c.isActive).map((c) => c.name)
      : DEFAULT_EXPENSE_CATEGORIES;
  const allProviders = data.providers.map((p) => p.legalName);
  const allClients = data.clients.map((c) => c.legalName);

  const maxCatRows = Math.max(
    slaughterItems.length,
    saleItems.length,
    slaughterhouses.length,
    activeExpCats.length,
    allProviders.length,
    allClients.length,
    1
  );

  for (let i = 0; i < maxCatRows; i++) {
    catSheet.addRow([
      slaughterItems[i] ?? "",
      saleItems[i] ?? "",
      slaughterhouses[i] ?? "",
      activeExpCats[i] ?? "",
      allProviders[i] ?? "",
      allClients[i] ?? "",
    ]);
  }

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: "thin", color: { argb: "FFD0D7DE" } },
    left: { style: "thin", color: { argb: "FFD0D7DE" } },
    bottom: { style: "thin", color: { argb: "FFD0D7DE" } },
    right: { style: "thin", color: { argb: "FFD0D7DE" } },
  };

  const styleBanner = (
    rowNum: number,
    endCol: number,
    title: string,
    bgArgb: string,
    textArgb = "FF000000"
  ) => {
    ws.getCell(rowNum, 1).value = title;
    ws.mergeCells(rowNum, 1, rowNum, endCol);
    for (let c = 1; c <= endCol; c++) {
      const cell = ws.getCell(rowNum, c);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgArgb } };
      cell.font = { bold: true, size: 11, color: { argb: textArgb } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = thinBorder;
    }
    ws.getRow(rowNum).height = 22;
  };

  const styleHeaderRow = (rowNum: number, headers: string[], bgArgb = "FFE2EFDA") => {
    headers.forEach((h, idx) => {
      const cell = ws.getCell(rowNum, idx + 1);
      cell.value = h;
      cell.font = { bold: true, size: 10 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgArgb } };
      cell.alignment = { horizontal: idx === 0 ? "left" : "center", vertical: "middle" };
      cell.border = thinBorder;
    });
    ws.getRow(rowNum).height = 20;
  };

  // =========================================================================
  // 1. PARÁMETROS GENERALES (Filas 1 a 9)
  // =========================================================================
  styleBanner(1, 2, "PARAMETROS GENERALES", "FF4EA72E", "FFFFFFFF");

  const paramsSpec: { label: string; format?: string; defaultVal?: string }[] = [
    { label: "FECHA DE COMPRA", format: "dd/mm/yyyy" },
    { label: "FECHA DE FAENA", format: "dd/mm/yyyy" },
    { label: "LOTE INTERNO", format: "@" },
    { label: "LUGAR DE FAENA", format: "@" },
    { label: "PROVEEDOR", format: "@" },
    { label: "RUC PROVEEDOR", format: "@" },
    { label: "FORMA DE COMPRA", format: "@", defaultVal: "EN PIE" },
    { label: "DESBASTE (%)", format: "0.00", defaultVal: "0" },
  ];

  paramsSpec.forEach((p, i) => {
    const r = 2 + i;
    const labelCell = ws.getCell(r, 1);
    labelCell.value = p.label;
    labelCell.font = { bold: true, size: 10 };
    labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC2F1C8" } };
    labelCell.border = thinBorder;

    const valCell = ws.getCell(r, 2);
    if (p.defaultVal !== undefined) {
      valCell.value = p.label === "DESBASTE (%)" ? 0 : p.defaultVal;
    }
    if (p.format) valCell.numFmt = p.format;
    valCell.border = thinBorder;
  });

  // Validaciones desplegables en Parámetros Generales
  if (slaughterhouses.length > 0) {
    ws.getCell(5, 2).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Catalogos!$C$2:$C$${slaughterhouses.length + 1}`],
    };
  }
  ws.getCell(8, 2).dataValidation = {
    type: "list",
    allowBlank: false,
    formulae: ['"EN PIE,AL GANCHO,VENTA EN PIE"'],
  };

  // =========================================================================
  // 2. DETALLE DE COMPRA
  // =========================================================================
  let curRow = 12;
  styleBanner(curRow, 5, "DETALLE DE COMPRA", "FFFFFF00", "FF000000");
  curRow++;
  styleHeaderRow(curRow, [
    "CLASIFICACION",
    "CANTIDAD",
    "PESO NETO COMPRADO",
    "PRECIO",
    "MONTO",
  ]);
  const compraFirstData = curRow + 1;
  const compraRowCount = 5;
  const compraLastData = compraFirstData + compraRowCount - 1;

  for (let r = compraFirstData; r <= compraLastData; r++) {
    ws.getCell(r, 1).border = thinBorder;
    if (slaughterItems.length > 0) {
      ws.getCell(r, 1).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Catalogos!$A$2:$A$${slaughterItems.length + 1}`],
      };
    }
    ws.getCell(r, 2).numFmt = "#,##0";
    ws.getCell(r, 2).border = thinBorder;
    ws.getCell(r, 3).numFmt = "#,##0.00";
    ws.getCell(r, 3).border = thinBorder;
    ws.getCell(r, 4).numFmt = "#,##0";
    ws.getCell(r, 4).border = thinBorder;
    ws.getCell(r, 5).value = { formula: `C${r}*D${r}`, result: 0 };
    ws.getCell(r, 5).numFmt = "#,##0";
    ws.getCell(r, 5).border = thinBorder;
  }

  const compraTotalRow = compraLastData + 1;
  ws.getCell(compraTotalRow, 1).value = "Total";
  ws.getCell(compraTotalRow, 1).font = { bold: true };
  ws.getCell(compraTotalRow, 2).value = {
    formula: `SUM(B${compraFirstData}:B${compraLastData})`,
    result: 0,
  };
  ws.getCell(compraTotalRow, 2).numFmt = "#,##0";
  ws.getCell(compraTotalRow, 3).value = {
    formula: `SUM(C${compraFirstData}:C${compraLastData})`,
    result: 0,
  };
  ws.getCell(compraTotalRow, 3).numFmt = "#,##0.00";
  ws.getCell(compraTotalRow, 5).value = {
    formula: `SUM(E${compraFirstData}:E${compraLastData})`,
    result: 0,
  };
  ws.getCell(compraTotalRow, 5).numFmt = "#,##0";
  for (let c = 1; c <= 5; c++) {
    ws.getCell(compraTotalRow, c).font = { bold: true };
    ws.getCell(compraTotalRow, c).border = thinBorder;
    ws.getCell(compraTotalRow, c).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF3F4F6" },
    };
  }

  // =========================================================================
  // 3. DETALLE DE FAENA
  // =========================================================================
  curRow = compraTotalRow + 2;
  styleBanner(curRow, 4, "DETALLE DE FAENA", "FFFFFF00", "FF000000");
  curRow++;
  styleHeaderRow(curRow, [
    "CLASIFICACION",
    "CANTIDAD",
    "PESO NETO FAENA",
    "CANTIDAD DE MENUDENCIAS",
  ]);
  const faenaFirstData = curRow + 1;
  const faenaRowCount = 5;
  const faenaLastData = faenaFirstData + faenaRowCount - 1;

  for (let r = faenaFirstData; r <= faenaLastData; r++) {
    ws.getCell(r, 1).border = thinBorder;
    if (slaughterItems.length > 0) {
      ws.getCell(r, 1).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Catalogos!$A$2:$A$${slaughterItems.length + 1}`],
      };
    }
    ws.getCell(r, 2).numFmt = "#,##0";
    ws.getCell(r, 2).border = thinBorder;
    ws.getCell(r, 3).numFmt = "#,##0.00";
    ws.getCell(r, 3).border = thinBorder;
    ws.getCell(r, 4).numFmt = "#,##0";
    ws.getCell(r, 4).border = thinBorder;
  }

  const faenaTotalRow = faenaLastData + 1;
  ws.getCell(faenaTotalRow, 1).value = "Total";
  ws.getCell(faenaTotalRow, 2).value = {
    formula: `SUM(B${faenaFirstData}:B${faenaLastData})`,
    result: 0,
  };
  ws.getCell(faenaTotalRow, 2).numFmt = "#,##0";
  ws.getCell(faenaTotalRow, 3).value = {
    formula: `SUM(C${faenaFirstData}:C${faenaLastData})`,
    result: 0,
  };
  ws.getCell(faenaTotalRow, 3).numFmt = "#,##0.00";
  ws.getCell(faenaTotalRow, 4).value = {
    formula: `SUM(D${faenaFirstData}:D${faenaLastData})`,
    result: 0,
  };
  ws.getCell(faenaTotalRow, 4).numFmt = "#,##0";
  for (let c = 1; c <= 4; c++) {
    ws.getCell(faenaTotalRow, c).font = { bold: true };
    ws.getCell(faenaTotalRow, c).border = thinBorder;
    ws.getCell(faenaTotalRow, c).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF3F4F6" },
    };
  }

  // =========================================================================
  // 4. GASTOS
  // =========================================================================
  curRow = faenaTotalRow + 2;
  styleBanner(curRow, 3, "GASTOS", "FFF2AA84", "FF000000");
  curRow++;
  styleHeaderRow(curRow, ["CATEGORIA", "PROVEEDOR", "MONTO"], "FFFCE4D6");
  const gastosFirstData = curRow + 1;

  activeExpCats.forEach((catName, idx) => {
    const r = gastosFirstData + idx;
    const c1 = ws.getCell(r, 1);
    c1.value = catName;
    c1.border = thinBorder;
    if (idx % 2 === 0) {
      c1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9F2D0" } };
    }

    const c2 = ws.getCell(r, 2);
    c2.value = "Varios";
    c2.numFmt = "@";
    c2.border = thinBorder;

    const c3 = ws.getCell(r, 3);
    c3.numFmt = "#,##0";
    c3.border = thinBorder;
  });

  const gastosLastData = gastosFirstData + activeExpCats.length - 1;
  const gastosTotalRow = gastosLastData + 1;
  ws.getCell(gastosTotalRow, 1).value = "Total";
  ws.getCell(gastosTotalRow, 3).value = {
    formula: `SUM(C${gastosFirstData}:C${gastosLastData})`,
    result: 0,
  };
  ws.getCell(gastosTotalRow, 3).numFmt = "#,##0";
  for (let c = 1; c <= 3; c++) {
    ws.getCell(gastosTotalRow, c).font = { bold: true };
    ws.getCell(gastosTotalRow, c).border = thinBorder;
    ws.getCell(gastosTotalRow, c).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF3F4F6" },
    };
  }

  // =========================================================================
  // 5. VENTAS
  // =========================================================================
  curRow = gastosTotalRow + 2;
  styleBanner(curRow, 7, "VENTAS", "FFB4E5A2", "FF000000");
  curRow++;
  styleHeaderRow(curRow, [
    "FECHA",
    "NRO COMPROBANTE",
    "CLIENTE",
    "CLASIFICACION",
    "CANTIDAD",
    "PRECIO",
    "MONTO",
  ]);
  const ventasFirstData = curRow + 1;
  const ventasRowCount = 15;
  const ventasLastData = ventasFirstData + ventasRowCount - 1;

  for (let r = ventasFirstData; r <= ventasLastData; r++) {
    ws.getCell(r, 1).numFmt = "dd/mm/yyyy";
    ws.getCell(r, 1).border = thinBorder;

    ws.getCell(r, 2).numFmt = "@";
    ws.getCell(r, 2).border = thinBorder;

    ws.getCell(r, 3).numFmt = "@";
    ws.getCell(r, 3).border = thinBorder;
    if (allClients.length > 0) {
      ws.getCell(r, 3).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Catalogos!$F$2:$F$${allClients.length + 1}`],
      };
    }

    ws.getCell(r, 4).numFmt = "@";
    ws.getCell(r, 4).border = thinBorder;
    if (saleItems.length > 0) {
      ws.getCell(r, 4).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Catalogos!$B$2:$B$${saleItems.length + 1}`],
      };
    }

    ws.getCell(r, 5).numFmt = "#,##0.00";
    ws.getCell(r, 5).border = thinBorder;

    ws.getCell(r, 6).numFmt = "#,##0";
    ws.getCell(r, 6).border = thinBorder;

    ws.getCell(r, 7).value = { formula: `E${r}*F${r}`, result: 0 };
    ws.getCell(r, 7).numFmt = "#,##0";
    ws.getCell(r, 7).border = thinBorder;
  }

  const ventasTotalRow = ventasLastData + 1;
  ws.getCell(ventasTotalRow, 1).value = "Total";
  ws.getCell(ventasTotalRow, 5).value = {
    formula: `SUM(E${ventasFirstData}:E${ventasLastData})`,
    result: 0,
  };
  ws.getCell(ventasTotalRow, 5).numFmt = "#,##0.00";
  ws.getCell(ventasTotalRow, 7).value = {
    formula: `SUM(G${ventasFirstData}:G${ventasLastData})`,
    result: 0,
  };
  ws.getCell(ventasTotalRow, 7).numFmt = "#,##0";
  for (let c = 1; c <= 7; c++) {
    ws.getCell(ventasTotalRow, c).font = { bold: true };
    ws.getCell(ventasTotalRow, c).border = thinBorder;
    ws.getCell(ventasTotalRow, c).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF3F4F6" },
    };
  }

  // =========================================================================
  // 6. ANÁLISIS FINAL
  // =========================================================================
  curRow = ventasTotalRow + 1;
  styleBanner(curRow, 2, "ANALISIS FINAL", "FF4EA72E", "FFFFFFFF");
  curRow++;
  styleHeaderRow(curRow, ["CONCEPTO", "MONTO"], "FFB4E5A2");

  const rCompra = curRow + 1;
  const rGastos = curRow + 2;
  const rVentas = curRow + 3;
  const rGanancia = curRow + 4;
  const rUtVentas = curRow + 5;
  const rUtCompras = curRow + 6;

  const finalRows: {
    row: number;
    label: string;
    formula: string;
    numFmt: string;
    bold?: boolean;
  }[] = [
    {
      row: rCompra,
      label: "COMPRA",
      formula: `E${compraTotalRow}`,
      numFmt: "#,##0",
    },
    {
      row: rGastos,
      label: "GASTOS",
      formula: `C${gastosTotalRow}`,
      numFmt: "#,##0",
    },
    {
      row: rVentas,
      label: "VENTAS",
      formula: `G${ventasTotalRow}`,
      numFmt: "#,##0",
    },
    {
      row: rGanancia,
      label: "GANANCIAS NETAS",
      formula: `B${rVentas}-B${rCompra}-B${rGastos}`,
      numFmt: "#,##0",
      bold: true,
    },
    {
      row: rUtVentas,
      label: "UT/VENTAS",
      formula: `IFERROR(B${rGanancia}/B${rVentas},0)`,
      numFmt: "0.00%",
      bold: true,
    },
    {
      row: rUtCompras,
      label: "UT/COMPRAS",
      formula: `IFERROR(B${rGanancia}/B${rCompra},0)`,
      numFmt: "0.00%",
      bold: true,
    },
  ];

  for (const fr of finalRows) {
    const c1 = ws.getCell(fr.row, 1);
    c1.value = fr.label;
    c1.font = { bold: fr.bold ?? false, size: 10 };
    c1.border = thinBorder;

    const c2 = ws.getCell(fr.row, 2);
    c2.value = { formula: fr.formula, result: 0 };
    c2.numFmt = fr.numFmt;
    c2.font = { bold: fr.bold ?? false, size: 10 };
    c2.border = thinBorder;
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
