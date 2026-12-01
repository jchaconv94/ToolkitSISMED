/**
 * ICI en PDF, como el que descarga el SISMED (2026-12-01, pedido del usuario: «poder descargar
 * este reporte así como se descarga desde el SISMED, en PDF»). Es el reporte `rptformatoici_sa4`
 * del SISMED: A4 horizontal, el logo del Ministerio y el del SISMED, RED / MICRORED /
 * ESTABLECIMIENTO, «INFORME DE CONSUMO INTEGRADO · ICI - SISMED · mes», una fila por lote con las
 * columnas A–V y sus letras, «Nro. Recetas» bajo los consumos, el encabezado en cada página, las
 * firmas y el resumen valorizado al final, y «Fecha … · Pág. N / M» al pie.
 *
 * Sale del TFORMDET (`StockLot` con sus `moves`), el catálogo de productos (MPRODUCTO) y las
 * recetas (TFORMATO). Diferencias con el del SISMED, a propósito:
 * - la descripción completa, en dos líneas si no entra (el SISMED la corta: «ACIDO FOLICO +»);
 * - los movimientos que el PDF del SISMED no muestra (reingresos, distribución, transferencias,
 *   regularización…) aparecen en su propia columna **solo si algún lote los tiene**, para que el
 *   saldo cuadre a la vista (docs/ICI_SISMED.md §2: el SISMED no muestra el reingreso);
 * - el documento admite varias farmacias, una tras otra con su numeración, pero Revisión de guías
 *   baja **un PDF por farmacia** (pedido del usuario del 2026-12-01).
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { IciPrescriptions, IciProduct, StockLot } from "./guidesReview";
import minsaLogoUrl from "../assets/ici/minsa.jpg?url";
import sismedLogoUrl from "../assets/ici/sismed.jpg?url";

/** El ICI de una farmacia (o del establecimiento, si tiene una sola). */
export interface IciPdfSection {
  /** `CODIGO_PRE`: «06562» o «06502F02». */
  code: string;
  /** «P.S. LEDOY»: va como «[06562] P.S. LEDOY». */
  name: string;
  red: string;
  microred: string;
  lots: StockLot[];
  prescriptions?: IciPrescriptions;
}

export interface IciPdfInput {
  /** «Noviembre 2026». */
  monthLabel: string;
  generatedAt: Date;
  sections: IciPdfSection[];
  /** Descripción y unidad de cada producto (MPRODUCTO del SISMED). */
  product: (code: string) => IciProduct;
}

/* ------------------------------------------------------------------ Columnas */

type Group = "product" | "base" | "consumption" | "other" | "total" | "end";

export interface IciColumn {
  /** Campo del TFORMDET (en `moves`) o una columna propia. */
  key: string;
  head: string;
  /** Letra del SISMED (A–V); vacía en las que no tiene letra. */
  letter: string;
  group: Group;
  width: number;
  /** El 0 se escribe (saldo anterior, total, saldo final); en las demás va en blanco. */
  zero?: boolean;
}

const MOVE = (key: string, head: string, letter: string, group: Group, zero = false): IciColumn => ({ key, head, letter, group, width: 9.4, zero });

/** Columnas del PDF del SISMED, en su orden. */
const BASE_COLUMNS: IciColumn[] = [
  { key: "code", head: "CODIGO", letter: "A", group: "product", width: 9.5 },
  { key: "description", head: "DESCRIPCION", letter: "B", group: "product", width: 0 },
  { key: "unit", head: "UNIDAD\nCONSU\nMO", letter: "C", group: "product", width: 7.5 },
  { key: "price", head: "PRECIO\nOPERAC", letter: "D", group: "base", width: 10.5 },
  { key: "SALDO", head: "SALDO\nMES\nANTERIOR", letter: "E", group: "base", width: 11, zero: true },
  { key: "INGRE", head: "INGRE\nSOS", letter: "F", group: "base", width: 10 },
  MOVE("VENTA", "VENTAS", "G", "consumption"),
  MOVE("SIS", "SIS", "H", "consumption"),
  MOVE("INTERSAN", "INTERV.\nSANITAR.", "I", "consumption"),
  { ...MOVE("FAC_PERD", "F.PERDIDA\n(I. Zoonosis)", "J", "consumption"), width: 11.5 },
  { ...MOVE("DEFNAC", "DEFENSA\nNACIONAL", "K", "consumption"), width: 10.5 },
  MOVE("EXO", "EXONE\nRACION", "L", "consumption"),
  MOVE("SOAT", "SOAT", "M", "consumption"),
  MOVE("CREDHOSP", "CREDITO\nHOSP.", "N", "consumption"),
  MOVE("OTR_CONV", "OTROS\nCONVEN.", "O", "consumption"),
  MOVE("DEVOL", "DEVOLU\nCION", "P", "other"),
  MOVE("VENCIDO", "VENCI\nDOS", "Q", "other"),
  MOVE("MERMA", "MERMA", "R", "other"),
  MOVE("SAL_CONINS", "Consumo\nInstit.", "", "other"),
  MOVE("OTRAS_SAL", "OTR.\nSAL", "", "other"),
  { key: "TOTAL", head: "SALIDAS\nSUM(G..Q)", letter: "S", group: "total", width: 11, zero: true },
  { key: "stock", head: "SALDO FIN.\nDISPONIBLE\n(E+F)-R", letter: "T", group: "end", width: 12, zero: true },
  { key: "expiry", head: "FECHA DE\nEXPIRAC.\nMAS\nPROXIMA", letter: "U", group: "end", width: 11 },
  { key: "request", head: "REQUE-\nRIMIENTO\nMES\nSGTE.", letter: "V", group: "end", width: 10 },
];

/**
 * Movimientos que el PDF del SISMED no muestra: cada uno va en su columna, a continuación de la
 * que le corresponde, solo si algún lote lo tiene.
 */
const EXTRA_COLUMNS: Array<{ after: string; column: IciColumn }> = [
  { after: "INGRE", column: MOVE("REINGRE", "REINGRE\nSOS", "", "base") },
  { after: "REINGRE", column: MOVE("ING_REGULA", "AJUSTE\nINV. (+)", "", "base") },
  { after: "MERMA", column: MOVE("DISTRI", "DISTRI\nBUCION", "", "other") },
  { after: "DISTRI", column: MOVE("TRANSF", "TRANS\nFEREN.", "", "other") },
  { after: "TRANSF", column: MOVE("VENTAINST", "VENTA\nINST.", "", "other") },
  { after: "VENTAINST", column: MOVE("ESSALUD", "ESSALUD", "", "other") },
  { after: "ESSALUD", column: MOVE("DEV_VEN", "DEV.\nVENC.", "", "other") },
  { after: "DEV_VEN", column: MOVE("DEV_MERMA", "DEV.\nMERMA", "", "other") },
  { after: "DEV_MERMA", column: MOVE("SAL_REGULA", "REGULA.", "", "other") },
];

/** Las columnas de una farmacia: las del SISMED y las que sus lotes necesiten. */
export const iciColumns = (lots: StockLot[]): IciColumn[] => {
  const columns = [...BASE_COLUMNS];
  for (const { after, column } of EXTRA_COLUMNS) {
    if (!lots.some((l) => l.moves?.[column.key])) continue;
    // Después de la columna indicada o, si esa no está, de la que ella sigue (TRANSF va tras
    // DISTRI; sin DISTRI, tras MERMA).
    let anchor: string | undefined = after;
    while (anchor && !columns.some((c) => c.key === anchor)) anchor = EXTRA_COLUMNS.find((e) => e.column.key === anchor)?.after;
    columns.splice(columns.findIndex((c) => c.key === anchor) + 1, 0, column);
  }
  return columns;
};

/* ------------------------------------------------------------------ Valores */

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Cantidades como el SISMED: sin separador de miles, con decimales solo si los tiene. */
export const iciQuantity = (n: number) => String(round2(n));
/** Precio con dos decimales («0.14»); uno menor a un céntimo, con los que tenga («0.0035»). */
export const iciPrice = (n: number) => (n > 0 && n < 0.01 ? String(Math.round(n * 1e6) / 1e6) : n.toFixed(2));
/** «04/2029». */
export const iciExpiry = (iso: string) => (/^\d{4}-\d{2}/.test(iso) ? `${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);
/** «18,838.97», como el resumen valorizado del SISMED. */
export const iciMoney = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const byText = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" });

/** Las filas del ICI de una farmacia: un lote por fila, por descripción, código y lote. */
export const iciRows = (lots: StockLot[], product: (code: string) => IciProduct, columns = iciColumns(lots)): string[][] =>
  [...lots]
    .map((lot) => ({ lot, info: product(lot.product) }))
    .sort((a, b) => byText(a.info.description, b.info.description) || byText(a.lot.product, b.lot.product) || byText(a.lot.lot, b.lot.lot))
    .map(({ lot, info }) => columns.map((c) => {
      switch (c.key) {
        case "code": return lot.product;
        case "description": return info.description || lot.product;
        case "unit": return info.unit.slice(0, 4).toUpperCase();
        case "price": return iciPrice(lot.price);
        case "stock": return iciQuantity(lot.stock);
        case "expiry": return iciExpiry(lot.expiry);
        case "request": return "";
        default: {
          const value = lot.moves?.[c.key] ?? 0;
          return value || c.zero ? iciQuantity(value) : "";
        }
      }
    }));

/** Resumen valorizado del pie (cantidad × precio de cada lote), con las etiquetas del SISMED. */
export const ICI_TOTALS: ReadonlyArray<[string, string]> = [
  ["SALDO", "Saldo Ant."],
  ["INGRE", "Ingresos"],
  ["VENTA", "Ventas"],
  ["SIS", "S.I.S."],
  ["INTERSAN", "Intv.Sanit."],
  ["FAC_PERD", "Fac.Pérdida"],
  ["DEFNAC", "Def.Nac."],
  ["SAL_CONINS", "Consumo Inst."],
  ["EXO", "Exon."],
  ["SOAT", "SOAT"],
  ["CREDHOSP", "Cred. Hosp."],
  ["OTR_CONV", "Otr.Conv."],
  ["VENCIDO", "Vencim."],
  ["MERMA", "Merma"],
  ["OTRAS_SAL", "Otras Sal."],
  ["stock", "Stk Total"],
];

export const iciTotals = (lots: StockLot[]): Record<string, number> => {
  const totals: Record<string, number> = {};
  for (const [key] of ICI_TOTALS) {
    totals[key] = round2(lots.reduce((sum, l) => sum + (key === "stock" ? l.stock : l.moves?.[key] ?? 0) * l.price, 0));
  }
  return totals;
};

/* ------------------------------------------------------------------ PDF */

const PAGE = { width: 297, height: 210 };
const MARGIN = { left: 9, right: 5, top: 36, bottom: 14 };
const FOOTER_Y = 203;

const loadImage = async (url: string): Promise<Uint8Array | null> => {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
};

/** «01/12/2026 09:48AM», como el pie del SISMED. */
const stamp = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = d.getHours() % 12 || 12;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(hours)}:${pad(d.getMinutes())}${d.getHours() < 12 ? "AM" : "PM"}`;
};

type RunAutoTable = (doc: jsPDF, options: Record<string, unknown>) => void;
const runAutoTable: RunAutoTable = ((autoTable as unknown as { default?: RunAutoTable }).default ?? autoTable) as unknown as RunAutoTable;

export const buildIciPdf = async (input: IciPdfInput): Promise<jsPDF> => {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setProperties({ title: `ICI - SISMED · ${input.monthLabel}`, subject: input.sections.map((s) => `[${s.code}] ${s.name}`).join(", ") });
  // Helvetica, como el Arial del SISMED: lee las tildes y la Ñ (latín 1), que es lo que traen los
  // nombres del SISMED.
  const font = "helvetica";
  const [minsa, sismed] = await Promise.all([loadImage(minsaLogoUrl), loadImage(sismedLogoUrl)]);
  const when = stamp(input.generatedAt);
  /** Páginas de cada farmacia, para numerarlas por separado. */
  const ranges: Array<{ first: number; last: number }> = [];

  const header = (section: IciPdfSection) => {
    if (minsa) doc.addImage(minsa, "JPEG", MARGIN.left, 16.5, 40, 9.2);
    if (sismed) doc.addImage(sismed, "JPEG", 251, 5.5, 37, 14.6);
    // RED / MICRORED / ESTABLECIMIENTO
    const box = { x: 52, y: 16, label: 26, value: 104, row: 4.2 };
    doc.setDrawColor(0);
    doc.setLineWidth(0.15);
    doc.setFont(font, "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(0);
    [["RED", section.red], ["MICRORED", section.microred], ["ESTABLECIMIENTO", `[${section.code}] ${section.name}`]].forEach(([label, value], i) => {
      const y = box.y + i * box.row;
      doc.rect(box.x, y, box.label, box.row);
      doc.rect(box.x + box.label, y, box.value, box.row);
      doc.text(label, box.x + 1, y + 2.9);
      doc.text(doc.splitTextToSize(value.toUpperCase(), box.value - 2)[0] ?? "", box.x + box.label + 1, y + 2.9);
    });
    doc.setFont(font, "bold");
    doc.setFontSize(7);
    doc.text("INFORME DE CONSUMO INTEGRADO", 268.5, 22.3, { align: "center" });
    doc.text("ICI - SISMED", 268.5, 26.2, { align: "center" });
    doc.setFont(font, "normal");
    doc.rect(246, 28.2, 45, 4.8);
    doc.text(input.monthLabel, 268.5, 31.5, { align: "center" });
  };

  input.sections.forEach((section, index) => {
    if (index > 0) doc.addPage();
    const first = doc.getNumberOfPages();
    const columns = iciColumns(section.lots);
    const available = PAGE.width - MARGIN.left - MARGIN.right;
    const description = Math.max(26, available - columns.reduce((sum, c) => sum + c.width, 0));
    const widths = columns.map((c) => (c.key === "description" ? description : c.width));
    const at = (group: Group) => columns.filter((c) => c.group === group);
    const consumption = at("consumption");
    const other = at("other");
    const productCount = at("product").length;
    const firstConsumption = columns.findIndex((c) => c.group === "consumption");

    const head = [
      [
        { content: "PRODUCTO FARMACEUTICO", colSpan: productCount },
        ...at("base").map((c) => ({ content: c.head, rowSpan: 3 })),
        { content: "SALIDAS DE MEDICAMENTOS", colSpan: consumption.length + other.length + 1, styles: { fontStyle: "bold", fontSize: 5.6 } },
        ...at("end").map((c) => ({ content: c.head, rowSpan: 3 })),
      ],
      [
        ...at("product").map((c) => ({ content: c.head, rowSpan: 2 })),
        { content: "CONSUMOS", colSpan: consumption.length, styles: { fontStyle: "bold", fontSize: 5.6 } },
        { content: "OTRAS SALIDAS", colSpan: other.length, styles: { fontStyle: "bold", fontSize: 5.6 } },
        { content: "TOTAL", styles: { valign: "bottom" } },
      ],
      [...consumption, ...other, ...at("total")].map((c) => ({ content: c.head })),
      columns.map((c) => ({ content: c.letter, styles: { fontSize: 5.4, cellPadding: 0.3 } })),
      [
        { content: "Nro. Recetas", colSpan: firstConsumption, styles: { halign: "right", fontStyle: "bold", fontSize: 5.8, lineWidth: 0 } },
        ...consumption.map((c) => {
          const n = section.prescriptions?.[c.key as keyof IciPrescriptions];
          return { content: n ? iciQuantity(n) : "", styles: { fontSize: 5.6 } };
        }),
        { content: "", colSpan: columns.length - firstConsumption - consumption.length, styles: { lineWidth: 0 } },
      ],
    ];
    const rows = iciRows(section.lots, input.product, columns);

    runAutoTable(doc, {
      head,
      body: rows,
      startY: MARGIN.top,
      margin: MARGIN,
      theme: "grid",
      showHead: "everyPage",
      tableWidth: available,
      styles: { font, fontSize: 6.2, textColor: 15, lineColor: [140, 140, 140], lineWidth: 0.1, cellPadding: { top: 0.75, bottom: 0.75, left: 0.6, right: 0.6 }, valign: "middle", overflow: "linebreak", halign: "right" },
      headStyles: { font, fillColor: [255, 255, 255], textColor: 0, fontStyle: "normal", fontSize: 4.9, halign: "center", valign: "middle", lineColor: [0, 0, 0], lineWidth: 0.15, cellPadding: 0.45 },
      columnStyles: Object.fromEntries(widths.map((w, i) => [i, {
        cellWidth: w,
        halign: ["code", "description", "unit"].includes(columns[i].key) ? "left" : columns[i].key === "expiry" ? "center" : "right",
      }])),
      didDrawCell: (data: { section: string; column: { index: number }; row: { index: number }; cell: { x: number; y: number; height: number } }) => {
        // El número de fila a la izquierda de la tabla, como el SISMED.
        if (data.section !== "body" || data.column.index !== 0) return;
        doc.setFont(font, "normal");
        doc.setFontSize(5.2);
        doc.setTextColor(60);
        doc.text(String(data.row.index + 1), data.cell.x - 0.8, data.cell.y + data.cell.height / 2 + 0.9, { align: "right" });
      },
      didDrawPage: () => header(section),
    });

    // Firmas y resumen valorizado, en la última página (o en una nueva si no entran).
    let y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? MARGIN.top) + 12;
    if (y + 46 > FOOTER_Y - 2) {
      doc.addPage();
      header(section);
      y = MARGIN.top + 4;
    }
    doc.setDrawColor(0);
    doc.setLineWidth(0.2);
    doc.setFont(font, "bold");
    doc.setFontSize(5.8);
    doc.setTextColor(0);
    doc.line(MARGIN.left, y + 8, MARGIN.left + 85, y + 8);
    doc.text("FIRMA Y SELLO DEL JEFE O DIRECTOR DEL ESTABLECIMIENTO", MARGIN.left + 1, y + 10.6);
    doc.line(PAGE.width - MARGIN.right - 82, y + 8, PAGE.width - MARGIN.right, y + 8);
    doc.text("FIRMA Y SELLO DEL RESPONSABLE O JEFE DE FARMACIA", PAGE.width - MARGIN.right, y + 10.6, { align: "right" });

    const totals = iciTotals(section.lots);
    const cell = { w: 26, h: 10 };
    const x0 = (PAGE.width - cell.w * 8) / 2 - 2;
    const top = y + 17;
    doc.setLineWidth(0.15);
    ICI_TOTALS.forEach(([key, label], i) => {
      const row = Math.floor(i / 8);
      const x = x0 + (i % 8) * cell.w;
      const cy = top + row * cell.h;
      doc.rect(x, cy, cell.w, cell.h);
      const last = key === "stock";
      doc.setFont(font, last ? "bold" : "normal");
      doc.setFontSize(last ? 7.4 : 6.4);
      doc.text(label, x + cell.w - 1.2, cy + 3.6, { align: "right" });
      doc.text(iciMoney(totals[key]), x + cell.w - 1.2, cy + 7.6, { align: "right" });
    });
    ranges.push({ first, last: doc.getNumberOfPages() });
  });

  // Pie de cada página: fecha y «Pág. N / M» de su farmacia.
  for (const { first, last } of ranges) {
    for (let page = first; page <= last; page++) {
      doc.setPage(page);
      doc.setDrawColor(0);
      doc.setLineWidth(0.2);
      doc.line(MARGIN.left - 3, FOOTER_Y, PAGE.width - MARGIN.right, FOOTER_Y);
      doc.setFont(font, "bold");
      doc.setFontSize(6);
      doc.setTextColor(0);
      doc.text(`Fecha    ${when}`, MARGIN.left - 2, FOOTER_Y + 3.6);
      doc.setFont(font, "normal");
      doc.text(`Pág. ${page - first + 1} / ${last - first + 1}`, PAGE.width - MARGIN.right, FOOTER_Y + 3.6, { align: "right" });
    }
  }
  return doc;
};

/** «ICI_2026-11_06562_P_S_Ledoy.pdf», sin tildes. */
export const iciPdfFileName = (month: string, site: string) => {
  const clean = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `ICI_${month.slice(0, 4)}-${month.slice(4, 6)}_${clean(site)}.pdf`;
};
