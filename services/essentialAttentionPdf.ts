import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { ensurePdfUnicodeFont } from "./pdfUnicodeFont";
import { formatNumber } from "./numberFormat";
import { STATUS_LABEL } from "./availabilityExport";
import type { AttentionRow } from "./essentialAttention";
import { StockStatus } from "../types";

type Rgb = [number, number, number];
/** Los colores de la situación en el sistema (`STATUS_CHIP` de Disponibilidad), un tono más fuerte para el papel. */
const STATUS_FILL: Record<StockStatus, { fill: Rgb; text: Rgb }> = {
  [StockStatus.DESABASTECIDO]: { fill: [254, 226, 226], text: [185, 28, 28] },
  [StockStatus.SUBSTOCK]: { fill: [254, 243, 199], text: [180, 83, 9] },
  [StockStatus.NORMOSTOCK]: { fill: [209, 250, 229], text: [4, 120, 87] },
  [StockStatus.SOBRESTOCK]: { fill: [219, 234, 254], text: [29, 78, 216] },
  [StockStatus.SIN_ROTACION]: { fill: [226, 232, 240], text: [71, 85, 105] },
};
/** Un mes con consumo (pedido del usuario: que se distingan de un vistazo los meses que consumió). */
const CONSUMED_FILL: Rgb = [204, 251, 241];
/** La columna Stock entera, para que no se confunda con los consumos. */
const STOCK_FILL: Rgb = [226, 232, 240];

/**
 * Hoja de atención de medicamentos esenciales de un establecimiento (2026-12-04), lo que antes
 * imprimía la macro «filtrar» del libro del usuario: los esenciales que le faltan y aún no se le
 * atendieron, con la cantidad a atender. Varios establecimientos van en un solo PDF, uno por
 * página, para imprimirlos de una vez.
 */
export interface AttentionPdfSection {
  code: string;
  name: string;
  microred: string;
  /** Lo que falta atender, con la cantidad sugerida (la decide el digitador). */
  rows: Array<{ row: Pick<AttentionRow, "item" | "need" | "warehouseStock">; quantity: number; /** Meses que cubre lo que necesita (6, o 3 si el consumo es esporádico). */ cover?: number }>;
}

export interface AttentionPdfInput {
  sections: AttentionPdfSection[];
  /** «UNGET Bellavista». */
  unit: string;
  /** «noviembre 2026». */
  cutLabel: string;
  /** «01/12/2026». */
  attendedFrom: string;
  /** Almacén del que salen las guías y el stock («030S05 · Almacén Bellavista»). */
  warehouse: string;
  /** Nombre corto de cada mes de consumo («Dic25»), en el orden de `item.consumption`. */
  months: string[];
  generatedAt: Date;
}

type RunAutoTable = (doc: jsPDF, options: Record<string, unknown>) => void;
const runAutoTable: RunAutoTable = ((autoTable as unknown as { default?: RunAutoTable }).default ?? autoTable) as unknown as RunAutoTable;

const dec = (v: number) => (Number.isFinite(v) ? (Math.floor(v * 10) / 10).toFixed(1).replace(".", ",") : "—");
const pad = (n: number) => String(n).padStart(2, "0");
const when = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const buildAttentionPdf = async (input: AttentionPdfInput): Promise<jsPDF> => {
  // Horizontal: los 12 meses de consumo van en la hoja, como en el libro (pedido del usuario del
  // 2026-12-04: «con eso trabajamos para saber qué mes ha consumido»).
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const font = await ensurePdfUnicodeFont(doc);
  doc.setProperties({ title: "Atención de medicamentos esenciales", subject: input.sections.map((s) => `[${s.code}] ${s.name}`).join(", ") });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const m = input.months.length;
  // La situación en una sola línea (pedido del usuario del 2026-12-04: «Desabastecido» se partía en
  // dos): el ancho de la columna sale del texto más largo, en negrita y al tamaño de la tabla.
  doc.setFont(font, "bold");
  doc.setFontSize(6.8);
  const statusWidth = Math.ceil(Math.max(...Object.values(STATUS_LABEL).map((l) => doc.getTextWidth(String(l)))) + 2 * 1.1 + 1);
  input.sections.forEach((section, index) => {
    if (index) doc.addPage();
    const firstPage = doc.getNumberOfPages();
    doc.setFont(font, "bold");
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text("Atención de medicamentos esenciales", 14, 16);
    doc.setFontSize(11);
    doc.text(`[${section.code}] ${section.name}`, 14, 23);
    doc.setFont(font, "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const lines = [
      [input.unit, section.microred && (/^micro\s*red/i.test(section.microred) ? section.microred : `Microred ${section.microred}`)].filter(Boolean).join(" · "),
      `Disponibilidad al corte de ${input.cutLabel} · sin lo atendido por el almacén desde el ${input.attendedFrom}`,
      `Almacén: ${input.warehouse}`,
    ];
    lines.forEach((l, i) => doc.text(l, 14, 29 + i * 4.3));
    runAutoTable(doc, {
      startY: 29 + lines.length * 4.3 + 2,
      margin: { left: 10, right: 10, bottom: 14 },
      head: [["N°", "Código", "Producto", ...input.months, "Stock", "CPA", "Meses", "Situación", "Necesita", "Meses a cubrir", "Stock almacén", "Sugerido"]],
      body: section.rows.map(({ row, quantity, cover }, i) => [
        i + 1,
        row.item.medCode,
        row.item.description,
        ...input.months.map((_, k) => formatNumber(row.item.consumption[k] ?? 0)),
        formatNumber(row.item.stock),
        dec(row.item.cpa),
        dec(row.item.months),
        STATUS_LABEL[row.item.status] ?? row.item.status,
        formatNumber(row.need),
        cover ? String(cover) : "",
        formatNumber(row.warehouseStock),
        formatNumber(quantity),
      ]),
      foot: [["", "", `${section.rows.length} ${section.rows.length === 1 ? "producto" : "productos"}`, ...input.months.map(() => ""), "", "", "", "", "", "", "", ""]],
      showFoot: "lastPage",
      theme: "grid",
      styles: { font, fontSize: 6.8, cellPadding: 1.1, lineColor: [203, 213, 225], lineWidth: 0.1, textColor: [15, 23, 42], valign: "middle" },
      headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: "bold", halign: "center", valign: "middle", fontSize: 6.2, cellPadding: 0.8 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
      columnStyles: {
        0: { halign: "center", cellWidth: 6 },
        1: { halign: "center", cellWidth: 11 },
        2: { cellWidth: "auto" },
        // Cifras centradas y la situación a la izquierda (pedido del usuario del 2026-12-04).
        ...Object.fromEntries(input.months.map((_, k) => [3 + k, { halign: "center", cellWidth: 9.6 }])),
        [3 + m]: { halign: "center", cellWidth: 10, fillColor: STOCK_FILL, fontStyle: "bold" },
        [4 + m]: { halign: "center", cellWidth: 10 },
        [5 + m]: { halign: "center", cellWidth: 10 },
        [6 + m]: { halign: "left", cellWidth: statusWidth, fontStyle: "bold", overflow: "visible" },
        [7 + m]: { halign: "center", cellWidth: 12 },
        [8 + m]: { halign: "center", cellWidth: 11 },
        [9 + m]: { halign: "center", cellWidth: 13 },
        [10 + m]: { halign: "center", cellWidth: 12, fontStyle: "bold" },
      },
      // Pintados: cada mes con consumo y cada situación con su color.
      didParseCell: (data: { section: string; column: { index: number }; row: { index: number }; cell: { styles: { fillColor?: Rgb; textColor?: Rgb } } }) => {
        if (data.section !== "body") return;
        const entry = section.rows[data.row.index];
        if (!entry) return;
        const col = data.column.index;
        if (col >= 3 && col < 3 + m && (entry.row.item.consumption[col - 3] ?? 0) > 0) data.cell.styles.fillColor = CONSUMED_FILL;
        if (col === 6 + m) {
          const c = STATUS_FILL[entry.row.item.status];
          if (c) { data.cell.styles.fillColor = c.fill; data.cell.styles.textColor = c.text; }
        }
      },
    });
    const lastPage = doc.getNumberOfPages();
    for (let p = firstPage; p <= lastPage; p++) {
      doc.setPage(p);
      doc.setFont(font, "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`ToolKit SISMED · generado el ${when(input.generatedAt)}`, 14, height - 7);
      doc.text(`Página ${p - firstPage + 1} de ${lastPage - firstPage + 1}`, width - 14, height - 7, { align: "right" });
    }
  });
  return doc;
};
