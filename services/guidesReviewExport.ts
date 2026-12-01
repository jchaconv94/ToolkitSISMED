/**
 * Excel de Revisión de guías, todo en un solo archivo (2026-12-01, pedido del usuario: «unir eso
 * y en un solo archivo descargar todos esos reportes»):
 * - **Resumen** por establecimiento (la hoja CONTROL del Excel del usuario, con sus columnas),
 *   **Detalle** por producto y **Lotes**;
 * - **Guías del almacén**: las guías de salida del mes detalladas por lote, como el «Reporte de
 *   Guías» del Toolkit de escritorio, con su referencia, su valor y el estado en el ICI;
 * - **Guías valorizadas**: una fila por guía, primero SISMED, luego Estrategia y Transferencias,
 *   con el total de cada una y el general;
 * - **Stock consolidado** y **Stock detallado**: el saldo del ICI del mes por producto y el ICI de
 *   cada lote (si se pudo leer el ICI del mes).
 * Con `only`, solo un establecimiento (el botón de su ventana).
 */
import ExcelJS from "exceljs";
import { addTableSheet, excelDate } from "./excelCells";
import { GUIDE_STATE_LABEL, GUIDE_STATE_ORDER, ICI_MOVES, OTHER_REFERENCES, REFERENCE_GROUPS, guideStateOf, guideSummaries, referenceGroup, stockByProduct, type GuideLine, type GuideSummary, type ReviewLot, type ReviewSite, type StockLot } from "./guidesReview";
import { noteKey, type ReviewNotes } from "./guidesReviewNotes";
import { formatNumber } from "./numberFormat";

export interface GuidesReviewExportSite {
  site: ReviewSite;
  name: string;
  microred: string;
}

export interface GuidesReviewExportInput {
  warehouseName: string;
  warehouseCode: string;
  /** «Septiembre 2026». */
  monthLabel: string;
  generatedAt: Date;
  sites: GuidesReviewExportSite[];
  /** Líneas de las guías del mes (de los establecimientos revisados). */
  lines: GuideLine[];
  productName: (code: string) => string;
  /** Un solo establecimiento, por su código de destino. */
  only?: string;
  /** Observaciones por `destino|producto` (las de este equipo). */
  notes?: ReviewNotes;
  /**
   * Lotes del ICI del mes de cada establecimiento (`null`: no tiene ICI del mes), para las hojas
   * de stock. Sin esto (no se pudo leer el ICI del mes), el Excel va sin ellas.
   */
  stock?: (site: ReviewSite) => StockLot[] | null;
  /** Nombre de una farmacia o puesto por su código (`06502F02`), si está en el registro. */
  pharmacyName?: (code: string) => string;
}

const dateOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return excelDate(new Date(y, m - 1, d));
};

export const siteCode = (site: ReviewSite) => site.iciCode ?? site.destination;

/** «2027896: 50», «2027896: salió 50, ingresó 51» o «2062965: sin guía, ingresó 10». */
const lotsText = (lots: ReviewLot[], noIci: boolean) =>
  lots.map((l) => {
    const q = (n: number) => formatNumber(n, 3);
    const text = noIci || l.sent === l.received ? q(l.sent) : l.sent ? `salió ${q(l.sent)}, ingresó ${q(l.received)}` : `sin guía, ingresó ${q(l.received)}`;
    return `${l.lot || "Sin lote"}: ${text}`;
  }).join("; ");

/**
 * «- PRODUCTO: cantidad; - …», como «Detalle faltante» (lo que falta ingresar) y «Detalle no
 * ingresado» (lo que salió y no ingresó) de la hoja CONTROL.
 */
export const missingDetail = (site: ReviewSite, productName: (code: string) => string, kind: "short" | "notReceived") =>
  site.iciCode
    ? site.rows.filter((r) => r.state === kind).map((r) => `- ${productName(r.product)}: ${formatNumber(Math.round((r.sent - r.received) * 1000) / 1000, 3)}`).join("; ")
    : "";

export const siteReview = (site: ReviewSite) => (!site.iciCode ? "Sin ICI del mes" : site.differences ? "Con diferencias" : "Todo ingresó");

export const buildGuidesReviewWorkbook = (input: GuidesReviewExportInput): ExcelJS.Workbook => {
  const workbook = new ExcelJS.Workbook();
  workbook.created = input.generatedAt;
  workbook.title = `Revisión de guías y stock de ${input.monthLabel.toLowerCase()}`;
  workbook.subject = `${input.warehouseName} (${input.warehouseCode})`;
  const sites = input.only ? input.sites.filter((s) => s.site.destination === input.only) : input.sites;
  const names = new Map(sites.map((s) => [s.site.destination, s]));
  const when = input.generatedAt.toLocaleString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const scope = input.only && sites[0] ? `${sites[0].name} (${siteCode(sites[0].site)})` : `${sites.length} establecimientos`;
  const notes = input.notes ?? {};
  const subtitle = `${input.warehouseName} (${input.warehouseCode}) · ${input.monthLabel} · ${scope} · por producto · generado el ${when}`;

  addTableSheet(workbook, "Resumen", "Revisión de guías del almacén", subtitle, [
    { header: "Microred", width: 18 },
    { header: "Código", width: 11, center: true },
    { header: "Establecimiento", width: 34 },
    { header: "Nº guías", width: 8, center: true },
    { header: "Salida med", width: 9, center: true },
    { header: "Ingreso med", width: 9, center: true },
    // Los estados con los nombres y en el orden de la pantalla.
    ...GUIDE_STATE_ORDER.map((state) => ({ header: GUIDE_STATE_LABEL[state], width: 10, center: true })),
    { header: "Revisión", width: 16, center: true },
    { header: "Detalle faltante", width: 40 },
    { header: "Detalle no ingresado", width: 40 },
    { header: "Observados", width: 11, center: true },
  ], sites.map(({ site, name, microred }) => {
    const ici = Boolean(site.iciCode);
    return [
      microred || "",
      siteCode(site),
      name,
      site.guides.length,
      site.sentProducts,
      ici ? site.receivedProducts : null,
      ...GUIDE_STATE_ORDER.map((state) => (ici ? site.counts[state] : null)),
      siteReview(site),
      missingDetail(site, input.productName, "short"),
      missingDetail(site, input.productName, "notReceived"),
      site.rows.filter((r) => notes[noteKey(site.destination, r.product)]).length,
    ];
  }));

  addTableSheet(workbook, "Detalle", "Por producto", subtitle, [
    { header: "Código EESS", width: 11, center: true },
    { header: "Establecimiento", width: 30 },
    { header: "Código producto", width: 11, center: true },
    { header: "Producto", width: 46 },
    { header: "Salió", width: 10, quantity: true, center: true },
    { header: "Ingresó", width: 10, quantity: true, center: true },
    { header: "Diferencia", width: 10, quantity: true, center: true },
    { header: "Estado", width: 16, center: true },
    { header: "Lotes", width: 40 },
    { header: "Guías del mes", width: 18, center: true },
    { header: "Guía anterior", width: 12, center: true },
    { header: "Fecha guía anterior", width: 12, numFmt: "dd/mm/yyyy", center: true },
    { header: "Observación", width: 36 },
  ], sites.flatMap(({ site, name }) => site.rows.map((row) => [
    siteCode(site),
    name,
    row.product,
    input.productName(row.product),
    row.sent,
    site.iciCode ? row.received : null,
    site.iciCode ? Math.round((row.received - row.sent) * 1000) / 1000 : null,
    site.iciCode ? GUIDE_STATE_LABEL[row.state] : "Sin ICI del mes",
    lotsText(row.lots, !site.iciCode),
    row.guides.join(", "),
    row.previous?.guide ?? "",
    row.previous ? dateOf(row.previous.date) : null,
    notes[noteKey(site.destination, row.product)] ?? "",
  ])));

  addTableSheet(workbook, "Lotes", "Por producto y lote", subtitle, [
    { header: "Código EESS", width: 11, center: true },
    { header: "Establecimiento", width: 30 },
    { header: "Código producto", width: 11, center: true },
    { header: "Producto", width: 46 },
    { header: "Lote", width: 16, center: true },
    { header: "Salió", width: 10, quantity: true, center: true },
    { header: "Ingresó", width: 10, quantity: true, center: true },
    { header: "Diferencia", width: 10, quantity: true, center: true },
    { header: "Estado del lote", width: 16, center: true },
    { header: "Estado del producto", width: 18, center: true },
  ], sites.flatMap(({ site, name }) => site.rows.flatMap((row) => row.lots.map((lot) => [
    siteCode(site),
    name,
    row.product,
    input.productName(row.product),
    lot.lot,
    lot.sent,
    site.iciCode ? lot.received : null,
    site.iciCode ? Math.round((lot.received - lot.sent) * 1000) / 1000 : null,
    site.iciCode ? GUIDE_STATE_LABEL[guideStateOf(lot.sent, lot.received)] : "Sin ICI del mes",
    site.iciCode ? GUIDE_STATE_LABEL[row.state] : "Sin ICI del mes",
  ]))));

  // Guías del almacén detalladas por lote: las columnas del «Reporte de Guías» del Toolkit de
  // escritorio, más el valor de cada línea y cómo ingresó el producto en el ICI.
  const lines = input.lines.filter((l) => names.has(l.destination));
  const stateOf = new Map(sites.map(({ site }) => [site.destination, new Map(site.rows.map((r) => [r.product, r.state]))]));
  addTableSheet(workbook, "Guías del almacén", "Guías de salida del almacén, detallado por lotes", subtitle, [
    { header: "Fecha registro", width: 12, numFmt: "dd/mm/yyyy", center: true },
    { header: "Guía", width: 11, center: true },
    { header: "Código EESS", width: 11, center: true },
    { header: "Establecimiento", width: 30 },
    { header: "Código producto", width: 11, center: true },
    { header: "Medicamento", width: 46 },
    { header: "Lote", width: 16, center: true },
    { header: "Cantidad", width: 10, quantity: true, center: true },
    { header: "Valor (S/)", width: 12, numFmt: "#,##0.00", center: true },
    { header: "Referencia", width: 30 },
    { header: "Concepto", width: 9, center: true },
    { header: "Estado en el ICI", width: 16, center: true },
  ], lines.map((l) => {
    const { site, name } = names.get(l.destination)!;
    const state = stateOf.get(l.destination)?.get(l.product);
    return [
      dateOf(l.date),
      l.guide,
      l.destination,
      name,
      l.product,
      input.productName(l.product),
      l.lot,
      l.quantity,
      l.total ?? "",
      l.reference ?? "",
      l.concept,
      site.iciCode && state ? GUIDE_STATE_LABEL[state] : "Sin ICI del mes",
    ];
  }));

  const single = sites.length === 1;
  addValuedGuidesSheet(workbook, input.monthLabel, sites.map(({ site, name }) => ({
    code: site.destination,
    name,
    guides: guideSummaries(lines.filter((l) => l.destination === site.destination)),
  })), single);

  if (input.stock) {
    const withStock = sites.flatMap(({ site, name, microred }) => {
      const lots = input.stock!(site);
      return lots ? [{ code: site.destination, name, microred, lots }] : [];
    });
    if (withStock.length) addStockSheets(workbook, withStock, input, single);
  }
  return workbook;
};

/**
 * Reporte de guías de salida de un establecimiento (2026-11-06, pedido del usuario), como el
 * «Reporte de Guías» del Toolkit de escritorio (`toolskit/guia_report.py`), con las guías vigentes
 * del mes que muestra la ventana del establecimiento:
 * - **detallado por lotes** (`lines`): FECHA REGISTRO, GUIA, COD EESS, EESS, COD MED, MEDICAMENTO,
 *   LOTE, CANTIDAD, MOVREFE;
 * - **por guía** (`guides`): FECHA REGISTRO, GUIA, COD EESS, EESS, TOTAL, MOVREFE.
 */
export interface GuideReportInput {
  warehouseName: string;
  warehouseCode: string;
  monthLabel: string;
  generatedAt: Date;
  siteCode: string;
  siteName: string;
  lines: GuideLine[];
  /** Con las guías, el reporte va por guía en vez de detallado por lotes. */
  guides?: GuideSummary[];
  productName: (code: string) => string;
}

export const buildGuideReportWorkbook = (input: GuideReportInput): ExcelJS.Workbook => {
  const workbook = new ExcelJS.Workbook();
  workbook.created = input.generatedAt;
  const when = input.generatedAt.toLocaleString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const count = input.guides ? input.guides.length : new Set(input.lines.map((l) => l.guide)).size;
  const how = input.guides ? "por guía" : "detallado por lotes";
  const subtitle = `${input.warehouseName} (${input.warehouseCode}) · ${input.monthLabel} · ${count} ${count === 1 ? "guía vigente" : "guías vigentes"}, ${how} · generado el ${when}`;
  const title = `Guías de salida · ${input.siteName}`;
  if (input.guides) {
    addTableSheet(workbook, "Guías de salida", title, subtitle, [
      { header: "Fecha registro", width: 12, numFmt: "dd/mm/yyyy", center: true },
      { header: "Guía", width: 11, center: true },
      { header: "Código EESS", width: 11, center: true },
      { header: "Establecimiento", width: 30 },
      { header: "Productos", width: 10, quantity: true, center: true },
      { header: "Total (S/)", width: 13, numFmt: "#,##0.00", center: true },
      { header: "Referencia", width: 34 },
    ], input.guides.map((g) => [dateOf(g.date), g.guide, input.siteCode, input.siteName, g.products, g.total ?? "", g.reference]));
    return workbook;
  }
  addTableSheet(workbook, "Guías de salida", title, subtitle, [
    { header: "Fecha registro", width: 12, numFmt: "dd/mm/yyyy", center: true },
    { header: "Guía", width: 11, center: true },
    { header: "Código EESS", width: 11, center: true },
    { header: "Establecimiento", width: 30 },
    { header: "Código producto", width: 11, center: true },
    { header: "Medicamento", width: 50 },
    { header: "Lote", width: 16, center: true },
    { header: "Cantidad", width: 10, quantity: true, center: true },
    { header: "Referencia", width: 34 },
  ], input.lines.map((l) => [
    dateOf(l.date),
    l.guide,
    l.destination,
    input.siteName,
    l.product,
    input.productName(l.product),
    l.lot,
    l.quantity,
    l.reference ?? "",
  ]));
  return workbook;
};

/**
 * Stock de los establecimientos (2026-12-01, pedido del usuario): el saldo final que cada uno
 * declaró en su ICI del mes (`STOCK_FIN` del TFORMDET del SISMED del ICI).
 * - **Stock consolidado**: una fila por producto (código SISMED, descripción y stock, la suma de sus
 *   lotes y farmacias).
 * - **Stock detallado**: el ICI de cada lote (TFORMDET): farmacia, lote, vencimiento, registro
 *   sanitario, tipo de suministro, financiamiento, precio, saldo del mes anterior, ingresos,
 *   reingresos, cada salida, total y saldo final, para ver por dónde entró y salió cada lote.
 * Las dos van sin título: la tabla empieza en la fila 1 (pedido del usuario). Con un solo
 * establecimiento no llevan sus columnas; con todos, sí. Los que no tienen ICI del mes no salen
 * aquí: el Resumen los marca.
 */
interface StockSite {
  code: string;
  name: string;
  microred: string;
  lots: StockLot[];
}

const byText = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" });

const addStockSheets = (workbook: ExcelJS.Workbook, sites: StockSite[], input: GuidesReviewExportInput, single: boolean) => {
  // Sin título ni subtítulo: la tabla desde la fila 1 (pedido del usuario del 2026-12-01).
  const bare = { bare: true };
  const siteColumns = single ? [] : [
    { header: "Código EESS", width: 11, center: true },
    { header: "Establecimiento", width: 30 },
    { header: "Microred", width: 22 },
  ];
  const siteValues = (s: StockSite) => (single ? [] : [s.code, s.name, s.microred]);
  const name = (code: string) => input.productName(code) || code;

  addTableSheet(workbook, "Stock consolidado", "", "", [
    ...siteColumns,
    { header: "Código SISMED", width: 12, center: true },
    { header: "Descripción", width: 56 },
    { header: "Stock actual", width: 13, quantity: true, center: true },
  ], sites.flatMap((s) => stockByProduct(s.lots)
    .sort((a, b) => byText(name(a.product), name(b.product)))
    .map((r) => [...siteValues(s), r.product, name(r.product), r.stock])), bare);

  // El ICI de cada lote (TFORMDET), para ver por dónde entró y salió cada uno.
  const lots = sites.flatMap((s) => s.lots);
  const pharmacies = new Set(lots.map((l) => l.pharmacy));
  const pharmacyColumns = single && pharmacies.size <= 1 ? [] : [
    { header: "Cód. farmacia", width: 12, center: true },
    { header: "Farmacia", width: 26 },
  ];
  const moves = ICI_MOVES.filter((m) => m.always || lots.some((l) => l.moves?.[m.field]));
  addTableSheet(workbook, "Stock detallado", "", "", [
    ...siteColumns,
    ...pharmacyColumns,
    { header: "Código SISMED", width: 12, center: true },
    { header: "Descripción", width: 46 },
    { header: "Lote", width: 16, center: true },
    { header: "Vencimiento", width: 12, numFmt: "dd/mm/yyyy", center: true },
    { header: "Reg. sanitario", width: 15, center: true },
    { header: "Tip. sum.", width: 9, center: true },
    { header: "F. finan.", width: 9, center: true },
    { header: "Precio (S/)", width: 11, numFmt: "#,##0.00", center: true },
    ...moves.map((m) => ({ header: m.label, width: Math.max(10, Math.min(14, m.label.length + 2)), quantity: true, center: true })),
    { header: "Saldo fin. disponible", width: 13, quantity: true, center: true },
  ], sites.flatMap((s) => [...s.lots]
    // Por farmacia y producto, y sus lotes del que vence primero (los sin vencimiento al final).
    .sort((a, b) => byText(a.pharmacy, b.pharmacy) || byText(name(a.product), name(b.product)) || byText(a.expiry || "9999", b.expiry || "9999") || byText(a.lot, b.lot))
    .map((l) => [
      ...siteValues(s),
      ...(pharmacyColumns.length ? [l.pharmacy, input.pharmacyName?.(l.pharmacy) ?? ""] : []),
      l.product,
      name(l.product),
      l.lot,
      /^\d{4}-\d{2}-\d{2}$/.test(l.expiry) ? dateOf(l.expiry) : l.expiry,
      l.regSan,
      l.supply,
      l.funding,
      l.price || "",
      ...moves.map((m) => l.moves?.[m.field] ?? 0),
      l.stock,
    ])), bare);
};

const GROUP_LABEL: Record<string, string> = { SISMED: "SISMED", ESTRATEGIA: "Estrategia", TRANSFERENCIAS: "Transferencias", [OTHER_REFERENCES]: "Otras referencias" };

/**
 * «Guías valorizadas» (2026-12-01, pedido del usuario): una fila por guía de salida del mes, por
 * grupo (SISMED, Estrategia, Transferencias, otras), y abajo el total de cada grupo y el general.
 * Los grupos sin guías no salen.
 */
const addValuedGuidesSheet = (workbook: ExcelJS.Workbook, monthLabel: string, sites: Array<{ code: string; name: string; guides: GuideSummary[] }>, single: boolean) => {
  const order = [...REFERENCE_GROUPS, OTHER_REFERENCES] as string[];
  const rows = sites.flatMap((site) => site.guides.map((guide) => ({ site, guide, group: referenceGroup(guide.reference) })))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || byText(a.site.name, b.site.name) || byText(a.guide.date, b.guide.date) || byText(a.guide.guide, b.guide.guide));
  const siteColumns = single ? [] : [
    { header: "Código EESS", width: 11, center: true },
    { header: "Establecimiento", width: 30 },
  ];
  const columns = [
    { header: "Tipo", width: 16 },
    ...siteColumns,
    { header: "Mes emitido", width: 15, center: true },
    { header: "Fecha", width: 12, numFmt: "dd/mm/yyyy", center: true },
    { header: "N° de guía", width: 12, center: true },
    { header: "Referencia", width: 34 },
    { header: "Productos", width: 10, quantity: true, center: true },
    { header: "Monto (S/)", width: 14, numFmt: "#,##0.00", center: true },
  ];
  const sheet = addTableSheet(workbook, "Guías valorizadas", "", "", columns, rows.map(({ site, guide, group }) => [
    GROUP_LABEL[group],
    ...(single ? [] : [site.code, site.name]),
    monthLabel,
    /^\d{4}-\d{2}-\d{2}$/.test(guide.date) ? dateOf(guide.date) : guide.date,
    guide.guide,
    guide.reference,
    guide.products,
    guide.total ?? "",
  ]), { bare: true });
  if (!rows.length) return;
  // Totales debajo de la tabla: la etiqueta en la columna anterior al monto.
  const amountColumn = columns.length;
  const total = (list: typeof rows) => Math.round(list.reduce((sum, r) => sum + (r.guide.total ?? 0), 0) * 100) / 100;
  const totals = order.filter((group) => rows.some((r) => r.group === group)).map((group) => {
    const list = rows.filter((r) => r.group === group);
    return [`Total ${GROUP_LABEL[group]} (${list.length} ${list.length === 1 ? "guía" : "guías"})`, total(list)] as const;
  });
  sheet.addRow([]);
  [...totals, [`Total general (${rows.length} ${rows.length === 1 ? "guía" : "guías"})`, total(rows)] as const].forEach(([label, value], index, all) => {
    const row = sheet.addRow([]);
    const labelCell = row.getCell(amountColumn - 1);
    const valueCell = row.getCell(amountColumn);
    labelCell.value = label;
    valueCell.value = value;
    valueCell.numFmt = "#,##0.00";
    const strong = index === all.length - 1;
    labelCell.font = { bold: true };
    valueCell.font = { bold: true };
    labelCell.alignment = { horizontal: "right", vertical: "middle" };
    valueCell.alignment = { horizontal: "center", vertical: "middle" };
    if (strong) {
      labelCell.border = { top: { style: "thin" } };
      valueCell.border = { top: { style: "thin" } };
    }
  });
  if (rows.some((r) => r.guide.total === null)) {
    sheet.addRow([]).getCell(1).value = "Algunas guías no traen su valor: vuelva a leer el SISMED del almacén.";
  }
};

/** «Guias_salida_030S05_2026-10_06517_P_S_Panama.xlsx» (por guía) o «Guias_salida_lotes_…» (detallado). */
export const guideReportFileName = (warehouseCode: string, month: string, site: string, detailed = true) =>
  guidesReviewFileName(warehouseCode, month, site).replace(/^Revision_guias_/, detailed ? "Guias_salida_lotes_" : "Guias_salida_");

/** «Revision_guias_030S05_2026-09.xlsx» o con el establecimiento, sin tildes. */
export const guidesReviewFileName = (warehouseCode: string, month: string, site?: string) => {
  const clean = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `Revision_guias_${clean(warehouseCode) || "almacen"}_${month.slice(0, 4)}-${month.slice(4, 6)}${site ? `_${clean(site)}` : ""}.xlsx`;
};
