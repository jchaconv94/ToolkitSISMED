import { describe, expect, it } from "vitest";
import {
  boletasEmitidas, countsForIme, imeChain, imeMonth, periodLabel, previousPeriod, recetasPorDemanda,
  type ImeBalances, type ImeInputs,
} from "./imeCalc";

const inputs = (over: Partial<ImeInputs> = {}): ImeInputs => ({
  depositos: [], ventaSismed: null, consumoSis: 0, consumoInterv: 0, exoneracion90: 0, exoneracion10: 0,
  guias: [], gastos: [], fondos: [], ...over,
});
const prev: ImeBalances = { saldo90: 39185.17, saldo10: 8925.95, reembolsoSis: 81142.19, reembolsoInterv: 0, deuda: 0 };

describe("IME: un mes como el libro INFOSISMED", () => {
  it("la venta es lo depositado; el 90 % y el 10 % suben con ella y las guías bajan el reembolso SIS", () => {
    // 06515, setiembre 2026, con las cifras del libro.
    const r = imeMonth(prev, inputs({
      depositos: [{ fecha: "2026-09-10", numero: "1", importe: 500 }, { fecha: "2026-09-25", numero: "2", importe: 279.6 }],
      consumoSis: 5993.77,
      guias: [{ fecha: "2026-09-16", numero: "0001", importe: 3599.42 }],
    }));
    expect(r.venta).toBe(779.6);
    expect(r.bloque90).toMatchObject({ anterior: 39185.17, demanda: 701.64, resta: 0, saldo: 39886.81 });
    expect(r.bloque10).toMatchObject({ demanda: 77.96, saldo: 9003.91 });
    expect(r.reembolsoSis).toMatchObject({ anterior: 81142.19, consumo: 5993.77, total: 87135.96, entregado: 3599.42, saldo: 83536.54 });
    expect(r.saldoTotal).toBe(48890.72);
    expect(r.balances).toMatchObject({ saldo90: 39886.81, saldo10: 9003.91, reembolsoSis: 83536.54 });
  });

  it("el 10 % baja con los gastos de bienes y servicios; el 90 % no baja", () => {
    const r = imeMonth(prev, inputs({
      depositos: [{ fecha: "x", numero: "1", importe: 100 }],
      gastos: [{ fecha: "2026-09-02", partida: "2.3.1", detalle: "Útiles", documento: "F001-1", importe: 25.5 }],
    }));
    expect(r.bloque10.resta).toBe(25.5);
    expect(r.bloque10.saldo).toBe(8910.45);
    expect(r.bloque90.saldo).toBe(39275.17);
  });

  it("los fondos de la DISA entran 90 % y 10 % y no tocan el reembolso", () => {
    const r = imeMonth(ZERO(), inputs({ fondos: [{ fecha: "2026-09-01", documento: "Of. 12", sis: 1000, interv: 200 }] }));
    expect(r.bloque90).toMatchObject({ fondoSis: 900, fondoInterv: 180, saldo: 1080 });
    expect(r.bloque10).toMatchObject({ fondoSis: 100, fondoInterv: 20, saldo: 120 });
    expect(r.reembolsoSis.saldo).toBe(0);
  });

  it("la deuda es la venta del SISMED que falta depositar, y la regularización la baja", () => {
    const noviembre = imeMonth(prev, inputs({ ventaSismed: 57.4 }));
    expect(noviembre.deuda).toMatchObject({ anterior: 0, ventaSismed: 57.4, depositado: 0, saldo: 57.4 });
    const diciembre = imeMonth(noviembre.balances, inputs({
      ventaSismed: 300,
      depositos: [{ fecha: "x", numero: "1", importe: 300 }, { fecha: "x", numero: "2", importe: 57.4, regulariza: "2026-11" }],
    }));
    expect(diciembre.venta).toBe(357.4);
    expect(diciembre.regularizado).toBe(57.4);
    expect(diciembre.deuda.saldo).toBe(0);
  });

  it("sin venta del SISMED la deuda queda como venía", () => {
    expect(imeMonth({ ...prev, deuda: 12.5 }, inputs()).deuda.saldo).toBe(12.5);
  });
});

const ZERO = (): ImeBalances => ({ saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deuda: 0 });

describe("IME: cadena de meses", () => {
  it("parte de los saldos guardados (importados) y calcula los meses siguientes", () => {
    const steps = imeChain([
      { period: "2027-01", inputs: inputs({ depositos: [{ fecha: "x", numero: "1", importe: 100 }] }) },
      { period: "2026-12", stored: prev },
      { period: "2027-02", inputs: inputs({ consumoSis: 10 }) },
    ]);
    expect(steps.map((s) => s.period)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect("balances" in steps[1] && steps[1].balances.saldo90).toBe(39275.17);
    expect("balances" in steps[2] && steps[2].balances).toMatchObject({ saldo90: 39275.17, reembolsoSis: 81152.19 });
  });

  it("si falta el mes anterior no calcula (el libro lo tomaba como 0 sin avisar)", () => {
    const steps = imeChain([{ period: "2026-12", stored: prev }, { period: "2027-02", inputs: inputs() }]);
    expect(steps[1]).toEqual({ period: "2027-02", missingPrevious: "2027-01" });
  });

  it("corregir un mes cambia los siguientes", () => {
    const enero = (importe: number) => imeChain([
      { period: "2026-12", stored: prev },
      { period: "2027-01", inputs: inputs({ depositos: [{ fecha: "x", numero: "1", importe }] }) },
      { period: "2027-02", inputs: inputs() },
    ]);
    const a = enero(100)[2];
    const b = enero(200)[2];
    expect("balances" in a && "balances" in b && b.balances.saldo90 - a.balances.saldo90).toBeCloseTo(90);
  });

  it("el primer mes puede partir de un saldo inicial", () => {
    const steps = imeChain([{ period: "2027-01", inputs: inputs() }], { before: "2026-12", balances: prev });
    expect("balances" in steps[0] && steps[0].balances.saldo90).toBe(prev.saldo90);
  });
});

describe("IME: periodos, boletas y guías", () => {
  it("periodos", () => {
    expect(previousPeriod("2027-01")).toBe("2026-12");
    expect(previousPeriod("2026-10")).toBe("2026-09");
    expect(periodLabel("2026-09")).toBe("setiembre 2026");
  });

  it("boletas y recetas por demanda", () => {
    expect(boletasEmitidas(13595, 13598)).toBe(4);
    expect(boletasEmitidas(0, 0)).toBe(0);
    expect(recetasPorDemanda(13595, 13598, 1)).toBe(3);
    expect(recetasPorDemanda(0, 0, 2)).toBe(0);
  });

  it("solo las guías de referencia SISMED entran al IME", () => {
    const guide = (referencia?: string) => ({ fecha: "", numero: "", importe: 1, referencia });
    expect(countsForIme(guide("SISMED"))).toBe(true);
    expect(countsForIme(guide("Reposición SISMED octubre"))).toBe(true);
    expect(countsForIme(guide("ESTRATEGIA TBC"))).toBe(false);
    expect(countsForIme(guide("TRANSFERENCIA DE 06502"))).toBe(false);
    expect(countsForIme(guide(""))).toBe(false);
    expect(countsForIme(guide())).toBe(true);
  });
});
