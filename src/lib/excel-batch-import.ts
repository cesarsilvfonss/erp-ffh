import ExcelJS from "exceljs";
import {
  addDaysYmd,
  dateFromInputPY,
  formatDatePY,
  startOfDayPY,
} from "./dates";

export type ImportSection =
  | "ARCHIVO"
  | "PARAMETROS"
  | "COMPRA"
  | "FAENA"
  | "GASTOS"
  | "VENTAS";

export type PurchaseMode = "EN_PIE" | "AL_GANCHO" | "VENTA_EN_PIE";

export interface ImportIssue {
  section: ImportSection;
  row?: number;
  field?: string;
  message: string;
}

export interface CatalogProvider {
  id: string;
  ruc: string | null;
  legalName: string;
  tradeName: string | null;
  isSlaughterhouse: boolean;
}

export interface CatalogClient {
  id: string;
  ruc: string | null;
  legalName: string;
  tradeName: string | null;
  paymentTermDays: number;
  isIvaRetainer: boolean;
  isRentRetainer: boolean;
}

export interface CatalogItem {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  status: boolean;
  isSlaughterable: boolean;
}

export interface CatalogExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
}

export interface ExistingBatchRef {
  id: string;
  batchNumber: number;
  description: string | null;
}

export interface LastClosureRef {
  closingDate: string; // YYYY-MM-DD
  periodEnd: Date;
}

export interface CatalogSnapshot {
  providers: CatalogProvider[];
  clients: CatalogClient[];
  items: CatalogItem[];
  expenseCategories: CatalogExpenseCategory[];
  existingBatches: ExistingBatchRef[];
  lastClosure: LastClosureRef | null;
}

export interface BatchImportPreview {
  general: {
    purchaseDateYmd: string;
    slaughterDateYmd: string | null;
    internalLot: string;
    mode: PurchaseMode;
    modeLabel: string;
    discountPercent: number;
    provider: {
      id: string | null;
      legalName: string;
      ruc: string | null;
      willCreate: boolean;
    };
    slaughterhouse: {
      id: string;
      legalName: string;
    } | null;
  };
  purchase: {
    rows: {
      excelRow: number;
      itemId: string;
      itemName: string;
      heads: number;
      grossWeight: number;
      liquidWeight: number;
      pricePerKg: number;
      totalAmount: number;
    }[];
    totalHeads: number;
    totalGrossWeight: number;
    totalLiquidWeight: number;
    totalAmount: number;
  };
  slaughter: {
    hasSlaughter: boolean;
    rows: {
      excelRow: number;
      itemId: string;
      itemName: string;
      heads: number;
      halfCarcasses: number;
      carcassWeight: number;
      yieldPercent: number;
      unitCostPerKg: number;
      menudencias: number;
    }[];
    totalHeads: number;
    totalCarcassWeight: number;
    overallYieldPercent: number;
    totalMenudencias: number;
    willCreateMenudenciaItem: boolean;
  };
  expenses: {
    dateYmd: string;
    willCreateVariosProvider: boolean;
    rows: {
      excelRow: number;
      categoryId: string;
      categoryName: string;
      providerId: string | null;
      providerName: string;
      amount: number;
    }[];
    totalAmount: number;
  };
  sales: {
    groupedSales: {
      dateYmd: string;
      invoiceNumber: string | null;
      clientId: string;
      clientName: string;
      paymentTermDays: number;
      isIvaRetainer: boolean;
      isRentRetainer: boolean;
      grossAmount: number;
      ivaRetention: number;
      rentRetention: number;
      netAmount: number;
      items: {
        excelRow: number;
        itemId: string;
        itemName: string;
        unit: string;
        quantity: number;
        unitPrice: number;
        subtotal: number;
        unitCost: number;
      }[];
    }[];
    totalRows: number;
    totalMeatKgSold: number;
    totalMenudenciasSold: number;
    totalGrossRevenue: number;
    totalNetRevenue: number;
    totalCostOfGoodsSold: number;
  };
  stockSummary: {
    itemId: string;
    itemName: string;
    unit: string;
    initialStock: number;
    soldQuantity: number;
    remainingStock: number;
    unitCost: number;
    remainingValue: number;
  }[];
  financialSummary: {
    totalPurchase: number;
    totalExpenses: number;
    totalSalesGross: number;
    cashFlowDifference: number;
    realizedGrossProfit: number;
    realizedNetProfit: number;
    remainingStockValue: number;
    utOverSalesPercent: number | null;
    utOverPurchasePercent: number | null;
  };
}

export interface ParseBatchExcelResult {
  valid: boolean;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  preview: BatchImportPreview | null;
}

export const VIRTUAL_MENUDENCIA_ITEM_ID = "__VIRTUAL_MENUDENCIA_LOTE__";

/** Normaliza texto: mayúsculas, sin acentos, espacios simples. */
export function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/** Normaliza RUC quitando espacios extra (conserva guiones y dígitos/letras). */
export function normalizeRuc(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim().replace(/\s+/g, "").toUpperCase();
}

/** Extrae el valor primitivo real desde una celda de ExcelJS. */
export function unwrapCellValue(val: unknown): string | number | Date | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("error" in obj && obj.error) {
      return null;
    }
    if ("result" in obj) {
      return unwrapCellValue(obj.result);
    }
    if ("richText" in obj && Array.isArray(obj.richText)) {
      const joined = obj.richText
        .map((part: { text?: string }) => part?.text ?? "")
        .join("")
        .trim();
      return joined === "" ? null : joined;
    }
    if ("text" in obj && typeof obj.text === "string") {
      const trimmed = obj.text.trim();
      return trimmed === "" ? null : trimmed;
    }
  }
  return null;
}

/** Convierte un valor de celda a número (soporta separadores de miles y decimales). */
export function parseExcelNumber(raw: unknown): number | null {
  const val = unwrapCellValue(raw);
  if (val === null || val instanceof Date) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;

  let s = String(val)
    .replace(/[₲$%]/g, "")
    .replace(/\bGS\.?\b/gi, "")
    .replace(/\s+/g, "")
    .trim();

  if (!s) return null;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Formato 1.234.567,89
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      // Formato 1,234,567.89
      s = s.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    const parts = s.split(",");
    // Si tiene múltiples comas o 3 dígitos exactos tras la coma (ej. 14,400), es separador de miles
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1)) {
      s = s.replace(/,/g, "");
    } else {
      s = s.replace(",", ".");
    }
  } else if (lastDot !== -1) {
    const parts = s.split(".");
    if (parts.length > 2) {
      s = s.replace(/\./g, "");
    }
  }

  const parsed = Number(s);
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidYmd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Convierte una celda de fecha Excel a "YYYY-MM-DD" sin corrimiento de huso horario.
 * Nota: ExcelJS construye Date en UTC 00:00:00.000Z para fechas puras de calendario.
 */
export function parseExcelDateYmd(raw: unknown): string | null {
  const val = unwrapCellValue(raw);
  if (val === null) return null;

  if (val instanceof Date) {
    return isValidYmd(val.getUTCFullYear(), val.getUTCMonth() + 1, val.getUTCDate());
  }

  if (typeof val === "number") {
    // Serial de fecha Excel (días desde 1899-12-30)
    if (val > 30000 && val < 80000) {
      const utcMs = Math.round((val - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      return isValidYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
    return null;
  }

  const str = String(val).trim();
  // YYYY-MM-DD o YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (isoMatch) {
    return isValidYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY o DD-MM-YYYY (estándar Paraguay)
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;

    // Primero intentamos DD/MM/YYYY; si el mes > 12 y el primero <= 12, fallback MM/DD/YYYY
    const asDmy = isValidYmd(year, second, first);
    if (asDmy) return asDmy;
    if (first <= 12 && second > 12) {
      return isValidYmd(year, first, second);
    }
  }

  return null;
}

/** Extrae el identificador de Lote Interno desde la descripción de un Batch existente. */
export function extractInternalLotFromDescription(description: string | null | undefined): string | null {
  if (!description) return null;
  const match = description.match(/LOTE\s+INTERNO\s*[:#\-]?\s*([A-Z0-9\-_\/]+)/i);
  return match ? match[1].trim().toUpperCase() : null;
}

/** Formatea la descripción estándar del lote importado. */
export function buildBatchDescriptionWithInternalLot(internalLot: string): string {
  return `LOTE INTERNO: ${internalLot.trim().toUpperCase()}`;
}

function singularizeSpanish(norm: string): string {
  if (norm.endsWith("CES") && norm.length > 4) {
    return norm.slice(0, -3) + "Z";
  }
  if (norm.endsWith("ES") && norm.length > 4 && !/[AEIOU]ES$/.test(norm)) {
    return norm.slice(0, -2);
  }
  if (norm.endsWith("S") && norm.length > 3) {
    return norm.slice(0, -1);
  }
  return norm;
}

/** Busca un artículo por código o nombre normalizado (tolerando singular/plural). */
export function matchCatalogItem(
  rawInput: string,
  items: CatalogItem[],
  options?: { onlySlaughterable?: boolean; allowMenudenciaAlias?: boolean }
): { item: CatalogItem | null; ambiguous: boolean } {
  const norm = normalizeText(rawInput);
  if (!norm) return { item: null, ambiguous: false };

  const activeItems = items.filter(
    (it) => it.status && (!options?.onlySlaughterable || it.isSlaughterable)
  );

  // Alias directo de menudencia
  if (
    options?.allowMenudenciaAlias &&
    (norm === "MENUDENCIA" ||
      norm === "MENUDENCIAS" ||
      norm === "MENUDENCIA-LOTE" ||
      norm === "LOTE DE MENUDENCIAS" ||
      norm === "LOTE DE MENUDENCIA")
  ) {
    const menItem = items.find((it) => normalizeText(it.code) === "MENUDENCIA-LOTE");
    if (menItem) return { item: menItem, ambiguous: false };
  }

  // 1. Exacto por código o nombre
  const exact = activeItems.filter(
    (it) => normalizeText(it.code) === norm || normalizeText(it.name) === norm
  );
  if (exact.length === 1) return { item: exact[0], ambiguous: false };
  if (exact.length > 1) return { item: null, ambiguous: true };

  // 2. Singular/plural (ej. VACAS <-> VACA, NOVILLOS <-> NOVILLO)
  const targetSing = singularizeSpanish(norm);
  const singMatches = activeItems.filter(
    (it) => singularizeSpanish(normalizeText(it.name)) === targetSing
  );
  if (singMatches.length === 1) return { item: singMatches[0], ambiguous: false };
  if (singMatches.length > 1) return { item: null, ambiguous: true };

  return { item: null, ambiguous: false };
}

function validateOpenPeriodForYmd(
  ymd: string,
  lastClosure: LastClosureRef | null
): string | null {
  if (!lastClosure) return null;
  const opDate = dateFromInputPY(ymd);
  if (opDate.getTime() <= lastClosure.periodEnd.getTime()) {
    const nextOpenStart = formatDatePY(startOfDayPY(addDaysYmd(lastClosure.closingDate, 1)));
    return `La fecha ${formatDatePY(opDate)} cae dentro de un período cerrado (cerrado hasta el ${formatDatePY(lastClosure.periodEnd)}). Solo se admiten fechas desde el ${nextOpenStart}.`;
  }
  return null;
}

function detectSectionTitle(colAText: string): ImportSection | "ANALISIS_FINAL" | null {
  const norm = normalizeText(colAText);
  if (!norm) return null;
  if (norm === "PARAMETROS GENERALES") return "PARAMETROS";
  if (norm === "DETALLE DE COMPRA") return "COMPRA";
  if (norm === "DETALLE DE FAENA") return "FAENA";
  if (norm === "GASTOS") return "GASTOS";
  if (norm === "VENTAS") return "VENTAS";
  if (norm === "ANALISIS FINAL") return "ANALISIS_FINAL";
  return null;
}

/**
 * Parsea y valida integralmente un buffer .xlsx del archivo padrón de lotes.
 * No escribe nada en la base de datos: acumula todos los errores o produce el resumen completo.
 */
export async function parseAndValidateBatchExcel(
  fileBuffer: ArrayBuffer | Buffer | Uint8Array,
  catalogs: CatalogSnapshot
): Promise<ParseBatchExcelResult> {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];

  const workbook = new ExcelJS.Workbook();
  try {
    const nodeBuf = Buffer.isBuffer(fileBuffer)
      ? fileBuffer
      : Buffer.from(fileBuffer as ArrayBuffer);
    await workbook.xlsx.load(nodeBuf as unknown as ExcelJS.Buffer);
  } catch {
    return {
      valid: false,
      errors: [
        {
          section: "ARCHIVO",
          message:
            "No se pudo leer el archivo Excel. Asegúrese de subir un archivo válido en formato .xlsx (Plantilla Padrón).",
        },
      ],
      warnings: [],
      preview: null,
    };
  }

  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount === 0) {
    return {
      valid: false,
      errors: [
        {
          section: "ARCHIVO",
          message: "El archivo Excel no contiene hojas con datos.",
        },
      ],
      warnings: [],
      preview: null,
    };
  }

  // Localizar filas de inicio de cada sección en la hoja 1
  const sectionRows: Partial<Record<ImportSection | "ANALISIS_FINAL", number>> = {};
  const orderedSections: { section: ImportSection | "ANALISIS_FINAL"; row: number }[] = [];

  for (let r = 1; r <= sheet.rowCount; r++) {
    const colA = unwrapCellValue(sheet.getRow(r).getCell(1).value);
    if (colA !== null) {
      const detected = detectSectionTitle(String(colA));
      if (detected && !sectionRows[detected]) {
        sectionRows[detected] = r;
        orderedSections.push({ section: detected, row: r });
        if (detected === "ANALISIS_FINAL") break;
      }
    }
  }

  if (!sectionRows.PARAMETROS || !sectionRows.COMPRA) {
    return {
      valid: false,
      errors: [
        {
          section: "ARCHIVO",
          message:
            "El archivo no respeta la estructura del Padrón: faltan los bloques 'PARAMETROS GENERALES' y/o 'DETALLE DE COMPRA'. Descargue la Plantilla Padrón oficial.",
        },
      ],
      warnings: [],
      preview: null,
    };
  }

  const getSectionEndRow = (startRow: number): number => {
    const next = orderedSections.find((s) => s.row > startRow);
    return next ? next.row - 1 : sheet.rowCount;
  };

  // =========================================================================
  // 1. PARÁMETROS GENERALES
  // =========================================================================
  const paramStart = sectionRows.PARAMETROS + 1;
  const paramEnd = getSectionEndRow(sectionRows.PARAMETROS);
  const rawParams: Record<string, { raw: unknown; row: number }> = {};

  for (let r = paramStart; r <= paramEnd; r++) {
    const keyVal = unwrapCellValue(sheet.getRow(r).getCell(1).value);
    if (!keyVal) continue;
    const normKey = normalizeText(keyVal);
    rawParams[normKey] = {
      raw: sheet.getRow(r).getCell(2).value,
      row: r,
    };
  }

  const getParam = (...keys: string[]) => {
    for (const k of keys) {
      if (rawParams[k]) return rawParams[k];
    }
    return undefined;
  };

  // Fecha de Compra
  const pFechaCompra = getParam("FECHA DE COMPRA");
  const purchaseDateYmd = pFechaCompra ? parseExcelDateYmd(pFechaCompra.raw) : null;
  if (!purchaseDateYmd) {
    errors.push({
      section: "PARAMETROS",
      row: pFechaCompra?.row ?? sectionRows.PARAMETROS,
      field: "FECHA DE COMPRA",
      message: "Debe ingresar una FECHA DE COMPRA válida (ej. 23/12/2026).",
    });
  } else {
    const periodErr = validateOpenPeriodForYmd(purchaseDateYmd, catalogs.lastClosure);
    if (periodErr) {
      errors.push({
        section: "PARAMETROS",
        row: pFechaCompra?.row,
        field: "FECHA DE COMPRA",
        message: periodErr,
      });
    }
  }

  // Fecha de Faena (puede ser vacía si aún no hay faena o es Venta en Pie)
  const pFechaFaena = getParam("FECHA DE FAENA");
  const rawFechaFaenaVal = pFechaFaena ? unwrapCellValue(pFechaFaena.raw) : null;
  const slaughterDateYmd =
    rawFechaFaenaVal !== null ? parseExcelDateYmd(pFechaFaena!.raw) : null;

  if (rawFechaFaenaVal !== null && !slaughterDateYmd) {
    errors.push({
      section: "PARAMETROS",
      row: pFechaFaena?.row,
      field: "FECHA DE FAENA",
      message: "El formato de FECHA DE FAENA no es una fecha válida.",
    });
  } else if (slaughterDateYmd) {
    const periodErr = validateOpenPeriodForYmd(slaughterDateYmd, catalogs.lastClosure);
    if (periodErr) {
      errors.push({
        section: "PARAMETROS",
        row: pFechaFaena?.row,
        field: "FECHA DE FAENA",
        message: periodErr,
      });
    }
    if (purchaseDateYmd && slaughterDateYmd < purchaseDateYmd) {
      errors.push({
        section: "PARAMETROS",
        row: pFechaFaena?.row,
        field: "FECHA DE FAENA",
        message: `La FECHA DE FAENA (${slaughterDateYmd}) no puede ser anterior a la FECHA DE COMPRA (${purchaseDateYmd}).`,
      });
    }
  }

  // Lote Interno y control de duplicados
  const pLoteInterno = getParam("LOTE INTERNO");
  const rawInternalLot = pLoteInterno ? unwrapCellValue(pLoteInterno.raw) : null;
  const internalLot =
    rawInternalLot !== null ? String(rawInternalLot).trim().toUpperCase() : "";

  if (!internalLot) {
    errors.push({
      section: "PARAMETROS",
      row: pLoteInterno?.row ?? sectionRows.PARAMETROS,
      field: "LOTE INTERNO",
      message: "El campo LOTE INTERNO es obligatorio para trazabilidad y control de duplicados.",
    });
  } else {
    const duplicateBatch = catalogs.existingBatches.find(
      (b) => extractInternalLotFromDescription(b.description) === internalLot
    );
    if (duplicateBatch) {
      errors.push({
        section: "PARAMETROS",
        row: pLoteInterno?.row,
        field: "LOTE INTERNO",
        message: `El Lote Interno "${internalLot}" ya se encuentra registrado en el sistema (Lote #${String(duplicateBatch.batchNumber).padStart(4, "0")}).`,
      });
    }
  }

  // Forma de Compra
  const pFormaCompra = getParam("FORMA DE COMPRA", "MODALIDAD");
  const rawForma = pFormaCompra ? normalizeText(unwrapCellValue(pFormaCompra.raw)) : "";
  let mode: PurchaseMode = "EN_PIE";
  let modeLabel = "Compra en Pie para Faena";

  if (!rawForma || rawForma === "EN PIE" || rawForma === "COMPRA EN PIE" || rawForma === "EN FINCA") {
    mode = "EN_PIE";
    modeLabel = "Compra en Pie";
  } else if (rawForma === "AL GANCHO" || rawForma === "EN GANCHO" || rawForma === "COMPRA AL GANCHO" || rawForma === "GANCHO") {
    mode = "AL_GANCHO";
    modeLabel = "Compra al Gancho";
  } else if (rawForma === "VENTA EN PIE" || rawForma === "PESO VIVO" || rawForma === "VENTA PESO VIVO") {
    mode = "VENTA_EN_PIE";
    modeLabel = "Compra en Pie - Venta Peso Vivo";
  } else {
    errors.push({
      section: "PARAMETROS",
      row: pFormaCompra?.row,
      field: "FORMA DE COMPRA",
      message: `FORMA DE COMPRA "${rawForma}" no válida. Use: "EN PIE", "AL GANCHO" o "VENTA EN PIE".`,
    });
  }

  // Desbaste (%) opcional
  const pDesbaste = getParam("DESBASTE", "DESBASTE (%)", "DESBASTE %", "MERMA %", "MERMA (%)");
  let discountPercent = 0;
  if (pDesbaste && unwrapCellValue(pDesbaste.raw) !== null) {
    const parsedPct = parseExcelNumber(pDesbaste.raw);
    if (parsedPct === null || parsedPct < 0 || parsedPct >= 100) {
      errors.push({
        section: "PARAMETROS",
        row: pDesbaste.row,
        field: "DESBASTE (%)",
        message: "El porcentaje de DESBASTE debe ser un número entre 0 y 99.99.",
      });
    } else {
      // Si en Excel formatearon la celda con % (ej. 0.04 en vez de 4)
      const rawStr = String(pDesbaste.raw);
      discountPercent =
        parsedPct > 0 && parsedPct < 1 && !rawStr.includes(".") ? parsedPct * 100 : parsedPct;
    }
  }

  // Proveedor + RUC Proveedor (regla acordada: con RUC busca por RUC y si no existe lo crea; sin RUC busca por nombre)
  const pProveedor = getParam("PROVEEDOR");
  const pRucProveedor = getParam("RUC PROVEEDOR", "RUC", "CODIGO PROVEEDOR");
  const providerNameRaw = pProveedor ? unwrapCellValue(pProveedor.raw) : null;
  const providerNameStr = providerNameRaw !== null ? String(providerNameRaw).trim() : "";
  const providerRucRaw = pRucProveedor ? unwrapCellValue(pRucProveedor.raw) : null;
  const providerRucNorm = providerRucRaw !== null ? normalizeRuc(providerRucRaw) : "";

  let resolvedProvider: BatchImportPreview["general"]["provider"] = {
    id: null,
    legalName: providerNameStr.toUpperCase(),
    ruc: providerRucNorm || null,
    willCreate: false,
  };

  if (providerRucNorm) {
    const byRuc = catalogs.providers.find(
      (p) => p.ruc && normalizeRuc(p.ruc) === providerRucNorm
    );
    if (byRuc) {
      resolvedProvider = {
        id: byRuc.id,
        legalName: byRuc.legalName,
        ruc: byRuc.ruc,
        willCreate: false,
      };
    } else {
      if (!providerNameStr) {
        errors.push({
          section: "PARAMETROS",
          row: pProveedor?.row ?? pRucProveedor?.row,
          field: "PROVEEDOR",
          message: `El RUC "${providerRucNorm}" no está registrado; debe completar también el nombre en PROVEEDOR para crearlo automáticamente.`,
        });
      } else {
        // Verificar que no exista otro proveedor con exactamente el mismo nombre legal pero distinto RUC para advertir claramente
        resolvedProvider = {
          id: null,
          legalName: providerNameStr.toUpperCase(),
          ruc: providerRucNorm,
          willCreate: true,
        };
        warnings.push({
          section: "PARAMETROS",
          row: pRucProveedor?.row,
          field: "RUC PROVEEDOR",
          message: `El RUC "${providerRucNorm}" no existe aún: se creará automáticamente el proveedor "${providerNameStr.toUpperCase()}" al confirmar la importación.`,
        });
      }
    }
  } else {
    if (!providerNameStr) {
      errors.push({
        section: "PARAMETROS",
        row: pProveedor?.row ?? sectionRows.PARAMETROS,
        field: "PROVEEDOR",
        message: "Debe indicar el PROVEEDOR (o su RUC PROVEEDOR).",
      });
    } else {
      const normProv = normalizeText(providerNameStr);
      const matches = catalogs.providers.filter(
        (p) =>
          normalizeText(p.legalName) === normProv ||
          (p.tradeName && normalizeText(p.tradeName) === normProv)
      );
      if (matches.length === 1) {
        resolvedProvider = {
          id: matches[0].id,
          legalName: matches[0].legalName,
          ruc: matches[0].ruc,
          willCreate: false,
        };
      } else if (matches.length > 1) {
        errors.push({
          section: "PARAMETROS",
          row: pProveedor?.row,
          field: "PROVEEDOR",
          message: `Existen múltiples proveedores con el nombre "${providerNameStr}". Especifique el RUC PROVEEDOR para desambiguar.`,
        });
      } else {
        errors.push({
          section: "PARAMETROS",
          row: pProveedor?.row,
          field: "PROVEEDOR",
          message: `El proveedor "${providerNameStr}" no existe en el sistema. Verifique el nombre o complete RUC PROVEEDOR para crearlo automáticamente.`,
        });
      }
    }
  }

  // Lugar de Faena (Frigorífico)
  const pLugarFaena = getParam("LUGAR DE FAENA", "FRIGORIFICO", "DESTINO DE FAENA");
  const rawLugarFaena = pLugarFaena ? unwrapCellValue(pLugarFaena.raw) : null;
  const lugarFaenaStr = rawLugarFaena !== null ? String(rawLugarFaena).trim() : "";
  let resolvedSlaughterhouse: { id: string; legalName: string } | null = null;

  if (lugarFaenaStr) {
    const normSh = normalizeText(lugarFaenaStr);
    const normShRuc = normalizeRuc(lugarFaenaStr);
    const shMatches = catalogs.providers.filter(
      (p) =>
        p.isSlaughterhouse &&
        (normalizeText(p.legalName) === normSh ||
          (p.tradeName && normalizeText(p.tradeName) === normSh) ||
          (p.ruc && normalizeRuc(p.ruc) === normShRuc))
    );
    if (shMatches.length === 1) {
      resolvedSlaughterhouse = {
        id: shMatches[0].id,
        legalName: shMatches[0].legalName,
      };
    } else if (shMatches.length > 1) {
      errors.push({
        section: "PARAMETROS",
        row: pLugarFaena?.row,
        field: "LUGAR DE FAENA",
        message: `Hay más de un frigorífico que coincide con "${lugarFaenaStr}".`,
      });
    } else {
      const nonSh = catalogs.providers.find(
        (p) =>
          !p.isSlaughterhouse &&
          (normalizeText(p.legalName) === normSh ||
            (p.tradeName && normalizeText(p.tradeName) === normSh))
      );
      if (nonSh) {
        errors.push({
          section: "PARAMETROS",
          row: pLugarFaena?.row,
          field: "LUGAR DE FAENA",
          message: `"${nonSh.legalName}" está registrado como proveedor común, no como Frigorífico (isSlaughterhouse). Márquelo como Frigorífico en Proveedores.`,
        });
      } else {
        errors.push({
          section: "PARAMETROS",
          row: pLugarFaena?.row,
          field: "LUGAR DE FAENA",
          message: `El Lugar de Faena / Frigorífico "${lugarFaenaStr}" no existe en el catálogo de Proveedores (Frigoríficos).`,
        });
      }
    }
  } else if (mode === "EN_PIE") {
    errors.push({
      section: "PARAMETROS",
      row: pLugarFaena?.row ?? sectionRows.PARAMETROS,
      field: "LUGAR DE FAENA",
      message: "En compras EN PIE el campo LUGAR DE FAENA (Frigorífico) es obligatorio.",
    });
  }

  // =========================================================================
  // 2. DETALLE DE COMPRA
  // =========================================================================
  const compraHeaderRow = sectionRows.COMPRA + 1;
  const compraEnd = getSectionEndRow(sectionRows.COMPRA);
  const purchaseRows: BatchImportPreview["purchase"]["rows"] = [];

  for (let r = compraHeaderRow + 1; r <= compraEnd; r++) {
    const row = sheet.getRow(r);
    const rawCat = unwrapCellValue(row.getCell(1).value);
    const catNorm = normalizeText(rawCat);
    if (catNorm === "TOTAL" || catNorm === "TOTALES") break;

    const rawQty = unwrapCellValue(row.getCell(2).value);
    const rawWeight = unwrapCellValue(row.getCell(3).value);
    const rawPrice = unwrapCellValue(row.getCell(4).value);

    // Ignorar filas totalmente vacías (o con 0 de fórmula residual en precio/monto)
    const numQty = parseExcelNumber(row.getCell(2).value);
    const numWeight = parseExcelNumber(row.getCell(3).value);
    const numPrice = parseExcelNumber(row.getCell(4).value);

    const isBlankRow =
      !catNorm &&
      (rawQty === null || numQty === 0) &&
      (rawWeight === null || numWeight === 0) &&
      (rawPrice === null || numPrice === 0);

    if (isBlankRow) continue;

    if (!catNorm) {
      errors.push({
        section: "COMPRA",
        row: r,
        field: "CLASIFICACION",
        message: `Fila ${r} (Compra): Falta indicar la CLASIFICACION del ganado.`,
      });
      continue;
    }

    const { item, ambiguous } = matchCatalogItem(String(rawCat), catalogs.items, {
      onlySlaughterable: true,
    });
    if (ambiguous) {
      errors.push({
        section: "COMPRA",
        row: r,
        field: "CLASIFICACION",
        message: `Fila ${r} (Compra): La clasificación "${rawCat}" coincide con múltiples artículos.`,
      });
      continue;
    }
    if (!item) {
      errors.push({
        section: "COMPRA",
        row: r,
        field: "CLASIFICACION",
        message: `Fila ${r} (Compra): La clasificación "${rawCat}" no existe como artículo faenable activo en el sistema.`,
      });
      continue;
    }

    if (numQty === null || numQty <= 0 || !Number.isInteger(numQty)) {
      errors.push({
        section: "COMPRA",
        row: r,
        field: "CANTIDAD",
        message: `Fila ${r} (Compra - ${item.name}): CANTIDAD debe ser un número entero mayor a 0.`,
      });
    }
    if (numWeight === null || numWeight <= 0) {
      errors.push({
        section: "COMPRA",
        row: r,
        field: "PESO NETO COMPRADO",
        message: `Fila ${r} (Compra - ${item.name}): PESO NETO COMPRADO debe ser mayor a 0.`,
      });
    }
    if (numPrice === null || numPrice <= 0) {
      errors.push({
        section: "COMPRA",
        row: r,
        field: "PRECIO",
        message: `Fila ${r} (Compra - ${item.name}): PRECIO por KG debe ser mayor a 0.`,
      });
    }

    if (
      numQty !== null &&
      numQty > 0 &&
      Number.isInteger(numQty) &&
      numWeight !== null &&
      numWeight > 0 &&
      numPrice !== null &&
      numPrice > 0
    ) {
      const grossWeight = numWeight;
      const liquidWeight =
        discountPercent > 0
          ? Number((grossWeight * (1 - discountPercent / 100)).toFixed(2))
          : grossWeight;
      const totalAmount = Math.round(liquidWeight * numPrice);

      purchaseRows.push({
        excelRow: r,
        itemId: item.id,
        itemName: item.name,
        heads: numQty,
        grossWeight,
        liquidWeight,
        pricePerKg: numPrice,
        totalAmount,
      });
    }
  }

  if (purchaseRows.length === 0) {
    errors.push({
      section: "COMPRA",
      row: compraHeaderRow + 1,
      message: "Debe registrar al menos una fila válida en DETALLE DE COMPRA.",
    });
  }

  const totalPurchaseHeads = purchaseRows.reduce((s, r) => s + r.heads, 0);
  const totalGrossWeight = purchaseRows.reduce((s, r) => s + r.grossWeight, 0);
  const totalLiquidWeight = purchaseRows.reduce((s, r) => s + r.liquidWeight, 0);
  const totalPurchaseAmount = purchaseRows.reduce((s, r) => s + r.totalAmount, 0);

  // =========================================================================
  // 3. DETALLE DE FAENA
  // =========================================================================
  const slaughterRowsRaw: {
    excelRow: number;
    itemId: string;
    itemName: string;
    heads: number;
    carcassWeight: number;
    menudencias: number;
  }[] = [];

  if (sectionRows.FAENA) {
    const faenaHeaderRow = sectionRows.FAENA + 1;
    const faenaEnd = getSectionEndRow(sectionRows.FAENA);

    for (let r = faenaHeaderRow + 1; r <= faenaEnd; r++) {
      const row = sheet.getRow(r);
      const rawCat = unwrapCellValue(row.getCell(1).value);
      const catNorm = normalizeText(rawCat);
      if (catNorm === "TOTAL" || catNorm === "TOTALES") break;

      const rawQty = unwrapCellValue(row.getCell(2).value);
      const rawWeight = unwrapCellValue(row.getCell(3).value);
      const rawMenud = unwrapCellValue(row.getCell(4).value);

      const numQty = parseExcelNumber(row.getCell(2).value);
      const numWeight = parseExcelNumber(row.getCell(3).value);
      const numMenud = parseExcelNumber(row.getCell(4).value);

      const isBlankRow =
        !catNorm &&
        (rawQty === null || numQty === 0) &&
        (rawWeight === null || numWeight === 0) &&
        (rawMenud === null || numMenud === 0);

      if (isBlankRow) continue;

      if (mode === "VENTA_EN_PIE") {
        errors.push({
          section: "FAENA",
          row: r,
          message: `Fila ${r} (Faena): La modalidad "VENTA EN PIE" no debe incluir registros en DETALLE DE FAENA.`,
        });
        continue;
      }

      if (!catNorm) {
        errors.push({
          section: "FAENA",
          row: r,
          field: "CLASIFICACION",
          message: `Fila ${r} (Faena): Falta indicar la CLASIFICACION.`,
        });
        continue;
      }

      const { item, ambiguous } = matchCatalogItem(String(rawCat), catalogs.items, {
        onlySlaughterable: true,
      });
      if (ambiguous || !item) {
        errors.push({
          section: "FAENA",
          row: r,
          field: "CLASIFICACION",
          message: `Fila ${r} (Faena): La clasificación "${rawCat}" no coincide con un artículo faenable activo.`,
        });
        continue;
      }

      if (numQty === null || numQty <= 0 || !Number.isInteger(numQty)) {
        errors.push({
          section: "FAENA",
          row: r,
          field: "CANTIDAD",
          message: `Fila ${r} (Faena - ${item.name}): CANTIDAD de cabezas faenadas debe ser un entero mayor a 0.`,
        });
      }
      if (numWeight === null || numWeight <= 0) {
        errors.push({
          section: "FAENA",
          row: r,
          field: "PESO NETO FAENA",
          message: `Fila ${r} (Faena - ${item.name}): PESO NETO FAENA debe ser mayor a 0.`,
        });
      }
      const menudCount = rawMenud === null ? 0 : numMenud;
      if (menudCount === null || menudCount < 0 || !Number.isInteger(menudCount)) {
        errors.push({
          section: "FAENA",
          row: r,
          field: "CANTIDAD DE MENUDENCIAS",
          message: `Fila ${r} (Faena - ${item.name}): CANTIDAD DE MENUDENCIAS debe ser un número entero mayor o igual a 0.`,
        });
      }

      if (
        numQty !== null &&
        numQty > 0 &&
        Number.isInteger(numQty) &&
        numWeight !== null &&
        numWeight > 0 &&
        menudCount !== null &&
        menudCount >= 0 &&
        Number.isInteger(menudCount)
      ) {
        slaughterRowsRaw.push({
          excelRow: r,
          itemId: item.id,
          itemName: item.name,
          heads: numQty,
          carcassWeight: numWeight,
          menudencias: menudCount,
        });
      }
    }
  }

  const hasSlaughter = slaughterRowsRaw.length > 0;

  if (mode === "AL_GANCHO" && !hasSlaughter) {
    errors.push({
      section: "FAENA",
      message:
        'En la modalidad "AL GANCHO" es obligatorio completar DETALLE DE FAENA con los kilos al gancho.',
    });
  }

  if (hasSlaughter && !slaughterDateYmd) {
    errors.push({
      section: "PARAMETROS",
      row: pFechaFaena?.row ?? sectionRows.PARAMETROS,
      field: "FECHA DE FAENA",
      message: "Debe completar FECHA DE FAENA en Parámetros Generales cuando se incluyen datos de faena.",
    });
  }

  // Cruzar Compra vs Faena por artículo
  const purchaseByItem = new Map<
    string,
    { itemName: string; heads: number; grossWeight: number; liquidWeight: number; paidAmount: number }
  >();
  for (const pr of purchaseRows) {
    const curr = purchaseByItem.get(pr.itemId) || {
      itemName: pr.itemName,
      heads: 0,
      grossWeight: 0,
      liquidWeight: 0,
      paidAmount: 0,
    };
    curr.heads += pr.heads;
    curr.grossWeight += pr.grossWeight;
    curr.liquidWeight += pr.liquidWeight;
    curr.paidAmount += pr.totalAmount;
    purchaseByItem.set(pr.itemId, curr);
  }

  const slaughterByItem = new Map<
    string,
    { itemName: string; heads: number; carcassWeight: number; menudencias: number }
  >();
  for (const sr of slaughterRowsRaw) {
    const curr = slaughterByItem.get(sr.itemId) || {
      itemName: sr.itemName,
      heads: 0,
      carcassWeight: 0,
      menudencias: 0,
    };
    curr.heads += sr.heads;
    curr.carcassWeight += sr.carcassWeight;
    curr.menudencias += sr.menudencias;
    slaughterByItem.set(sr.itemId, curr);
  }

  if (hasSlaughter) {
    for (const [itemId, sInfo] of slaughterByItem.entries()) {
      const pInfo = purchaseByItem.get(itemId);
      if (!pInfo) {
        errors.push({
          section: "FAENA",
          field: "CLASIFICACION",
          message: `Se registró faena para "${sInfo.itemName}", pero esa categoría no figura en DETALLE DE COMPRA.`,
        });
        continue;
      }
      if (sInfo.heads > pInfo.heads) {
        errors.push({
          section: "FAENA",
          field: "CANTIDAD",
          message: `En "${sInfo.itemName}" las cabezas faenadas (${sInfo.heads}) superan las cabezas compradas (${pInfo.heads}).`,
        });
      } else if (sInfo.heads < pInfo.heads) {
        warnings.push({
          section: "FAENA",
          field: "CANTIDAD",
          message: `En "${sInfo.itemName}" se faenaron ${sInfo.heads} cabezas de ${pInfo.heads} compradas.`,
        });
      }
    }

    for (const [itemId, pInfo] of purchaseByItem.entries()) {
      if (!slaughterByItem.has(itemId)) {
        errors.push({
          section: "FAENA",
          field: "CLASIFICACION",
          message: `La categoría comprada "${pInfo.itemName}" no tiene su correspondiente registro en DETALLE DE FAENA.`,
        });
      }
    }
  }

  const totalSlaughterHeads = slaughterRowsRaw.reduce((s, r) => s + r.heads, 0);
  const totalCarcassWeight = slaughterRowsRaw.reduce((s, r) => s + r.carcassWeight, 0);
  const totalMenudencias = slaughterRowsRaw.reduce((s, r) => s + r.menudencias, 0);

  const maxAllowedMenudencias =
    mode === "AL_GANCHO" ? totalSlaughterHeads : totalPurchaseHeads;
  if (totalMenudencias > maxAllowedMenudencias && maxAllowedMenudencias > 0) {
    errors.push({
      section: "FAENA",
      field: "CANTIDAD DE MENUDENCIAS",
      message: `La cantidad total de menudencias (${totalMenudencias}) no puede superar la cantidad de animales del lote (${maxAllowedMenudencias}).`,
    });
  }

  const slaughterRows: BatchImportPreview["slaughter"]["rows"] = slaughterRowsRaw.map((sr) => {
    const pInfo = purchaseByItem.get(sr.itemId);
    const totalItemSlaughterWeight = slaughterByItem.get(sr.itemId)?.carcassWeight || sr.carcassWeight;
    const unitCostPerKg =
      pInfo && totalItemSlaughterWeight > 0 ? pInfo.paidAmount / totalItemSlaughterWeight : 0;
    const yieldPercent =
      mode === "AL_GANCHO"
        ? 100
        : pInfo && pInfo.liquidWeight > 0
          ? (totalItemSlaughterWeight / pInfo.liquidWeight) * 100
          : 0;

    return {
      excelRow: sr.excelRow,
      itemId: sr.itemId,
      itemName: sr.itemName,
      heads: sr.heads,
      halfCarcasses: sr.heads * 2,
      carcassWeight: sr.carcassWeight,
      yieldPercent,
      unitCostPerKg,
      menudencias: sr.menudencias,
    };
  });

  const overallYieldPercent =
    mode === "AL_GANCHO"
      ? hasSlaughter
        ? 100
        : 0
      : totalLiquidWeight > 0 && hasSlaughter
        ? (totalCarcassWeight / totalLiquidWeight) * 100
        : 0;

  // Construir mapa de stock disponible generado por este lote
  const generatedStockMap = new Map<
    string,
    { itemId: string; itemName: string; unit: string; initialStock: number; unitCost: number; isMeat: boolean }
  >();

  if (mode === "VENTA_EN_PIE") {
    for (const [itemId, pInfo] of purchaseByItem.entries()) {
      const catItem = catalogs.items.find((i) => i.id === itemId);
      generatedStockMap.set(itemId, {
        itemId,
        itemName: pInfo.itemName,
        unit: catItem?.unit || "KG",
        initialStock: pInfo.liquidWeight,
        unitCost: pInfo.liquidWeight > 0 ? pInfo.paidAmount / pInfo.liquidWeight : 0,
        isMeat: true,
      });
    }
  } else if (hasSlaughter) {
    for (const [itemId, sInfo] of slaughterByItem.entries()) {
      const pInfo = purchaseByItem.get(itemId);
      const catItem = catalogs.items.find((i) => i.id === itemId);
      generatedStockMap.set(itemId, {
        itemId,
        itemName: sInfo.itemName,
        unit: catItem?.unit || "KG",
        initialStock: sInfo.carcassWeight,
        unitCost: pInfo && sInfo.carcassWeight > 0 ? pInfo.paidAmount / sInfo.carcassWeight : 0,
        isMeat: true,
      });
    }
  }

  const existingMenudenciaItem = catalogs.items.find(
    (it) => normalizeText(it.code) === "MENUDENCIA-LOTE"
  );
  const willCreateMenudenciaItem = totalMenudencias > 0 && !existingMenudenciaItem;

  if (totalMenudencias > 0) {
    const menId = existingMenudenciaItem?.id ?? VIRTUAL_MENUDENCIA_ITEM_ID;
    generatedStockMap.set(menId, {
      itemId: menId,
      itemName: existingMenudenciaItem?.name ?? "Lote de Menudencias",
      unit: existingMenudenciaItem?.unit ?? "UN",
      initialStock: totalMenudencias,
      unitCost: 0,
      isMeat: false,
    });
  }

  // =========================================================================
  // 4. GASTOS
  // =========================================================================
  const expenseRows: BatchImportPreview["expenses"]["rows"] = [];
  let willCreateVariosProvider = false;
  const expenseDateYmd = slaughterDateYmd || purchaseDateYmd || "";

  if (sectionRows.GASTOS) {
    const gastosHeaderRow = sectionRows.GASTOS + 1;
    const gastosEnd = getSectionEndRow(sectionRows.GASTOS);

    for (let r = gastosHeaderRow + 1; r <= gastosEnd; r++) {
      const row = sheet.getRow(r);
      const rawCat = unwrapCellValue(row.getCell(1).value);
      const catNorm = normalizeText(rawCat);
      if (catNorm === "TOTAL" || catNorm === "TOTALES") break;

      const rawProv = unwrapCellValue(row.getCell(2).value);
      const rawMonto = unwrapCellValue(row.getCell(3).value);
      const numMonto = parseExcelNumber(row.getCell(3).value);

      // Ignorar filas de gastos prellenadas cuyo MONTO esté vacío o en 0
      if (rawMonto === null || numMonto === 0) continue;

      if (numMonto === null || numMonto < 0) {
        errors.push({
          section: "GASTOS",
          row: r,
          field: "MONTO",
          message: `Fila ${r} (Gastos): El MONTO debe ser un número válido mayor a 0.`,
        });
        continue;
      }

      if (!catNorm) {
        errors.push({
          section: "GASTOS",
          row: r,
          field: "CATEGORIA",
          message: `Fila ${r} (Gastos): Falta indicar la CATEGORIA del gasto.`,
        });
        continue;
      }

      const matchedCat = catalogs.expenseCategories.find(
        (c) => c.isActive && normalizeText(c.name) === catNorm
      );
      if (!matchedCat) {
        errors.push({
          section: "GASTOS",
          row: r,
          field: "CATEGORIA",
          message: `Fila ${r} (Gastos): La categoría "${rawCat}" no existe o está inactiva en Cat. Gastos.`,
        });
        continue;
      }

      const provStr = rawProv !== null ? String(rawProv).trim() : "";
      if (!provStr) {
        errors.push({
          section: "GASTOS",
          row: r,
          field: "PROVEEDOR",
          message: `Fila ${r} (Gastos - ${matchedCat.name}): Falta indicar el PROVEEDOR del gasto.`,
        });
        continue;
      }

      const normExpProv = normalizeText(provStr);
      const expProvMatches = catalogs.providers.filter(
        (p) =>
          normalizeText(p.legalName) === normExpProv ||
          (p.tradeName && normalizeText(p.tradeName) === normExpProv) ||
          (p.ruc && normalizeRuc(p.ruc) === normalizeRuc(provStr))
      );

      if (expProvMatches.length === 1) {
        expenseRows.push({
          excelRow: r,
          categoryId: matchedCat.id,
          categoryName: matchedCat.name,
          providerId: expProvMatches[0].id,
          providerName: expProvMatches[0].legalName,
          amount: Math.round(numMonto),
        });
      } else if (expProvMatches.length > 1) {
        errors.push({
          section: "GASTOS",
          row: r,
          field: "PROVEEDOR",
          message: `Fila ${r} (Gastos): El proveedor "${provStr}" es ambiguo (múltiples coincidencias).`,
        });
      } else if (normExpProv === "VARIOS") {
        willCreateVariosProvider = true;
        expenseRows.push({
          excelRow: r,
          categoryId: matchedCat.id,
          categoryName: matchedCat.name,
          providerId: null,
          providerName: "VARIOS",
          amount: Math.round(numMonto),
        });
      } else {
        errors.push({
          section: "GASTOS",
          row: r,
          field: "PROVEEDOR",
          message: `Fila ${r} (Gastos): El proveedor "${provStr}" no existe en el catálogo de Proveedores.`,
        });
      }
    }
  }

  if (willCreateVariosProvider) {
    warnings.push({
      section: "GASTOS",
      field: "PROVEEDOR",
      message:
        'El proveedor genérico "VARIOS" no existe aún en la base de datos y será creado automáticamente al confirmar.',
    });
  }

  const totalExpensesAmount = expenseRows.reduce((s, e) => s + e.amount, 0);

  // =========================================================================
  // 5. VENTAS
  // =========================================================================
  interface ParsedSaleRow {
    excelRow: number;
    dateYmd: string;
    invoiceNumber: string | null;
    client: CatalogClient;
    itemId: string;
    itemName: string;
    unit: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    unitCost: number;
  }

  const parsedSaleRows: ParsedSaleRow[] = [];

  if (sectionRows.VENTAS) {
    const ventasHeaderRow = sectionRows.VENTAS + 1;
    const ventasEnd = getSectionEndRow(sectionRows.VENTAS);

    // Detectar índices de columna dinámicamente según la fila de encabezados
    const headerRow = sheet.getRow(ventasHeaderRow);
    const colMap: Record<string, number> = {};
    for (let c = 1; c <= 10; c++) {
      const h = normalizeText(unwrapCellValue(headerRow.getCell(c).value));
      if (!h) continue;
      if (h === "FECHA") colMap.fecha = c;
      else if (h.includes("COMPROBANTE") || h.includes("FACTURA")) colMap.comprobante = c;
      else if (h === "CLIENTE") colMap.cliente = c;
      else if (h === "CLASIFICACION" || h === "ARTICULO" || h === "CATEGORIA")
        colMap.clasificacion = c;
      else if (h === "CANTIDAD" || h.startsWith("CANT")) colMap.cantidad = c;
      else if (h === "PRECIO" || h.startsWith("PRECIO")) colMap.precio = c;
      else if (h === "MONTO" || h === "TOTAL" || h === "SUBTOTAL") colMap.monto = c;
    }

    const cFecha = colMap.fecha ?? 1;
    const cComp = colMap.comprobante ?? 2;
    const cCliente = colMap.cliente ?? 3;
    const hasClasifCol = Boolean(colMap.clasificacion);
    const cClasif = colMap.clasificacion ?? 4;
    const cCant = colMap.cantidad ?? (hasClasifCol ? 5 : 4);
    const cPrecio = colMap.precio ?? (hasClasifCol ? 6 : 5);

    const meatStockEntries = Array.from(generatedStockMap.values()).filter((s) => s.isMeat);

    for (let r = ventasHeaderRow + 1; r <= ventasEnd; r++) {
      const row = sheet.getRow(r);
      const firstCellNorm = normalizeText(unwrapCellValue(row.getCell(1).value));
      if (firstCellNorm === "TOTAL" || firstCellNorm === "TOTALES") break;

      const rawFecha = unwrapCellValue(row.getCell(cFecha).value);
      const rawComp = unwrapCellValue(row.getCell(cComp).value);
      const rawCliente = unwrapCellValue(row.getCell(cCliente).value);
      const rawClasif = hasClasifCol ? unwrapCellValue(row.getCell(cClasif).value) : null;
      const rawCant = unwrapCellValue(row.getCell(cCant).value);
      const rawPrecio = unwrapCellValue(row.getCell(cPrecio).value);

      const numCant = parseExcelNumber(row.getCell(cCant).value);
      const numPrecio = parseExcelNumber(row.getCell(cPrecio).value);

      const isBlankSale =
        rawFecha === null &&
        rawComp === null &&
        rawCliente === null &&
        rawClasif === null &&
        (rawCant === null || numCant === 0) &&
        (rawPrecio === null || numPrecio === 0);

      if (isBlankSale) continue;

      if (generatedStockMap.size === 0) {
        errors.push({
          section: "VENTAS",
          row: r,
          message: `Fila ${r} (Ventas): No se pueden registrar ventas porque el lote no generó stock (falta DETALLE DE FAENA).`,
        });
        continue;
      }

      // Fecha de venta
      const saleDateYmd = parseExcelDateYmd(row.getCell(cFecha).value);
      if (!saleDateYmd) {
        errors.push({
          section: "VENTAS",
          row: r,
          field: "FECHA",
          message: `Fila ${r} (Ventas): Debe ingresar una FECHA válida.`,
        });
      } else {
        const periodErr = validateOpenPeriodForYmd(saleDateYmd, catalogs.lastClosure);
        if (periodErr) {
          errors.push({
            section: "VENTAS",
            row: r,
            field: "FECHA",
            message: `Fila ${r} (Ventas): ${periodErr}`,
          });
        }
        const minSaleDate = mode === "VENTA_EN_PIE" ? purchaseDateYmd : slaughterDateYmd || purchaseDateYmd;
        if (minSaleDate && saleDateYmd < minSaleDate) {
          errors.push({
            section: "VENTAS",
            row: r,
            field: "FECHA",
            message: `Fila ${r} (Ventas): La fecha de venta (${saleDateYmd}) no puede ser anterior a la ${mode === "VENTA_EN_PIE" ? "compra" : "faena"} (${minSaleDate}).`,
          });
        }
      }

      // Cliente
      const clienteStr = rawCliente !== null ? String(rawCliente).trim() : "";
      let matchedClient: CatalogClient | null = null;
      if (!clienteStr) {
        errors.push({
          section: "VENTAS",
          row: r,
          field: "CLIENTE",
          message: `Fila ${r} (Ventas): Falta indicar el CLIENTE.`,
        });
      } else {
        const normCli = normalizeText(clienteStr);
        const normCliRuc = normalizeRuc(clienteStr);
        const cliMatches = catalogs.clients.filter(
          (c) =>
            normalizeText(c.legalName) === normCli ||
            (c.tradeName && normalizeText(c.tradeName) === normCli) ||
            (c.ruc && normalizeRuc(c.ruc) === normCliRuc)
        );
        if (cliMatches.length === 1) {
          matchedClient = cliMatches[0];
        } else if (cliMatches.length > 1) {
          errors.push({
            section: "VENTAS",
            row: r,
            field: "CLIENTE",
            message: `Fila ${r} (Ventas): Existen múltiples clientes con el nombre "${clienteStr}".`,
          });
        } else {
          errors.push({
            section: "VENTAS",
            row: r,
            field: "CLIENTE",
            message: `Fila ${r} (Ventas): El cliente "${clienteStr}" no está registrado en el catálogo de Clientes.`,
          });
        }
      }

      // Clasificación / Artículo vendido
      const clasifStr = rawClasif !== null ? String(rawClasif).trim() : "";
      let resolvedStockEntry:
        | { itemId: string; itemName: string; unit: string; initialStock: number; unitCost: number; isMeat: boolean }
        | undefined;

      if (!clasifStr) {
        if (meatStockEntries.length === 1) {
          resolvedStockEntry = meatStockEntries[0];
        } else {
          errors.push({
            section: "VENTAS",
            row: r,
            field: "CLASIFICACION",
            message: `Fila ${r} (Ventas): Debe especificar la CLASIFICACION vendida porque el lote contiene múltiples categorías.`,
          });
        }
      } else {
        const normClasif = normalizeText(clasifStr);
        const isMenudAlias =
          normClasif === "MENUDENCIA" ||
          normClasif === "MENUDENCIAS" ||
          normClasif === "MENUDENCIA-LOTE" ||
          normClasif === "LOTE DE MENUDENCIAS";

        if (isMenudAlias) {
          const menId = existingMenudenciaItem?.id ?? VIRTUAL_MENUDENCIA_ITEM_ID;
          resolvedStockEntry = generatedStockMap.get(menId);
          if (!resolvedStockEntry) {
            errors.push({
              section: "VENTAS",
              row: r,
              field: "CLASIFICACION",
              message: `Fila ${r} (Ventas): Se intenta vender Menudencias, pero en DETALLE DE FAENA no se ingresaron menudencias para este lote.`,
            });
          }
        } else {
          const { item } = matchCatalogItem(clasifStr, catalogs.items, {
            allowMenudenciaAlias: true,
          });
          if (!item) {
            errors.push({
              section: "VENTAS",
              row: r,
              field: "CLASIFICACION",
              message: `Fila ${r} (Ventas): El artículo/clasificación "${clasifStr}" no existe en el sistema.`,
            });
          } else {
            resolvedStockEntry = generatedStockMap.get(item.id);
            if (!resolvedStockEntry) {
              errors.push({
                section: "VENTAS",
                row: r,
                field: "CLASIFICACION",
                message: `Fila ${r} (Ventas): El artículo "${item.name}" no tiene stock generado en este lote.`,
              });
            }
          }
        }
      }

      if (numCant === null || numCant <= 0) {
        errors.push({
          section: "VENTAS",
          row: r,
          field: "CANTIDAD",
          message: `Fila ${r} (Ventas): La CANTIDAD vendida debe ser mayor a 0.`,
        });
      }
      if (numPrecio === null || numPrecio <= 0) {
        errors.push({
          section: "VENTAS",
          row: r,
          field: "PRECIO",
          message: `Fila ${r} (Ventas): El PRECIO unitario debe ser mayor a 0.`,
        });
      }

      if (
        saleDateYmd &&
        matchedClient &&
        resolvedStockEntry &&
        numCant !== null &&
        numCant > 0 &&
        numPrecio !== null &&
        numPrecio > 0
      ) {
        const invoiceStr =
          rawComp !== null && String(rawComp).trim() !== ""
            ? String(rawComp).trim().toUpperCase()
            : null;

        parsedSaleRows.push({
          excelRow: r,
          dateYmd: saleDateYmd,
          invoiceNumber: invoiceStr,
          client: matchedClient,
          itemId: resolvedStockEntry.itemId,
          itemName: resolvedStockEntry.itemName,
          unit: resolvedStockEntry.unit,
          quantity: numCant,
          unitPrice: numPrecio,
          subtotal: Math.round(numCant * numPrecio),
          unitCost: resolvedStockEntry.unitCost,
        });
      }
    }
  }

  // Validar stock acumulado por artículo en el lote
  const soldByItem = new Map<string, number>();
  for (const sr of parsedSaleRows) {
    soldByItem.set(sr.itemId, (soldByItem.get(sr.itemId) || 0) + sr.quantity);
  }

  for (const [itemId, soldQty] of soldByItem.entries()) {
    const stockEntry = generatedStockMap.get(itemId);
    if (stockEntry && soldQty - stockEntry.initialStock > 0.01) {
      errors.push({
        section: "VENTAS",
        field: "CANTIDAD",
        message: `El total vendido de "${stockEntry.itemName}" (${soldQty.toLocaleString("es-PY")} ${stockEntry.unit}) supera el stock producido por el lote (${stockEntry.initialStock.toLocaleString("es-PY")} ${stockEntry.unit}).`,
      });
    }
  }

  // Agrupar ventas por (clientId + dateYmd + invoiceNumber) cuando tiene NRO COMPROBANTE
  const groupedSales: BatchImportPreview["sales"]["groupedSales"] = [];
  const saleGroupIndexByKey = new Map<string, number>();

  for (const sr of parsedSaleRows) {
    const groupKey = sr.invoiceNumber
      ? `${sr.client.id}__${sr.dateYmd}__${sr.invoiceNumber}`
      : `__SINGLE_ROW_${sr.excelRow}__`;

    let groupIdx = saleGroupIndexByKey.get(groupKey);
    if (groupIdx === undefined) {
      groupIdx = groupedSales.length;
      saleGroupIndexByKey.set(groupKey, groupIdx);
      groupedSales.push({
        dateYmd: sr.dateYmd,
        invoiceNumber: sr.invoiceNumber,
        clientId: sr.client.id,
        clientName: sr.client.legalName,
        paymentTermDays: sr.client.paymentTermDays || 0,
        isIvaRetainer: sr.client.isIvaRetainer,
        isRentRetainer: sr.client.isRentRetainer,
        grossAmount: 0,
        ivaRetention: 0,
        rentRetention: 0,
        netAmount: 0,
        items: [],
      });
    }

    const group = groupedSales[groupIdx];
    group.items.push({
      excelRow: sr.excelRow,
      itemId: sr.itemId,
      itemName: sr.itemName,
      unit: sr.unit,
      quantity: sr.quantity,
      unitPrice: sr.unitPrice,
      subtotal: sr.subtotal,
      unitCost: sr.unitCost,
    });
  }

  for (const g of groupedSales) {
    g.grossAmount = g.items.reduce((s, it) => s + it.subtotal, 0);
    g.ivaRetention = g.isIvaRetainer ? Math.round((g.grossAmount / 21) * 0.3) : 0;
    g.rentRetention = g.isRentRetainer
      ? Math.round((g.grossAmount - g.grossAmount / 21) * 0.004)
      : 0;
    g.netAmount = g.grossAmount - g.ivaRetention - g.rentRetention;
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      warnings,
      preview: null,
    };
  }

  // =========================================================================
  // 6. CONSTRUIR RESUMEN DE STOCK Y FINANCIERO
  // =========================================================================
  const stockSummary: BatchImportPreview["stockSummary"] = Array.from(
    generatedStockMap.values()
  ).map((st) => {
    const sold = soldByItem.get(st.itemId) || 0;
    const remaining = Math.max(0, Number((st.initialStock - sold).toFixed(2)));
    return {
      itemId: st.itemId,
      itemName: st.itemName,
      unit: st.unit,
      initialStock: st.initialStock,
      soldQuantity: sold,
      remainingStock: remaining,
      unitCost: st.unitCost,
      remainingValue: Math.round(remaining * st.unitCost),
    };
  });

  const totalMeatKgSold = parsedSaleRows
    .filter((r) => generatedStockMap.get(r.itemId)?.isMeat)
    .reduce((s, r) => s + r.quantity, 0);
  const totalMenudenciasSold = parsedSaleRows
    .filter((r) => !generatedStockMap.get(r.itemId)?.isMeat)
    .reduce((s, r) => s + r.quantity, 0);
  const totalGrossRevenue = groupedSales.reduce((s, g) => s + g.grossAmount, 0);
  const totalNetRevenue = groupedSales.reduce((s, g) => s + g.netAmount, 0);
  const totalCostOfGoodsSold = parsedSaleRows.reduce(
    (s, r) => s + r.quantity * r.unitCost,
    0
  );

  const remainingStockValue = stockSummary.reduce((s, st) => s + st.remainingValue, 0);
  const cashFlowDifference = totalGrossRevenue - totalPurchaseAmount - totalExpensesAmount;
  const realizedGrossProfit = Math.round(totalGrossRevenue - totalCostOfGoodsSold);
  const realizedNetProfit = Math.round(realizedGrossProfit - totalExpensesAmount);

  const preview: BatchImportPreview = {
    general: {
      purchaseDateYmd: purchaseDateYmd!,
      slaughterDateYmd,
      internalLot,
      mode,
      modeLabel,
      discountPercent,
      provider: resolvedProvider,
      slaughterhouse: resolvedSlaughterhouse,
    },
    purchase: {
      rows: purchaseRows,
      totalHeads: totalPurchaseHeads,
      totalGrossWeight,
      totalLiquidWeight,
      totalAmount: totalPurchaseAmount,
    },
    slaughter: {
      hasSlaughter,
      rows: slaughterRows,
      totalHeads: totalSlaughterHeads,
      totalCarcassWeight,
      overallYieldPercent,
      totalMenudencias,
      willCreateMenudenciaItem,
    },
    expenses: {
      dateYmd: expenseDateYmd,
      willCreateVariosProvider,
      rows: expenseRows,
      totalAmount: totalExpensesAmount,
    },
    sales: {
      groupedSales,
      totalRows: parsedSaleRows.length,
      totalMeatKgSold,
      totalMenudenciasSold,
      totalGrossRevenue,
      totalNetRevenue,
      totalCostOfGoodsSold: Math.round(totalCostOfGoodsSold),
    },
    stockSummary,
    financialSummary: {
      totalPurchase: totalPurchaseAmount,
      totalExpenses: totalExpensesAmount,
      totalSalesGross: totalGrossRevenue,
      cashFlowDifference,
      realizedGrossProfit,
      realizedNetProfit,
      remainingStockValue,
      utOverSalesPercent:
        totalGrossRevenue > 0 ? (cashFlowDifference / totalGrossRevenue) * 100 : null,
      utOverPurchasePercent:
        totalPurchaseAmount > 0 ? (cashFlowDifference / totalPurchaseAmount) * 100 : null,
    },
  };

  return {
    valid: true,
    errors: [],
    warnings,
    preview,
  };
}
