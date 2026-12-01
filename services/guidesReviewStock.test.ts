import { describe, expect, it } from "vitest";
import { openDbf } from "./dbfFile";
import { buildDbf, type DbfFieldSpec } from "./dbfTestUtils";
import { STOCK_MONTHS, readIci, siteStock, stockByProduct, stockOwner, type StockLot } from "./guidesReview";
import { buildStockWorkbook, stockFileName } from "./guidesReviewExport";

// TFORMDET del SISMED del ICI con el saldo final de cada lote (solo los campos que se leen).
type Row = { pre: string; mes: string; med: string; lote: string; stock: number; fec?: string; regsan?: string; tipsum?: string; ffinan?: string; precio?: number };
const BASE_FIELDS: DbfFieldSpec[] = [["CODIGO_PRE", "C", 12], ["ANNOMES", "C", 6], ["CODIGO_MED", "C", 7], ["MEDLOTE", "C", 20], ["INGRE", "N", 12], ["REINGRE", "N", 8]];
const STOCK_FIELDS: DbfFieldSpec[] = [["STOCK_FIN", "N", 14, 2], ["FEC_EXP", "D", 8], ["MEDREGSAN", "C", 15], ["TIPSUM2", "C", 2], ["FFINAN", "C", 2], ["PRECIO", "N", 12, 4]];
const tformdet = (rows: Row[], withStock = true) =>
  openDbf(buildDbf(
    withStock ? [...BASE_FIELDS, ...STOCK_FIELDS] : BASE_FIELDS,
    rows.map((r) => ({ CODIGO_PRE: r.pre, ANNOMES: r.mes, CODIGO_MED: r.med, MEDLOTE: r.lote, INGRE: 0, REINGRE: 0, STOCK_FIN: r.stock, FEC_EXP: r.fec ?? "", MEDREGSAN: r.regsan ?? "", TIPSUM2: r.tipsum ?? "", FFINAN: r.ffinan ?? "", PRECIO: r.precio ?? 0 })),
  ));

const lot = (pharmacy: string, product: string, lotNumber: string, stock: number, extra: Partial<StockLot> = {}): StockLot =>
  ({ pharmacy, product, lot: lotNumber, expiry: "", regSan: "", supply: "", funding: "", price: 0, stock, ...extra });

describe("Revisión de guías: saldo de cada lote del ICI", () => {
  it("lee el saldo final con sus datos y deja fuera los lotes en cero", () => {
    const ici = readIci(tformdet([
      { pre: "06516", mes: "202611", med: "19421", lote: "L1", stock: 120.5, fec: "2027-03-31", regsan: "EN-01234", tipsum: "N", ffinan: "1", precio: 0.35 },
      { pre: "06516", mes: "202611", med: "19422", lote: "L2", stock: 0 },
      { pre: "06516", mes: "202610", med: "19421", lote: "L1", stock: 80 },
    ]));
    expect(ici.stock?.get("202611")).toEqual([
      { pharmacy: "06516", product: "19421", lot: "L1", expiry: "2027-03-31", regSan: "EN-01234", supply: "N", funding: "1", price: 0.35, stock: 120.5 },
    ]);
    expect(ici.stock?.get("202610")?.map((l) => l.stock)).toEqual([80]);
  });

  it(`guarda solo los últimos ${STOCK_MONTHS} meses del TFORMDET`, () => {
    // De enero 2025 en adelante, dos meses más de los que se guardan.
    const months = Array.from({ length: STOCK_MONTHS + 2 }, (_, i) => `${2025 + Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, "0")}`);
    const ici = readIci(tformdet(months.map((mes) => ({ pre: "06516", mes, med: "19421", lote: "L1", stock: 5 }))));
    expect(ici.stock?.size).toBe(STOCK_MONTHS);
    expect(ici.stock?.has(ici.months[0])).toBe(true);
    expect(ici.stock?.has(ici.months[ici.months.length - 1])).toBe(false);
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

describe("Revisión de guías: Excel de stock", () => {
  const productName = (code: string) => ({ "19421": "PARACETAMOL 500 mg TAB", "11302": "IBUPROFENO 400 mg TAB" } as Record<string, string>)[code] ?? code;
  const base = { warehouseName: "ALM. ANEXO BELLAVISTA", warehouseCode: "030S05", monthLabel: "Noviembre 2026", generatedAt: new Date(2026, 11, 1, 9, 30), productName };
  const values = (sheet: { getRow: (n: number) => { values: unknown } }, row: number) => (sheet.getRow(row).values as unknown[]).slice(1);

  it("de un establecimiento: consolidado por producto y detalle por lote, sin columnas del establecimiento", () => {
    const workbook = buildStockWorkbook({ ...base, sites: [{ code: "06516", name: "P.S. La Libertad", microred: "Bellavista", lots: [
      lot("06516", "19421", "L1", 100, { expiry: "2027-03-31", regSan: "EN-01234", supply: "N", funding: "1", price: 0.35 }),
      lot("06516", "19421", "L2", 20),
      lot("06516", "11302", "L3", 5),
    ] }] });
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Consolidado", "Detallado"]);
    const consolidated = workbook.getWorksheet("Consolidado")!;
    expect(values(consolidated, 4)).toEqual(["Código SISMED", "Descripción", "Stock actual"]);
    expect(values(consolidated, 5)).toEqual(["11302", "IBUPROFENO 400 mg TAB", 5]);
    expect(values(consolidated, 6)).toEqual(["19421", "PARACETAMOL 500 mg TAB", 120]);
    const detail = workbook.getWorksheet("Detallado")!;
    expect(values(detail, 4)).toEqual(["Código SISMED", "Descripción", "Lote", "Vencimiento", "Reg. sanitario", "Tipo de suministro", "Financiamiento", "Precio (S/)", "Stock"]);
    const first = values(detail, 6);
    expect(first.slice(0, 3)).toEqual(["19421", "PARACETAMOL 500 mg TAB", "L1"]);
    expect(first[3]).toBeInstanceOf(Date);
    expect(first.slice(4)).toEqual(["EN-01234", "N", "1", 0.35, 100]);
  });

  it("de todos: con el establecimiento y la farmacia, y aparte los que no tienen ICI del mes", () => {
    const workbook = buildStockWorkbook({ ...base, pharmacyName: (code) => (code === "06502F02" ? "Farmacia de emergencia" : ""), sites: [
      { code: "06502", name: "Hospital II-E Bellavista", microred: "Bellavista", lots: [lot("06502F01", "19421", "A", 10), lot("06502F02", "19421", "B", 4)] },
      { code: "06519", name: "C.S. Nuevo Lima", microred: "Bellavista", lots: null },
    ] });
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Consolidado", "Detallado", "Sin ICI del mes"]);
    expect(values(workbook.getWorksheet("Consolidado")!, 5)).toEqual(["06502", "Hospital II-E Bellavista", "Bellavista", "19421", "PARACETAMOL 500 mg TAB", 14]);
    const detail = workbook.getWorksheet("Detallado")!;
    expect(values(detail, 4).slice(0, 5)).toEqual(["Código EESS", "Establecimiento", "Microred", "Cód. farmacia", "Farmacia"]);
    expect(values(detail, 6).slice(3, 5)).toEqual(["06502F02", "Farmacia de emergencia"]);
    expect(values(workbook.getWorksheet("Sin ICI del mes")!, 5)).toEqual(["06519", "C.S. Nuevo Lima", "Bellavista"]);
  });

  it("nombra el archivo como el de la revisión, sin tildes", () => {
    expect(stockFileName("030S05", "202611")).toBe("Stock_030S05_2026-11.xlsx");
    expect(stockFileName("030S05", "202611", "06516 P.S. La Libertad")).toBe("Stock_030S05_2026-11_06516_P_S_La_Libertad.xlsx");
  });
});
