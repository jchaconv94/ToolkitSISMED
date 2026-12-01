import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { bookDate, parseBookKey, readImeBook } from "./imeBook";
import { imeMonth } from "./imeCalc";

const IME_HEAD = [
  "COD. UNICO", "SERIE BOLETAS", "DEL:", "AL:", "VENTA", "DEMANDA", "EXONERADOS", "EXTERNAS", "E - 90%", "SALDO 90%",
  "E - 10%", "SALDO 10%", "RECETAS POR DEMANDA EMITIDAS", "RECETAS POR SIS EMITIDAS", "RECETAS POR INTERV SANIT EMITIDAS",
  "RECETAS POR EXONERACIONES EMITIDAS", "RECETAS POR DONACIONES EMITIDAS", "RECETAS POR DEMANDA DISPENSADAS",
  "RECETAS POR SIS DISPENSADAS", "RECETAS POR INTERV SANIT DISPENSADAS", "RECETAS POR EXONERACIONES DISPENSADAS",
  "RECETAS POR DONACIONES DISPENSADAS", "CONSUMO VALORADO SIS", "REEMBOLSO PENDIENTE SIS", "CONSUMO VALORADO INTER. SANT.",
  "REEMBOLSO PENDIENTE INTER. SANIT", "MESES REGULARIZADOS", "DEUDA",
];

/** Un libro INFOSISMED de prueba, con las hojas como las deja la macro (lo último arriba). */
const book = () => {
  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: unknown[][]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  add("IME", [["REGISTRAR INFORME DE MOVIMIENTO ECONÓMICO"]]);
  add("DATOS_IME", [
    IME_HEAD,
    ["06515OCTUBRE2026", 107, 13595, 13598, 0, 4, 0, 0, 0, 39886.81000000001, 0, 9003.909999999998, 4, 331, 146, 0, 0, 4, 331, 146, 0, 0, 6216.25, 85430.18, 0, 0, "", "238.30"],
    ["06515SETIEMBRE2026", 107, 13590, 13594, 779.6, 5, 1, 0, 0, 39886.81, 0, 9003.91, 4, 300, 120, 0, 0, 4, 300, 120, 0, 0, 5993.77, 83536.54, 0, 0, "Se depositó S/.500 de SETIEMBRE y se regularizó: S/.279.6 de AGOSTO", null],
    ["06518SETIEMBRE2026", 187, 184, 185, 0, 2, 0, 0, 0, 6473.54, 0, 6666.89, 2, 187, 32, 0, 0, 2, 187, 32, 0, 0, 3768.01, 48958.09, 0, 0, "", "31,50"],
    ["texto que no es una clave"],
  ]);
  add("DATOS_T6", [
    ["COD. UNICO", "FECHA", "PAPELETA DEPOSITO", "IMPORTE", "DEUDA"],
    ["06515OCTUBRE20261", "No deposito", "No deposito", 0, null],
    ["06515SETIEMBRE20262", "25/09/26", "220010672", 279.6, null],
    ["06515SETIEMBRE20261", 46275, 260015482, 500, null],
    ["06518SETIEMBRE20261", "No venta", "No venta", 0, null],
    ["06599SETIEMBRE20261", "01/09/2026", "1", 5, null],
  ]);
  add("DATOS_ABASTECIMIENTO", [
    ["COD. UNICO", "FECHA", "GUÍA  DE REMISIÓN", "IMPORTE"],
    ["06515OCTUBRE20262", "17/11/2026", "0001994", 2014.2],
    ["06515OCTUBRE20261", "10/0872023", "0001992", 2308.41],
    ["06515SETIEMBRE20261", "16/09 - 20/09", "varias", 3599.42],
    [null, null, null, null],
  ]);
  add("DATOS BIENES Y SERVICIOS", [["COD. UNICO", "FECHA", "PARTIDA", "DETALLE DEL GASTO", "DOCUMENTO FUENTE", "IMPORTE"]]);
  add("PORCONCEPTO DE SIS-INTERVENSION", [["COD. UNICO", "FECHA", "N° de Documento", "SIS", "INTV.SANIT."]]);
  add("ESTABLECIMIENTOS", [
    ["CODIGO", "ESTABLECIMIENTO", "MICRO RED", "RESPONSABLE DE FARMACIA"],
    ["06515", "P.S. EJEMPLO", "MR BELLAVISTA", null],
    ["06518", "P.S. OTRO", "MR SAN RAFAEL", null],
  ]);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
};

describe("IME: lectura del libro INFOSISMED", () => {
  it("claves del libro", () => {
    expect(parseBookKey("06515NOVIEMBRE2026")).toEqual({ site: "06515", period: "2026-11", line: 0 });
    expect(parseBookKey("06515SETIEMBRE202612")).toEqual({ site: "06515", period: "2026-09", line: 12 });
    expect(parseBookKey("06515SEPTIEMBRE2026")).toEqual({ site: "06515", period: "2026-09", line: 0 });
    expect(parseBookKey("COD. UNICO")).toBeNull();
  });

  it("fechas como las guarda el libro", () => {
    expect(bookDate(46300)).toBe("2026-10-05");
    expect(bookDate("05/10/2026")).toBe("2026-10-05");
    expect(bookDate("5/1/26")).toBe("2026-01-05");
    expect(bookDate("10/0872023")).toBe("2023-08-10");
    expect(bookDate("06/21 - 12/21")).toBe("06/21 - 12/21");
    expect(bookDate("varias")).toBe("varias");
  });

  it("lee los meses con sus saldos, depósitos, guías y casos de no venta y no depósito", () => {
    const result = readImeBook(book());
    expect(result.months.map((m) => `${m.site} ${m.period}`)).toEqual(["06515 2026-09", "06515 2026-10", "06518 2026-09"]);
    expect(result.orphans).toBe(1);
    expect(result.sites).toEqual([
      { code: "06515", name: "P.S. EJEMPLO", microred: "MR BELLAVISTA" },
      { code: "06518", name: "P.S. OTRO", microred: "MR SAN RAFAEL" },
    ]);

    const [setiembre, octubre, otro] = result.months;
    expect(setiembre.boletas).toEqual({ serie: "107", del: 13590, al: 13594, demanda: 5, anuladas: 1, externas: 0 });
    expect(setiembre.venta).toBe(779.6);
    expect(setiembre.depositos).toEqual([
      { fecha: "2026-09-10", numero: "260015482", importe: 500 },
      { fecha: "2026-09-25", numero: "220010672", importe: 279.6 },
    ]);
    expect(setiembre.guias).toEqual([{ fecha: "16/09 - 20/09", numero: "varias", importe: 3599.42 }]);
    expect(setiembre.regularizacion).toContain("se regularizó");
    expect(setiembre.emitidas).toEqual({ demanda: 4, sis: 300, interv: 120, exoneraciones: 0, donaciones: 0 });
    expect(setiembre.balances).toEqual({ saldo90: 39886.81, saldo10: 9003.91, reembolsoSis: 83536.54, reembolsoInterv: 0, deudas: [] });

    expect(octubre.noDeposito).toBe(true);
    expect(octubre.depositos).toEqual([]);
    expect(octubre.balances.saldo90).toBe(39886.81);
    expect(octubre.balances.deudas).toEqual([{ period: "2026-10", amount: 238.3 }]);
    expect(octubre.guias.map((g) => g.numero)).toEqual(["0001992", "0001994"]);
    expect(octubre.guias[0].fecha).toBe("2023-08-10");

    expect(otro.noVenta).toBe(true);
    expect(otro.balances.deudas).toEqual([{ period: "2026-09", amount: 31.5 }]);
  });

  it("el cálculo de la web reproduce el mes siguiente del libro", () => {
    const [setiembre, octubre] = readImeBook(book()).months;
    const r = imeMonth(setiembre.balances, {
      depositos: octubre.depositos, ventaSismed: null, consumoSis: octubre.consumoSis, consumoInterv: octubre.consumoInterv,
      exoneracion90: octubre.exoneracion90, exoneracion10: octubre.exoneracion10, guias: octubre.guias, gastos: [], fondos: [],
    });
    expect(r.balances.saldo90).toBe(octubre.balances.saldo90);
    expect(r.balances.saldo10).toBe(octubre.balances.saldo10);
    expect(r.balances.reembolsoSis).toBe(octubre.balances.reembolsoSis);
  });

  it("avisa si el archivo no es un libro con el IME", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["x"]]), "Hoja1");
    expect(() => readImeBook(new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })))).toThrow(/DATOS_IME/);
  });
});
