import { describe, expect, it } from "vitest";
import { guideSummaries, type GuideLine, type ReviewRow, type ReviewSite } from "./guidesReview";
import { buildGuideReportWorkbook, buildGuidesReviewWorkbook, guideReportFileName, guidesReviewFileName, missingDetail, siteReview } from "./guidesReviewExport";

const site = (destination: string, iciCode: string | null, rows: ReviewRow[]): ReviewSite => {
  const counts = { short: 0, notReceived: 0, extra: 0, notSent: 0, complete: 0 };
  rows.forEach((r) => counts[r.state]++);
  return {
    destination,
    iciCode,
    guides: [...new Set(rows.flatMap((r) => r.guides))],
    rows,
    counts,
    differences: rows.length - counts.complete,
    sentProducts: rows.filter((r) => r.sent).length,
    receivedProducts: rows.filter((r) => r.received).length,
  };
};
const line = (destination: string, guide: string, product: string, lot: string, quantity: number): GuideLine =>
  ({ date: "2026-09-14", month: "202609", guide, destination, concept: "04", product, lot, quantity });

const libertad = site("06516", "06516", [
  { product: "19421", sent: 20, received: 20, state: "complete", lots: [{ lot: "L1", sent: 20, received: 20 }], guides: ["0001552"], previous: null },
  { product: "19422", sent: 10, received: 11, state: "extra", lots: [{ lot: "L2", sent: 10, received: 6 }, { lot: "L9", sent: 0, received: 5 }], guides: ["0001552"], previous: null },
  { product: "19423", sent: 0, received: 5, state: "notSent", lots: [{ lot: "L3", sent: 0, received: 5 }], guides: [], previous: { date: "2026-07-17", guide: "0001259" } },
]);
const nuevoLima = site("06519", null, [{ product: "19421", sent: 4, received: 0, state: "notReceived", lots: [{ lot: "L1", sent: 4, received: 0 }], guides: ["0001560"], previous: null }]);
const input = {
  warehouseName: "ALM. ANEXO BELLAVISTA",
  warehouseCode: "030S05",
  monthLabel: "Setiembre 2026",
  generatedAt: new Date(2026, 9, 28, 15, 0),
  sites: [{ site: libertad, name: "P.S. LA LIBERTAD", microred: "SAN RAFAEL" }, { site: nuevoLima, name: "C.S. NUEVO LIMA", microred: "BAJO BIAVO" }],
  lines: [line("06516", "0001552", "19421", "L1", 20), line("06516", "0001552", "19422", "L2", 10), line("06519", "0001560", "19421", "L1", 4)],
  productName: (code: string) => `Producto ${code}`,
  notes: { "06516|19423": "CORRECCIÓN DE LOTE" },
};

const values = (sheet: { getRow: (n: number) => { values: unknown } }, row: number) => (sheet.getRow(row).values as unknown[]).slice(1);

describe("Excel de Revisión de guías", () => {
  it("resumen con las columnas de la hoja CONTROL, detalle por producto, lotes y guías del mes", () => {
    const workbook = buildGuidesReviewWorkbook(input);
    // Sin el stock del ICI del mes, sin sus hojas.
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Resumen", "Detalle", "Lotes", "Guías del almacén", "Guías valorizadas"]);
    const resumen = workbook.getWorksheet("Resumen")!;
    expect(values(resumen, 4)).toEqual(["Microred", "Código", "Establecimiento", "Nº guías", "Salida med", "Ingreso med", "Completo", "Incompleto", "No ingresó", "Sobra", "Sin guía", "Revisión", "Detalle faltante", "Detalle no ingresado", "Observados"]);
    expect(values(resumen, 5)).toEqual(["SAN RAFAEL", "06516", "P.S. LA LIBERTAD", 1, 2, 3, 1, 0, 0, 1, 1, "Con diferencias", "", "", 1]);
    // Sin ICI solo se sabe lo que salió.
    expect(values(resumen, 6)).toEqual(["BAJO BIAVO", "06519", "C.S. NUEVO LIMA", 1, 1, undefined, undefined, undefined, undefined, undefined, undefined, "Sin ICI del mes", "", "", 0]);
    const detalle = workbook.getWorksheet("Detalle")!;
    expect(detalle.rowCount).toBe(4 + 4);
    expect(values(detalle, 6).slice(0, 10)).toEqual(["06516", "P.S. LA LIBERTAD", "19422", "Producto 19422", 10, 11, 1, "Sobra", "L2: salió 10, ingresó 6; L9: sin guía, ingresó 5", "0001552"]);
    expect(values(detalle, 7).slice(7, 11)).toEqual(["Sin guía", "L3: sin guía, ingresó 5", "", "0001259"]);
    expect(values(detalle, 7).at(-1)).toBe("CORRECCIÓN DE LOTE");
    expect(values(detalle, 8).slice(5, 9)).toEqual([undefined, undefined, "Sin ICI del mes", "L1: 4"]);
    const lotes = workbook.getWorksheet("Lotes")!;
    expect(lotes.rowCount).toBe(4 + 5);
    expect(values(lotes, 7)).toEqual(["06516", "P.S. LA LIBERTAD", "19422", "Producto 19422", "L9", 0, 5, 5, "Sin guía", "Sobra"]);
    const guides = workbook.getWorksheet("Guías del almacén")!;
    expect(guides.rowCount).toBe(4 + 3);
    expect(values(guides, 4)).toEqual(["Fecha registro", "Guía", "Código EESS", "Establecimiento", "Código producto", "Medicamento", "Lote", "Cantidad", "Valor (S/)", "Referencia", "Concepto", "Estado en el ICI"]);
    expect(values(guides, 6).slice(1)).toEqual(["0001552", "06516", "P.S. LA LIBERTAD", "19422", "Producto 19422", "L2", 10, "", "", "04", "Sobra"]);
    expect(values(guides, 7).slice(-1)).toEqual(["Sin ICI del mes"]);
  });

  it("las guías del almacén con su referencia y su valor, como el reporte del Toolkit", () => {
    const lines = [{ ...line("06516", "0001552", "19421", "L1", 20), reference: "SISMED", total: 12.5 }];
    const guides = buildGuidesReviewWorkbook({ ...input, lines }).getWorksheet("Guías del almacén")!;
    expect(values(guides, 5).slice(6)).toEqual(["L1", 20, 12.5, "SISMED", "04", "Completo"]);
  });

  it("con `only`, solo ese establecimiento y sus guías", () => {
    const workbook = buildGuidesReviewWorkbook({ ...input, only: "06519" });
    expect(workbook.getWorksheet("Resumen")!.rowCount).toBe(5);
    expect(workbook.getWorksheet("Guías del almacén")!.rowCount).toBe(5);
    expect(String(workbook.getWorksheet("Resumen")!.getCell("A2").value)).toContain("C.S. NUEVO LIMA (06519)");
  });

  it("nombre del archivo sin tildes ni espacios", () => {
    expect(guidesReviewFileName("030S05", "202609")).toBe("Revision_guias_030S05_2026-09.xlsx");
    expect(guidesReviewFileName("030S05", "202609", "06506 C.S. Consuelo de Juanjuí")).toBe("Revision_guias_030S05_2026-09_06506_C_S_Consuelo_de_Juanjui.xlsx");
    expect(siteReview(libertad)).toBe("Con diferencias");
  });

  it("detalle faltante y no ingresado como la hoja CONTROL", () => {
    const s = site("06506", "06506", [
      { product: "03519", sent: 30, received: 20, state: "short", lots: [], guides: ["1"], previous: null },
      { product: "33891", sent: 12.5, received: 0, state: "notReceived", lots: [], guides: ["1"], previous: null },
      { product: "05884", sent: 4, received: 0, state: "notReceived", lots: [], guides: ["1"], previous: null },
    ]);
    expect(missingDetail(s, (c) => `MED ${c}`, "short")).toBe("- MED 03519: 10");
    expect(missingDetail(s, (c) => `MED ${c}`, "notReceived")).toBe("- MED 33891: 12,5; - MED 05884: 4");
    expect(missingDetail({ ...s, iciCode: null }, (c) => c, "notReceived")).toBe("");
  });
});

describe("Reporte de guías de un establecimiento", () => {
  it("detallado por lote, con las columnas del Toolkit de escritorio y la referencia", () => {
    const lines = [{ ...line("06516", "0001552", "19421", "L1", 20), reference: "ICI AGOSTO 2026" }, line("06516", "0001552", "19422", "L2", 10)];
    const workbook = buildGuideReportWorkbook({ ...input, siteCode: "06516", siteName: "P.S. LA LIBERTAD", lines });
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Guías de salida"]);
    const sheet = workbook.getWorksheet("Guías de salida")!;
    expect(String(sheet.getCell("A1").value)).toBe("Guías de salida · P.S. LA LIBERTAD");
    expect(String(sheet.getCell("A2").value)).toContain("ALM. ANEXO BELLAVISTA (030S05) · Setiembre 2026 · 1 guía vigente, detallado por lotes");
    expect(values(sheet, 4)).toEqual(["Fecha registro", "Guía", "Código EESS", "Establecimiento", "Código producto", "Medicamento", "Lote", "Cantidad", "Referencia"]);
    const [first, second] = [values(sheet, 5), values(sheet, 6)];
    expect(first.slice(1)).toEqual(["0001552", "06516", "P.S. LA LIBERTAD", "19421", "Producto 19421", "L1", 20, "ICI AGOSTO 2026"]);
    expect(first[0]).toBeInstanceOf(Date);
    expect(second.slice(6)).toEqual(["L2", 10, ""]);
    expect(sheet.rowCount).toBe(6);
  });

  it("por guía: una fila por guía con su total, como el reporte sin detallar del Toolkit", () => {
    const lines = [
      { ...line("06516", "0001552", "19421", "L1", 20), reference: "ESTRATEGIA", total: 12.5 },
      { ...line("06516", "0001552", "19421", "L2", 5), reference: "ESTRATEGIA", total: 3.25 },
      { ...line("06516", "0001552", "19422", "L3", 10), reference: "ESTRATEGIA", total: 100 },
    ];
    const guides = guideSummaries(lines);
    const workbook = buildGuideReportWorkbook({ ...input, siteCode: "06516", siteName: "P.S. LA LIBERTAD", lines, guides });
    const sheet = workbook.getWorksheet("Guías de salida")!;
    expect(String(sheet.getCell("A2").value)).toContain("1 guía vigente, por guía");
    expect(values(sheet, 4)).toEqual(["Fecha registro", "Guía", "Código EESS", "Establecimiento", "Productos", "Total (S/)", "Referencia"]);
    expect(values(sheet, 5).slice(1)).toEqual(["0001552", "06516", "P.S. LA LIBERTAD", 2, 115.75, "ESTRATEGIA"]);
    expect(sheet.rowCount).toBe(5);
  });

  it("nombre del archivo", () => {
    expect(guideReportFileName("030S05", "202610", "06517 P.S. Panamá")).toBe("Guias_salida_lotes_030S05_2026-10_06517_P_S_Panama.xlsx");
    expect(guideReportFileName("030S05", "202610", "06517 P.S. Panamá", false)).toBe("Guias_salida_030S05_2026-10_06517_P_S_Panama.xlsx");
  });
});
