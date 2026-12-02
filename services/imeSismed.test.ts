import { describe, expect, it } from "vitest";
import { openDbf } from "./dbfFile";
import { buildDbf } from "./dbfTestUtils";
import { ImeSismedError, readImeSismed, sismedPeriods } from "./imeSismed";
import { guideInIme } from "./imeCalc";

const tformdet = (rows: Array<Record<string, string | number>>) => openDbf(buildDbf([
  ["CODIGO_PRE", "C", 10], ["ANNOMES", "C", 6], ["CODIGO_MED", "C", 6], ["VENTA", "N", 10, 2], ["SIS", "N", 10, 2], ["INTERSAN", "N", 10, 2], ["PRECIO", "N", 12, 6],
], rows));

const tformato = (rows: Array<Record<string, string | number>>) => openDbf(buildDbf([
  ["CODIGO_PRE", "C", 10], ["ANNOMES", "C", 6], ["TIPSUM", "C", 1], ["REC_VTAS", "N", 8], ["REC_SIS", "N", 8], ["REC_INTS", "N", 8], ["REC_EXO", "N", 8],
], rows));

const tmovim = (rows: Array<Record<string, string | number>>) => openDbf(buildDbf([
  ["MOVNUMERO", "C", 10], ["MOVCODITIP", "C", 1], ["MOVSITUA", "C", 1], ["ALMCODIORG", "C", 10], ["ALMCODIDST", "C", 10], ["ALMDSTVIR", "C", 12],
  ["MOVNUMEDCO", "C", 12], ["MOVFECHREG", "D", 8], ["MOVREFE", "C", 40],
], rows));

const tmovimdet = (rows: Array<Record<string, string | number>>) => openDbf(buildDbf([
  ["MOVNUMERO", "C", 10], ["MOVCODITIP", "C", 1], ["MOVTOTAL", "N", 12, 2],
], rows));

const ICI = tformdet([
  { CODIGO_PRE: "06515", ANNOMES: "202701", CODIGO_MED: "00143", VENTA: 10, SIS: 100, INTERSAN: 4, PRECIO: 0.5 },
  { CODIGO_PRE: "06515F02", ANNOMES: "202701", CODIGO_MED: "00200", VENTA: 3, SIS: 0, INTERSAN: 0, PRECIO: 12.25 },
  { CODIGO_PRE: "06518", ANNOMES: "202701", CODIGO_MED: "00143", VENTA: 999, SIS: 0, INTERSAN: 0, PRECIO: 1 },
  { CODIGO_PRE: "06515", ANNOMES: "202612", CODIGO_MED: "00143", VENTA: 50, SIS: 0, INTERSAN: 0, PRECIO: 1 },
]);

describe("IME: lo que se lee del SISMED del establecimiento", () => {
  it("venta y consumos valorizados de todas sus farmacias y puestos, solo del mes", () => {
    const r = readImeSismed({ tformdet: ICI }, "06515", "2027-01", new Date("2027-02-04T09:12:00Z"));
    expect(r.venta).toBe(41.75);
    expect(r.sis).toBe(50);
    expect(r.interv).toBe(2);
    expect(r.leidoEl).toBe("2027-02-04T09:12:00.000Z");
    expect(r.avisos).toHaveLength(2);
  });

  it("recetas de TFORMATO, sumadas de sus farmacias y tipos de suministro", () => {
    const r = readImeSismed({
      tformdet: ICI,
      tformato: tformato([
        { CODIGO_PRE: "06515F01", ANNOMES: "202701", TIPSUM: "S", REC_VTAS: 12, REC_SIS: 300, REC_INTS: 60, REC_EXO: 1 },
        { CODIGO_PRE: "06515F01", ANNOMES: "202701", TIPSUM: "D", REC_VTAS: 0, REC_SIS: 3, REC_INTS: 7, REC_EXO: 0 },
        { CODIGO_PRE: "06515F02", ANNOMES: "202701", TIPSUM: "S", REC_VTAS: 3, REC_SIS: 0, REC_INTS: 0, REC_EXO: 0 },
        { CODIGO_PRE: "06515F01", ANNOMES: "202612", TIPSUM: "S", REC_VTAS: 99, REC_SIS: 0, REC_INTS: 0, REC_EXO: 0 },
      ]),
    }, "06515", "2027-01");
    expect(r.recetas).toEqual({ demanda: 15, sis: 303, interv: 67, exoneraciones: 1, donaciones: 0 });
    expect(r.ventas).toBe(15);
  });

  it("guías de ingreso del almacén del mes, juntas por número, con su referencia (entran las SISMED)", () => {
    const r = readImeSismed({
      tformdet: ICI,
      tmovim: tmovim([
        { MOVNUMERO: "E1", MOVCODITIP: "E", MOVSITUA: "1", ALMCODIORG: "030A00", ALMCODIDST: "06515", MOVNUMEDCO: "0002100", MOVFECHREG: "2027-01-08", MOVREFE: "SISMED ENERO" },
        { MOVNUMERO: "E2", MOVCODITIP: "E", MOVSITUA: "1", ALMCODIORG: "030A00", ALMCODIDST: "06515", MOVNUMEDCO: "0002100", MOVFECHREG: "2027-01-09", MOVREFE: "SISMED ENERO" },
        { MOVNUMERO: "E3", MOVCODITIP: "E", MOVSITUA: "1", ALMCODIORG: "030A00", ALMCODIDST: "06515", MOVNUMEDCO: "0002140", MOVFECHREG: "2027-01-19", MOVREFE: "ESTRATEGIA TBC" },
        { MOVNUMERO: "E4", MOVCODITIP: "E", MOVSITUA: "1", ALMCODIORG: "06515F01", ALMCODIDST: "06515F02", MOVNUMEDCO: "0000007", MOVFECHREG: "2027-01-10", MOVREFE: "" },
        { MOVNUMERO: "E5", MOVCODITIP: "E", MOVSITUA: "0", ALMCODIORG: "030A00", ALMCODIDST: "06515", MOVNUMEDCO: "0002150", MOVFECHREG: "2027-01-20", MOVREFE: "SISMED" },
        { MOVNUMERO: "E6", MOVCODITIP: "E", MOVSITUA: "1", ALMCODIORG: "030A00", ALMCODIDST: "06515", MOVNUMEDCO: "0002090", MOVFECHREG: "2026-12-29", MOVREFE: "SISMED" },
        { MOVNUMERO: "S1", MOVCODITIP: "S", MOVSITUA: "1", ALMCODIORG: "06515", ALMCODIDST: "030A00", MOVNUMEDCO: "0000001", MOVFECHREG: "2027-01-12", MOVREFE: "SISMED" },
      ]),
      tmovimdet: tmovimdet([
        { MOVNUMERO: "E1", MOVCODITIP: "E", MOVTOTAL: 1000 },
        { MOVNUMERO: "E1", MOVCODITIP: "E", MOVTOTAL: 212.05 },
        { MOVNUMERO: "E2", MOVCODITIP: "E", MOVTOTAL: 1000 },
        { MOVNUMERO: "E3", MOVCODITIP: "E", MOVTOTAL: 500 },
        { MOVNUMERO: "S1", MOVCODITIP: "S", MOVTOTAL: 7 },
      ]),
    }, "06515", "2027-01");
    // Van todas con su referencia; la de Estrategia no entra al IME salvo que se cambie a mano.
    expect(r.guias).toEqual([
      { fecha: "2027-01-08", numero: "0002100", importe: 2212.05, referencia: "SISMED ENERO" },
      { fecha: "2027-01-19", numero: "0002140", importe: 500, referencia: "ESTRATEGIA TBC" },
    ]);
    expect(r.guias.map(guideInIme)).toEqual([true, false]);
    expect(guideInIme({ ...r.guias[1], ime: true })).toBe(true);
    expect(guideInIme({ ...r.guias[0], ime: false })).toBe(false);
    expect(r.otrasGuias).toBe(1);
  });

  it("sin el ICI del mes dice cuál es el último que tiene", () => {
    expect(() => readImeSismed({ tformdet: ICI }, "06515", "2027-02")).toThrow(ImeSismedError);
    expect(() => readImeSismed({ tformdet: ICI }, "06515", "2027-02")).toThrow(/no está el ICI de febrero 2027 .*el último ICI que tiene es el de enero 2027/);
    expect(() => readImeSismed({ tformdet: ICI }, "06515", "2026-11")).toThrow(/tiene ICI de otros meses \(el último, de enero 2027\), pero no el de noviembre 2026/);
  });

  it("si el SISMED es de otros establecimientos, dice cuáles trae", () => {
    expect(() => readImeSismed({ tformdet: ICI }, "06999", "2027-01")).toThrow(/ningún ICI de su establecimiento \(06999\): trae los de 06515, 06518\. Es la carpeta de otro SISMED/);
  });

  it("los meses que trae el TFORMDET para el establecimiento", () => {
    expect(sismedPeriods(ICI, "06515")).toEqual(["2027-01", "2026-12"]);
    expect(sismedPeriods(ICI, "06999")).toEqual([]);
  });
});
