import { describe, expect, it } from "vitest";
import { openDbf } from "./dbfFile";
import { buildDbf, type DbfFieldSpec } from "./dbfTestUtils";
import { STOCK_MONTHS, conceptLabel, pharmacyLabel, readConcepts, readIci, referenceGroup, similarity, siteStock, stockByProduct, stockOwner, type GuideLine, type ReviewSite, type StockLot } from "./guidesReview";
import { buildGuidesReviewWorkbook, type GuidesReviewExportInput } from "./guidesReviewExport";
import { loadIciStock } from "./guidesReviewLoad";

// TFORMDET del SISMED del ICI con el saldo final de cada lote (solo los campos que se leen).
type Row = { pre: string; mes: string; med: string; lote: string; stock: number; fec?: string; regsan?: string; tipsum?: string; ffinan?: string; precio?: number; saldo?: number; ingre?: number; reingre?: number; sis?: number; distri?: number; total?: number };
const BASE_FIELDS: DbfFieldSpec[] = [["CODIGO_PRE", "C", 12], ["ANNOMES", "C", 6], ["CODIGO_MED", "C", 7], ["MEDLOTE", "C", 20], ["INGRE", "N", 12], ["REINGRE", "N", 8]];
const STOCK_FIELDS: DbfFieldSpec[] = [["STOCK_FIN", "N", 14, 2], ["FEC_EXP", "D", 8], ["MEDREGSAN", "C", 15], ["TIPSUM2", "C", 2], ["FFINAN", "C", 2], ["PRECIO", "N", 12, 4], ["SALDO", "N", 14, 2], ["SIS", "N", 14, 2], ["DISTRI", "N", 14, 2], ["TOTAL", "N", 14, 2]];
const tformdetBytes = (rows: Row[], withStock = true) =>
  buildDbf(
    withStock ? [...BASE_FIELDS, ...STOCK_FIELDS] : BASE_FIELDS,
    rows.map((r) => ({ CODIGO_PRE: r.pre, ANNOMES: r.mes, CODIGO_MED: r.med, MEDLOTE: r.lote, INGRE: r.ingre ?? 0, REINGRE: r.reingre ?? 0, STOCK_FIN: r.stock, FEC_EXP: r.fec ?? "", MEDREGSAN: r.regsan ?? "", TIPSUM2: r.tipsum ?? "", FFINAN: r.ffinan ?? "", PRECIO: r.precio ?? 0, SALDO: r.saldo ?? 0, SIS: r.sis ?? 0, DISTRI: r.distri ?? 0, TOTAL: r.total ?? 0 })),
  );
const tformdet = (rows: Row[], withStock = true) => openDbf(tformdetBytes(rows, withStock));
const asFile = (bytes: Uint8Array) => new File([bytes as Uint8Array<ArrayBuffer>], "TFORMDET.DBF");

const lot = (pharmacy: string, product: string, lotNumber: string, stock: number, extra: Partial<StockLot> = {}): StockLot =>
  ({ pharmacy, product, lot: lotNumber, expiry: "", regSan: "", supply: "", funding: "", price: 0, stock, moves: {}, ...extra });

// El Excel de la revisión con todo: un establecimiento revisado sin diferencias (sin ICI si no tiene stock).
const reviewSite = (destination: string, iciCode: string | null): ReviewSite =>
  ({ destination, iciCode, guides: [], rows: [], counts: { short: 0, notReceived: 0, extra: 0, notSent: 0, complete: 0 }, differences: 0, sentProducts: 0, receivedProducts: 0 });
type FullSite = { code: string; name: string; lots: StockLot[] | null };
const fullWorkbook = (sites: FullSite[], lines: GuideLine[] = [], extra: Partial<GuidesReviewExportInput> = {}) => {
  const lots = new Map(sites.map((s) => [s.code, s.lots]));
  return buildGuidesReviewWorkbook({
    warehouseName: "ALM. ANEXO BELLAVISTA",
    warehouseCode: "030S05",
    monthLabel: "Noviembre 2026",
    generatedAt: new Date(2026, 11, 1, 9, 30),
    productName: (code) => ({ "19421": "PARACETAMOL 500 mg TAB", "11302": "IBUPROFENO 400 mg TAB" } as Record<string, string>)[code] ?? code,
    sites: sites.map((s) => ({ site: reviewSite(s.code, s.lots ? s.code : null), name: s.name, microred: "Bellavista" })),
    lines,
    stock: (site) => lots.get(site.destination) ?? null,
    ...extra,
  });
};
const SHEETS = ["Resumen", "Detalle", "Lotes", "Guías del almacén", "Guías valorizadas", "Stock consolidado", "Stock detallado"];

describe("Revisión de guías: saldo de cada lote del ICI", () => {
  it("lee cada lote con sus movimientos del mes y su saldo final", () => {
    const ici = readIci(tformdet([
      { pre: "06516", mes: "202611", med: "19421", lote: "L1", stock: 120.5, fec: "2027-03-31", regsan: "EN-01234", tipsum: "N", ffinan: "1", precio: 0.35, saldo: 80, ingre: 60, reingre: 5, sis: 24.5, total: 24.5 },
      { pre: "06516", mes: "202610", med: "19421", lote: "L1", stock: 80 },
    ]));
    expect(ici.stock?.get("202611")).toEqual([
      { pharmacy: "06516", product: "19421", lot: "L1", expiry: "2027-03-31", regSan: "EN-01234", supply: "N", funding: "1", price: 0.35, stock: 120.5, moves: { SALDO: 80, INGRE: 60, REINGRE: 5, SIS: 24.5, TOTAL: 24.5 } },
    ]);
    // Se guarda solo el último mes; otro se lee al descargar (`loadIciStock`).
    expect(ici.stock?.has("202610")).toBe(false);
  });

  it("guarda el lote que quedó en cero si tuvo movimiento, y no el que no tiene nada", () => {
    const ici = readIci(tformdet([
      { pre: "06516", mes: "202611", med: "19421", lote: "SALIO", stock: 0, saldo: 30, distri: 30, total: 30 },
      { pre: "06516", mes: "202611", med: "19422", lote: "NADA", stock: 0 },
    ]));
    expect(ici.stock?.get("202611")?.map((l) => [l.lot, l.moves])).toEqual([["SALIO", { SALDO: 30, DISTRI: 30, TOTAL: 30 }]]);
  });

  it(`guarda solo los últimos ${STOCK_MONTHS} meses del TFORMDET`, () => {
    // De enero 2025 en adelante, dos meses más de los que se guardan.
    const months = Array.from({ length: STOCK_MONTHS + 2 }, (_, i) => `${2025 + Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, "0")}`);
    const ici = readIci(tformdet(months.map((mes) => ({ pre: "06516", mes, med: "19421", lote: "L1", stock: 5 }))));
    expect(ici.stock?.size).toBe(STOCK_MONTHS);
    expect(ici.stock?.has(ici.months[0])).toBe(true);
    expect(ici.stock?.has(ici.months[ici.months.length - 1])).toBe(false);
  });

  it("otro mes se lee del TFORMDET al descargar: solo ese mes", async () => {
    const rows: Row[] = ["202609", "202610", "202611"].map((mes, i) => ({ pre: "06516", mes, med: "19421", lote: "L1", stock: 10 + i, saldo: 9 + i }));
    expect([...readIci(tformdet(rows)).stock!.keys()]).toEqual(["202611"]);
    const october = await loadIciStock({ stockMonth: "202610", files: { "TFORMDET.DBF": asFile(tformdetBytes(rows)) } });
    expect(october?.map((l) => [l.stock, l.moves])).toEqual([[11, { SALDO: 10 }]]);
    expect(await loadIciStock({ stockMonth: "202501", files: { "TFORMDET.DBF": asFile(tformdetBytes(rows)) } })).toEqual([]);
    expect(await loadIciStock({ stockMonth: "202610", files: { "TFORMDET.DBF": asFile(tformdetBytes(rows, false)) } })).toBeNull();
  });

  it("sin STOCK_FIN en el TFORMDET no hay saldo, pero la revisión sigue", () => {
    const ici = readIci(tformdet([{ pre: "06516", mes: "202611", med: "19421", lote: "L1", stock: 5 }], false));
    expect(ici.months).toEqual(["202611"]);
    expect(ici.stock?.size).toBe(0);
  });
});

describe("Revisión de guías: de qué establecimiento es cada saldo", () => {
  const destinations = new Set(["06502", "06563", "06563F02", "06516F01"]);

  it("las farmacias de un hospital y la F01 van con el establecimiento", () => {
    expect(stockOwner("06502F01", destinations)).toBe("06502");
    expect(stockOwner("06502F05", destinations)).toBe("06502");
    expect(stockOwner("06502", destinations)).toBe("06502");
  });

  it("un puesto que el almacén atiende aparte es de su propia fila", () => {
    expect(stockOwner("06563F02", destinations)).toBe("06563F02");
    expect(stockOwner("06563F01", destinations)).toBe("06563");
  });

  it("si el destino es la F01, el establecimiento se junta ahí", () => {
    expect(stockOwner("06516F01", destinations)).toBe("06516F01");
    expect(stockOwner("06516F03", destinations)).toBe("06516F01");
  });

  it("lo que no es de ningún destino revisado no se cuenta", () => {
    expect(stockOwner("09999F01", destinations)).toBeNull();
  });

  it("sin ICI del mes no se sabe su stock; con ICI, sus lotes sin repetir los del puesto", () => {
    const lots = [lot("06563F01", "19421", "A", 10), lot("06563F02", "19421", "B", 4), lot("06502F03", "19421", "C", 7)];
    expect(siteStock(lots, { destination: "06563", iciCode: "06563F01" }, destinations)?.map((l) => l.lot)).toEqual(["A"]);
    expect(siteStock(lots, { destination: "06563F02", iciCode: "06563F02" }, destinations)?.map((l) => l.lot)).toEqual(["B"]);
    expect(siteStock(lots, { destination: "06502", iciCode: null }, destinations)).toBeNull();
  });

  it("el consolidado suma lotes y farmacias por producto", () => {
    expect(stockByProduct([lot("06502F01", "19421", "A", 10.25), lot("06502F04", "19421", "B", 4.5), lot("06502F01", "11302", "C", 3)]))
      .toEqual([{ product: "19421", stock: 14.75 }, { product: "11302", stock: 3 }]);
  });
});

describe("Revisión de guías: el stock en el mismo Excel", () => {
  const values = (sheet: { getRow: (n: number) => { values: unknown } }, row: number) => (sheet.getRow(row).values as unknown[]).slice(1);

  it("de un establecimiento: la tabla desde la fila 1, consolidado por producto y el ICI de cada lote", () => {
    const workbook = fullWorkbook([{ code: "06516", name: "P.S. La Libertad", lots: [
      lot("06516", "19421", "L1", 100, { expiry: "2027-03-31", regSan: "EN-01234", supply: "N", funding: "1", price: 0.35, moves: { SALDO: 90, INGRE: 30, REINGRE: 5, SIS: 25, TOTAL: 25 } }),
      lot("06516", "19421", "L2", 20, { moves: { INGRE: 20 } }),
      lot("06516", "11302", "L3", 5, { moves: { SALDO: 5 } }),
      lot("06516", "11302", "L4", 0, { moves: { SALDO: 8, DISTRI: 8, TOTAL: 8 } }),
    ] }]);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(SHEETS);
    const consolidated = workbook.getWorksheet("Stock consolidado")!;
    expect(values(consolidated, 1)).toEqual(["Código SISMED", "Descripción", "Stock actual"]);
    expect(values(consolidated, 2)).toEqual(["11302", "IBUPROFENO 400 mg TAB", 5]);
    expect(values(consolidated, 3)).toEqual(["19421", "PARACETAMOL 500 mg TAB", 120]);
    const detail = workbook.getWorksheet("Stock detallado")!;
    const head = values(detail, 1) as string[];
    expect(head.slice(0, 8)).toEqual(["Código SISMED", "Descripción", "Lote", "Vencimiento", "Reg. sanitario", "Tip. sum.", "F. finan.", "Precio (S/)"]);
    expect(head.slice(8, 11)).toEqual(["Saldo mes anterior", "Ingresos", "Reingresos"]);
    expect(head).toContain("Distribución"); // solo porque un lote la tiene
    expect(head).not.toContain("Transferencias");
    expect(head.slice(-2)).toEqual(["Salidas (total)", "Saldo fin. disponible"]);
    const at = (row: unknown[], label: string) => row[head.indexOf(label)];
    const l1 = values(detail, 4);
    expect(l1.slice(0, 3)).toEqual(["19421", "PARACETAMOL 500 mg TAB", "L1"]);
    expect(l1[3]).toBeInstanceOf(Date);
    expect([at(l1, "Saldo mes anterior"), at(l1, "Ingresos"), at(l1, "Reingresos"), at(l1, "S.I.S."), at(l1, "Salidas (total)"), at(l1, "Saldo fin. disponible")]).toEqual([90, 30, 5, 25, 25, 100]);
    const l4 = values(detail, 3);
    expect([l4[2], at(l4, "Distribución"), at(l4, "Saldo fin. disponible")]).toEqual(["L4", 8, 0]);
  });

  it("de todos: con el establecimiento y la farmacia; los que no tienen ICI del mes solo en el Resumen", () => {
    const workbook = fullWorkbook([
      { code: "06502", name: "Hospital II-E Bellavista", lots: [lot("06502F01", "19421", "A", 10), lot("06502F02", "19421", "B", 4)] },
      { code: "06519", name: "C.S. Nuevo Lima", lots: null },
    ], [], { pharmacyName: (code) => (code === "06502F02" ? "Farmacia de emergencia" : "") });
    expect(workbook.worksheets.map((s) => s.name)).toEqual(SHEETS);
    const consolidated = workbook.getWorksheet("Stock consolidado")!;
    expect(values(consolidated, 2)).toEqual(["06502", "Hospital II-E Bellavista", "Bellavista", "19421", "PARACETAMOL 500 mg TAB", 14]);
    expect(consolidated.rowCount).toBe(2);
    const detail = workbook.getWorksheet("Stock detallado")!;
    expect(values(detail, 1).slice(0, 5)).toEqual(["Código EESS", "Establecimiento", "Microred", "Cód. farmacia", "Farmacia"]);
    expect(values(detail, 3).slice(3, 5)).toEqual(["06502F02", "Farmacia de emergencia"]);
    expect(values(workbook.getWorksheet("Resumen")!, 6).slice(1, 3).concat(values(workbook.getWorksheet("Resumen")!, 6)[11])).toEqual(["06519", "C.S. Nuevo Lima", "Sin ICI del mes"]);
  });

  it("sin el ICI del mes leído (o sin ICI en ninguno), el Excel sale sin las hojas de stock", () => {
    const sites = [{ code: "06516", name: "P.S. La Libertad", lots: [lot("06516", "19421", "L1", 5)] }];
    expect(fullWorkbook(sites, [], { stock: undefined }).worksheets.map((s) => s.name)).toEqual(SHEETS.slice(0, 5));
    expect(fullWorkbook([{ code: "06519", name: "C.S. Nuevo Lima", lots: null }]).worksheets.map((s) => s.name)).toEqual(SHEETS.slice(0, 5));
  });
});

describe("Revisión de guías: de qué es cada guía, por su referencia", () => {
  // Los mismos casos que el Toolkit de escritorio (`tests/test_ici.py`).
  it.each([
    ["sismed", "SISMED"],
    ["Estrategia sanitaria TBC", "ESTRATEGIA"],
    ["ESTRAGIA : REGULARIZACION", "ESTRATEGIA"],
    ["ESTRATEJIA", "ESTRATEGIA"],
    ["PRODUCTO RECUPERADO", "OTRAS REFERENCIAS"],
    ["INTERVENCION SANITARIA", "ESTRATEGIA"],
    ["Transf. Hosp. Tarapoto", "TRANSFERENCIAS"],
    ["", "OTRAS REFERENCIAS"],
    ["SISMED - ESTRATEGIA", "ESTRATEGIA"],
    ["Intervención sanitaria", "ESTRATEGIA"],
  ])("«%s» → %s", (reference, group) => {
    expect(referenceGroup(reference)).toBe(group);
  });

  it("la coincidencia entre palabras es la de difflib", () => {
    expect(similarity("ESTRATEJIA", "ESTRATEGIA")).toBeCloseTo(0.9);
    expect(similarity("SISMET", "SISMED")).toBeCloseTo(5 / 6);
    expect(similarity("ABC", "XYZ")).toBe(0);
  });
});

describe("Revisión de guías: hoja de guías valorizadas", () => {
  const values = (sheet: { getRow: (n: number) => { values: unknown } }, row: number) => (sheet.getRow(row).values as unknown[]).slice(1);
  // Una línea por guía: el monto de la guía es la suma de sus líneas (`guideSummaries`).
  const line = (destination: string, guide: string, reference: string, total: number, date = "2026-11-10"): GuideLine =>
    ({ date, month: "202611", guide, destination, concept: "04", product: "19421", lot: "L1", quantity: 10, reference, total });

  it("primero SISMED, luego Estrategia y Transferencias, con el total de cada una y el general", () => {
    const workbook = fullWorkbook([{ code: "06516", name: "P.S. La Libertad", lots: [] }], [
      line("06516", "0001601", "TRANSF. DEL P.S. CUZCO", 50),
      line("06516", "0001602", "ESTRATEGIA", 120.5),
      line("06516", "0001603", "SISMED", 200),
      line("06516", "0001603", "SISMED", 100),
      line("06516", "0001604", "SISMED", 99.5, "2026-11-20"),
    ]);
    const sheet = workbook.getWorksheet("Guías valorizadas")!;
    expect(values(sheet, 1)).toEqual(["Tipo", "Mes emitido", "Fecha", "N° de guía", "Referencia", "Productos", "Monto (S/)"]);
    expect([2, 3, 4, 5].map((r) => [values(sheet, r)[0], values(sheet, r)[3], values(sheet, r)[6]])).toEqual([
      ["SISMED", "0001603", 300],
      ["SISMED", "0001604", 99.5],
      ["Estrategia", "0001602", 120.5],
      ["Transferencias", "0001601", 50],
    ]);
    expect(values(sheet, 2)[1]).toBe("Noviembre 2026");
    // Una fila en blanco y los totales: la etiqueta junto al monto.
    const totals = [7, 8, 9, 10].map((r) => values(sheet, r).slice(5));
    expect(totals).toEqual([
      ["Total SISMED (2 guías)", 399.5],
      ["Total Estrategia (1 guía)", 120.5],
      ["Total Transferencias (1 guía)", 50],
      ["Total general (4 guías)", 570],
    ]);
  });

  it("con todos: el establecimiento en cada guía, y sin grupos vacíos", () => {
    const workbook = fullWorkbook([
      { code: "06516", name: "P.S. La Libertad", lots: [] },
      { code: "06519", name: "C.S. Nuevo Lima", lots: null },
    ], [line("06516", "0001603", "SISMED", 300), line("06519", "0001610", "sismed", 10)]);
    const sheet = workbook.getWorksheet("Guías valorizadas")!;
    expect(values(sheet, 1).slice(0, 3)).toEqual(["Tipo", "Código EESS", "Establecimiento"]);
    // Por nombre del establecimiento dentro de cada tipo.
    expect(values(sheet, 2).slice(0, 3)).toEqual(["SISMED", "06519", "C.S. Nuevo Lima"]);
    expect(values(sheet, 3).slice(0, 3)).toEqual(["SISMED", "06516", "P.S. La Libertad"]);
    expect(values(sheet, 5).slice(-2)).toEqual(["Total SISMED (2 guías)", 310]);
    expect(values(sheet, 6).slice(-2)).toEqual(["Total general (2 guías)", 310]);
  });
});

describe("Revisión de guías: nombres de farmacias y conceptos", () => {
  const names: Record<string, string> = { "06524": "P.S. Barranca", "06502F02": "Farmacia de emergencia", "06502": "Hospital II-E Bellavista" };
  const nameOf = (code: string) => names[code];

  it("la farmacia con su nombre; si no figura, la de su establecimiento", () => {
    expect(pharmacyLabel("06502F02", nameOf)).toBe("Farmacia de emergencia");
    expect(pharmacyLabel("06524F01", nameOf)).toBe("P.S. Barranca");
    expect(pharmacyLabel("06524F03", nameOf)).toBe("P.S. Barranca - F03");
    expect(pharmacyLabel("06524", nameOf)).toBe("P.S. Barranca");
    expect(pharmacyLabel("99999F01", nameOf)).toBe("");
  });

  it("el concepto de la guía en palabras, de MTIPOCONP o de los que se conocen", () => {
    const mtipoconp = openDbf(buildDbf([["TIPCCTCO", "C", 2], ["TIPCCTDSC", "C", 40]], [
      { TIPCCTCO: "04", TIPCCTDSC: "DISTRIBUCION" },
      { TIPCCTCO: "38", TIPCCTDSC: "DONACION" },
    ]));
    const concepts = readConcepts(mtipoconp);
    expect(conceptLabel("04", concepts)).toBe("04 - DISTRIBUCION");
    expect(conceptLabel("38", concepts)).toBe("38 - DONACION");
    // Sin MTIPOCONP: los del SISMED que se conocen, o solo el código.
    expect(conceptLabel("07")).toBe("07 - DEVOLUCION POR SOBRESTOCK");
    expect(conceptLabel("99")).toBe("99");
    expect(readConcepts(openDbf(buildDbf([["CODIGO", "C", 2]], [{ CODIGO: "04" }]))).size).toBe(0);
  });
});
