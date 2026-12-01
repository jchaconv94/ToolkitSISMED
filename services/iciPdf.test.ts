import { describe, expect, it } from "vitest";
import { openDbf } from "./dbfFile";
import { buildDbf } from "./dbfTestUtils";
import { prescriptionsFor, readCatalog, readIci, readPrescriptions, sitePharmacies, type IciProduct, type StockLot } from "./guidesReview";
import { buildIciPdf, iciColumns, iciExpiry, iciMoney, iciPdfFileName, iciPrice, iciRows, iciTotals } from "./iciPdf";

const lot = (product: string, lotNumber: string, stock: number, moves: Record<string, number>, extra: Partial<StockLot> = {}): StockLot =>
  ({ pharmacy: "06562", product, lot: lotNumber, expiry: "2029-04-30", regSan: "", supply: "N", funding: "1", price: 0.14, stock, moves, ...extra });
const catalog: Record<string, IciProduct> = {
  "00143": { description: "ACICLOVIR - 200 mg", unit: "TABLET" },
  "00091": { description: "ACIDO ACETILSALICILICO - 100 mg", unit: "TABLET" },
  "32704": { description: "ACIDO ACETICO GLACIAL", unit: "SOLUCI" },
  "06111": { description: "TETRACICLINA - 3 %", unit: "UNGÜEN" },
};
const product = (code: string) => catalog[code] ?? { description: code, unit: "" };

describe("ICI en PDF: columnas como el del SISMED", () => {
  it("las 24 columnas del SISMED, con sus letras A–V", () => {
    const columns = iciColumns([lot("00143", "A", 100, { SALDO: 0, INGRE: 100, TOTAL: 0 })]);
    expect(columns.map((c) => c.key)).toEqual([
      "code", "description", "unit", "price", "SALDO", "INGRE",
      "VENTA", "SIS", "INTERSAN", "FAC_PERD", "DEFNAC", "EXO", "SOAT", "CREDHOSP", "OTR_CONV",
      "DEVOL", "VENCIDO", "MERMA", "SAL_CONINS", "OTRAS_SAL", "TOTAL", "stock", "expiry", "request",
    ]);
    expect(columns.map((c) => c.letter).join("")).toBe("ABCDEFGHIJKLMNOPQRSTUV");
  });

  it("lo que el SISMED no muestra va en su columna solo si algún lote lo tiene, para que el saldo cuadre", () => {
    const columns = iciColumns([lot("00143", "A", 22, { SALDO: 10, INGRE: 5, REINGRE: 12, TRANSF: 3, TOTAL: 5 })]).map((c) => c.key);
    expect(columns.slice(5, 8)).toEqual(["INGRE", "REINGRE", "VENTA"]);
    expect(columns.slice(columns.indexOf("MERMA"), columns.indexOf("MERMA") + 3)).toEqual(["MERMA", "TRANSF", "SAL_CONINS"]);
    expect(columns).not.toContain("DISTRI");
  });
});

describe("ICI en PDF: filas", () => {
  const lots = [
    lot("00143", "B", 154, { SALDO: 174, SIS: 20, TOTAL: 20 }, { expiry: "2028-05-31" }),
    lot("00091", "X", 105, { SALDO: 165, SIS: 60, TOTAL: 60 }, { price: 0.03 }),
    lot("00143", "A", 100, { SALDO: 0, INGRE: 100, TOTAL: 0 }),
    lot("32704", "C", 2, { SALDO: 2, TOTAL: 0 }, { price: 7.12, expiry: "" }),
    lot("06111", "D", 14, { SALDO: 8, INGRE: 10, SIS: 4, TOTAL: 4 }, { price: 24.5 }),
  ];
  const columns = iciColumns(lots);
  const rows = iciRows(lots, product, columns);
  const at = (row: string[], key: string) => row[columns.findIndex((c) => c.key === key)];

  it("por descripción, código y lote, como el SISMED", () => {
    expect(rows.map((r) => `${r[0]} ${at(r, "SALDO")}`)).toEqual(["00143 0", "00143 174", "32704 2", "00091 165", "06111 8"]);
  });

  it("el saldo anterior, el total y el saldo final siempre; los demás movimientos en blanco si son cero", () => {
    const [first, second] = rows;
    expect([at(first, "SALDO"), at(first, "INGRE"), at(first, "SIS"), at(first, "TOTAL"), at(first, "stock")]).toEqual(["0", "100", "", "0", "100"]);
    expect([at(second, "SALDO"), at(second, "INGRE"), at(second, "SIS"), at(second, "TOTAL"), at(second, "stock")]).toEqual(["174", "", "20", "20", "154"]);
  });

  it("unidad de cuatro letras, precio con dos decimales y vencimiento mes/año", () => {
    expect(rows[0].slice(0, 4)).toEqual(["00143", "ACICLOVIR - 200 mg", "TABL", "0.14"]);
    expect(at(rows[4], "unit")).toBe("UNGÜ");
    expect([at(rows[0], "expiry"), at(rows[1], "expiry"), at(rows[2], "expiry")]).toEqual(["04/2029", "05/2028", ""]);
    expect(at(rows[0], "request")).toBe("");
    expect([iciPrice(0.14), iciPrice(23.75), iciPrice(0.0035), iciExpiry("2027-12-31")]).toEqual(["0.14", "23.75", "0.0035", "12/2027"]);
  });

  it("resumen valorizado: cantidad × precio de cada lote, sin la devolución, como el pie del SISMED", () => {
    const totals = iciTotals([
      lot("00143", "A", 154, { SALDO: 174, SIS: 20, DEVOL: 5, TOTAL: 25 }, { price: 0.14 }),
      lot("06111", "D", 14, { SALDO: 8, INGRE: 10, VENTA: 4, TOTAL: 4 }, { price: 24.5 }),
    ]);
    expect(totals.SALDO).toBe(174 * 0.14 + 8 * 24.5);
    expect([totals.INGRE, totals.VENTA, totals.SIS, totals.stock]).toEqual([245, 98, 2.8, 364.56]);
    expect(totals).not.toHaveProperty("DEVOL");
    expect(iciMoney(18838.97)).toBe("18,838.97");
  });
});

describe("ICI en PDF: recetas y catálogo del SISMED", () => {
  it("recetas de TFORMATO por mes y farmacia, sumando los tipos de suministro", () => {
    const tformato = openDbf(buildDbf(
      [["CODIGO_PRE", "C", 12], ["ANNOMES", "C", 6], ["TIPSUM", "C", 1], ["REC_VTAS", "N", 8], ["REC_SIS", "N", 8], ["REC_INTS", "N", 8], ["REC_EXO", "N", 8]],
      [
        { CODIGO_PRE: "06562", ANNOMES: "202611", TIPSUM: "N", REC_VTAS: 5, REC_SIS: 200, REC_INTS: 0, REC_EXO: 0 },
        { CODIGO_PRE: "06562", ANNOMES: "202611", TIPSUM: "E", REC_VTAS: 0, REC_SIS: 29, REC_INTS: 71, REC_EXO: 0 },
        { CODIGO_PRE: "06562", ANNOMES: "202610", TIPSUM: "N", REC_VTAS: 1, REC_SIS: 0, REC_INTS: 0, REC_EXO: 0 },
      ],
    ));
    const prescriptions = readPrescriptions(tformato);
    expect(prescriptions.get("202611|06562")).toEqual({ VENTA: 5, SIS: 229, INTERSAN: 71 });
    expect(prescriptions.get("202610|06562")).toEqual({ VENTA: 1 });
    // readIci las guarda si se le pasa TFORMATO.
    const tformdet = openDbf(buildDbf(
      [["CODIGO_PRE", "C", 12], ["ANNOMES", "C", 6], ["CODIGO_MED", "C", 7], ["MEDLOTE", "C", 20], ["INGRE", "N", 12], ["REINGRE", "N", 8]],
      [{ CODIGO_PRE: "06562", ANNOMES: "202611", CODIGO_MED: "00143", MEDLOTE: "A", INGRE: 100, REINGRE: 0 }],
    ));
    expect(readIci(tformdet, tformato).prescriptions?.get("202611|06562")?.SIS).toBe(229);
    expect(readIci(tformdet).prescriptions).toBeUndefined();
  });

  it("descripción (nombre y concentración) y unidad de consumo de MPRODUCTO", () => {
    const mproducto = openDbf(buildDbf(
      [["MEDCOD", "C", 7], ["MEDNOM", "C", 100], ["MEDCNC", "C", 60], ["MEDFF", "C", 6], ["MEDPRES", "C", 78]],
      [{ MEDCOD: "00143", MEDNOM: "ACICLOVIR", MEDCNC: "200 mg", MEDFF: "TABLET", MEDPRES: "" }, { MEDCOD: "32704", MEDNOM: "ACIDO ACETICO GLACIAL", MEDCNC: "", MEDFF: "SOLUCI", MEDPRES: "1 L" }],
    ));
    const read = readCatalog(mproducto);
    expect(read.get("00143")).toEqual({ description: "ACICLOVIR - 200 mg", unit: "TABLET" });
    expect(read.get("32704")).toEqual({ description: "ACIDO ACETICO GLACIAL", unit: "SOLUCI" });
  });
});

describe("ICI en PDF: el documento", () => {
  it("una sección por farmacia, cada una con su encabezado, sus firmas y su numeración", async () => {
    const many = Array.from({ length: 70 }, (_, i) => lot("00143", `L${String(i).padStart(2, "0")}`, 10, { SALDO: 10, TOTAL: 0 }));
    const doc = await buildIciPdf({
      monthLabel: "Noviembre 2026",
      generatedAt: new Date(2026, 11, 1, 9, 48),
      product,
      sections: [
        { code: "06502F01", name: "Hospital II-E Bellavista", red: "Bellavista", microred: "El Dorado", lots: many, prescriptions: { SIS: 229 } },
        { code: "06502F02", name: "Farmacia de emergencia", red: "Bellavista", microred: "El Dorado", lots: [lot("00091", "X", 5, { SALDO: 5, TOTAL: 0 }, { pharmacy: "06502F02" })] },
      ],
    });
    // 70 lotes en dos o tres páginas y la otra farmacia en la siguiente.
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThanOrEqual(3);
    const text = doc.output();
    expect(text).toContain("INFORME DE CONSUMO INTEGRADO");
    expect(text).toContain("[06502F01] HOSPITAL II-E BELLAVISTA");
    expect(text).toContain("[06502F02] FARMACIA DE EMERGENCIA");
    expect(text).toContain(`Pág. ${pages - 1} / ${pages - 1}`);
    expect(text).toContain("Pág. 1 / 1");
    expect(text).toContain("Fecha    01/12/2026 09:48AM");
    expect(text).toContain("FIRMA Y SELLO DEL RESPONSABLE O JEFE DE FARMACIA");
    expect(text).toContain("Stk Total");
  });

  it("nombre del archivo sin tildes", () => {
    expect(iciPdfFileName("202611", "06562 P.S. Ledoy")).toBe("ICI_2026-11_06562_P_S_Ledoy.pdf");
  });
});

describe("ICI en PDF: un PDF por farmacia y sus recetas", () => {
  it("las farmacias de cada establecimiento con ICI del mes, con la regla del stock", () => {
    const codes = ["06502F01", "06502F02", "06502F04", "06563F01", "06563F02", "06504"];
    const destinations = new Set(["06502", "06563F01", "06563F02", "06504"]);
    expect(sitePharmacies(codes, { destination: "06502", iciCode: "06502F01" }, destinations)).toEqual(["06502F01", "06502F02", "06502F04"]);
    // Un puesto que el almacén atiende aparte es de su propia fila.
    expect(sitePharmacies(codes, { destination: "06563F01", iciCode: "06563F01" }, destinations)).toEqual(["06563F01"]);
    expect(sitePharmacies(codes, { destination: "06563F02", iciCode: "06563F02" }, destinations)).toEqual(["06563F02"]);
    expect(sitePharmacies(codes, { destination: "06504", iciCode: "06504" }, destinations)).toEqual(["06504"]);
    expect(sitePharmacies(codes, { destination: "06504", iciCode: null }, destinations)).toEqual([]);
  });

  it("las recetas aunque TFORMATO traiga el código con otra forma que el TFORMDET", () => {
    const prescriptions = new Map([["202611|06504F01", { SIS: 229 }], ["202611|06562", { VENTA: 5 }]]);
    expect(prescriptionsFor(prescriptions, "202611", "06504")).toEqual({ SIS: 229 });
    expect(prescriptionsFor(prescriptions, "202611", "06562F01")).toEqual({ VENTA: 5 });
    expect(prescriptionsFor(prescriptions, "202611", "06562")).toEqual({ VENTA: 5 });
    expect(prescriptionsFor(prescriptions, "202610", "06562")).toBeUndefined();
    expect(prescriptionsFor(prescriptions, "202611", "06502F02")).toBeUndefined();
    expect(prescriptionsFor(undefined, "202611", "06562")).toBeUndefined();
  });
});
