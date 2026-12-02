import { describe, expect, it } from "vitest";
import {
  applyDeposits, boletasUsadas, checkBoletas, checkDeposits, checkExpenses, countsForIme, imeChain, imeMonth, issueFact,
  nextPeriod, periodLabel, previousPeriod, ventasPorBoletas,
  type ImeBalances, type ImeDeposit, type ImeInputs,
} from "./imeCalc";

const inputs = (over: Partial<ImeInputs> = {}): ImeInputs => ({
  depositos: [], ventaSismed: null, consumoSis: 0, consumoInterv: 0, exoneracion90: 0, exoneracion10: 0,
  guias: [], gastos: [], fondos: [], ...over,
});
const prev: ImeBalances = { saldo90: 39185.17, saldo10: 8925.95, reembolsoSis: 81142.19, reembolsoInterv: 0, deudas: [] };
const t6 = (importe: number, numero = "260015482", fecha = "2027-01-31"): ImeDeposit => ({ fecha, numero, importe });
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe("IME: un mes como el libro INFOSISMED", () => {
  it("la venta es lo depositado; el 90 % y el 10 % suben con ella y las guías bajan el reembolso SIS", () => {
    // 06515, setiembre 2026, con las cifras del libro.
    const r = imeMonth(prev, inputs({
      depositos: [t6(500, "1"), t6(279.6, "2")],
      consumoSis: 5993.77,
      guias: [{ fecha: "2026-09-16", numero: "0001", importe: 3599.42 }],
    }));
    expect(r.venta).toBe(779.6);
    expect(r.bloque90).toMatchObject({ anterior: 39185.17, demanda: 701.64, resta: 0, saldo: 39886.81 });
    expect(r.bloque10).toMatchObject({ demanda: 77.96, saldo: 9003.91 });
    expect(r.reembolsoSis).toMatchObject({ anterior: 81142.19, consumo: 5993.77, total: 87135.96, entregado: 3599.42, saldo: 83536.54 });
    expect(r.saldoTotal).toBe(48890.72);
  });

  it("el 10 % baja con los gastos de bienes y servicios; el 90 % no baja", () => {
    const r = imeMonth(prev, inputs({
      depositos: [t6(100)],
      gastos: [{ fecha: "2026-09-02", partida: "2.3.1", detalle: "Útiles", documento: "F001-1", importe: 25.5 }],
    }));
    expect(r.bloque10.resta).toBe(25.5);
    expect(r.bloque10.saldo).toBe(8910.45);
    expect(r.bloque90.saldo).toBe(39275.17);
  });

  it("los fondos de la DISA entran 90 % y 10 % y no tocan el reembolso", () => {
    const zero: ImeBalances = { saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] };
    const r = imeMonth(zero, inputs({ fondos: [{ fecha: "2026-09-01", documento: "Of. 12", sis: 1000, interv: 200 }] }));
    expect(r.bloque90).toMatchObject({ fondoSis: 900, fondoInterv: 180, saldo: 1080 });
    expect(r.bloque10).toMatchObject({ fondoSis: 100, fondoInterv: 20, saldo: 120 });
    expect(r.reembolsoSis.saldo).toBe(0);
  });
});

describe("IME: lo que falta depositar (casos reales)", () => {
  const pays = (importe: number, paga: { period: string; amount: number }[], numero = "1"): ImeDeposit => ({ ...t6(importe, numero), paga });

  it("vendió y no depositó: toda la venta queda como deuda", () => {
    const d = applyDeposits([], "2027-01", 845.2, []);
    expect(d.pendientes).toEqual([{ period: "2027-01", amount: 845.2 }]);
    expect(d.saldo).toBe(845.2);
  });

  it("un T6 sin reparto paga la venta del mes: vendió 10 y depositó 9, debe 1", () => {
    const d = applyDeposits([], "2027-01", 10, [t6(9)]);
    expect(d.pagado).toEqual([{ period: "2027-01", amount: 9 }]);
    expect(d.pendientes).toEqual([{ period: "2027-01", amount: 1 }]);
  });

  it("vendió, pero el T6 solo pagó la deuda del mes pasado: la venta del mes queda debiendo", () => {
    const d = applyDeposits([{ period: "2026-12", amount: 57.4 }], "2027-01", 312.4, [pays(57.4, [{ period: "2026-12", amount: 57.4 }])]);
    expect(d.pagado).toEqual([{ period: "2026-12", amount: 57.4 }]);
    expect(d.pendientes).toEqual([{ period: "2027-01", amount: 312.4 }]);
  });

  it("cada T6 dice qué paga: una deuda vieja puede seguir sin pagarse", () => {
    const deudas = [{ period: "2026-12", amount: 120 }, { period: "2026-10", amount: 57.4 }, { period: "2026-11", amount: 31.5 }];
    const d = applyDeposits(deudas, "2027-01", 200, [
      pays(151.5, [{ period: "2026-11", amount: 31.5 }, { period: "2026-12", amount: 120 }], "1"),
      t6(200, "2"),
    ]);
    expect(d.anteriores.map((x) => x.period)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(d.porDepositar).toBe(408.9);
    expect(d.pagado).toEqual([{ period: "2026-11", amount: 31.5 }, { period: "2026-12", amount: 120 }, { period: "2027-01", amount: 200 }]);
    expect(d.pendientes).toEqual([{ period: "2026-10", amount: 57.4 }]);
    expect(d.depositado).toBe(351.5);
  });

  it("sin venta, el T6 paga una deuda; sin venta ni deuda no hay nada que depositar", () => {
    expect(applyDeposits([{ period: "2026-12", amount: 20 }], "2027-01", 0, [pays(20, [{ period: "2026-12", amount: 20 }])])).toMatchObject({ pendientes: [], saldo: 0, deMas: 0 });
    expect(applyDeposits([], "2027-01", 0, [])).toMatchObject({ porDepositar: 0, pendientes: [], deMas: 0 });
  });

  it("lo pagado de más, o a un mes que no se debía, queda aparte", () => {
    expect(applyDeposits([], "2027-01", 100, [t6(110)]).deMas).toBe(10);
    expect(applyDeposits([], "2027-01", 100, [pays(30, [{ period: "2026-09", amount: 30 }])])).toMatchObject({ deMas: 30, saldo: 100 });
  });

  it("en el IME, lo que pagó deudas viejas es lo regularizado y los saldos guardan lo que sigue debiendo", () => {
    const r = imeMonth({ ...prev, deudas: [{ period: "2026-12", amount: 57.4 }] }, inputs({
      ventaSismed: 300,
      depositos: [pays(320, [{ period: "2026-12", amount: 57.4 }, { period: "2027-01", amount: 262.6 }])],
    }), "2027-01");
    expect(r.venta).toBe(320);
    expect(r.regularizado).toBe(57.4);
    expect(r.balances.deudas).toEqual([{ period: "2027-01", amount: 37.4 }]);
  });
});

describe("IME: boletas", () => {
  const boletas = (del: number, al: number, anuladas = 0, serie = "107") => ({ rangos: [{ serie, del, al }], anuladas });
  const last = { serie: "107", al: 13629 };

  it("siguen a la última del mes pasado y coinciden con las ventas del SISMED", () => {
    expect(checkBoletas(boletas(13630, 13644), 15, last)).toEqual([]);
    expect(boletasUsadas(boletas(13630, 13644))).toBe(15);
    expect(ventasPorBoletas(boletas(13630, 13649, 5))).toBe(15);
    expect(checkBoletas(boletas(13630, 13649, 5), 15, last)).toEqual([]);
  });

  it("un salto en la numeración pide explicación", () => {
    const [issue] = checkBoletas(boletas(13632, 13644), 13, last);
    expect(issue).toMatchObject({ code: "boletas-salto", level: "explain" });
    expect(issue.message).toContain("13630 a 13631");
    expect(issue.reasons).toContain("Se perdió el talonario");
    expect(checkBoletas(boletas(13631, 13644), 14, last)[0].message).toContain("Falta la boleta 13630");
  });

  it("empezar en una boleta ya usada es un error", () => {
    expect(checkBoletas(boletas(13620, 13644), 25, last)).toMatchObject([{ code: "boletas-ya-usadas", level: "error" }]);
  });

  it("otra serie pide explicación", () => {
    expect(codes(checkBoletas(boletas(1, 15, 0, "108"), 15, last))).toEqual(["boletas-serie-nueva"]);
  });

  it("boletas que no coinciden con las ventas del SISMED piden explicación", () => {
    const [issue] = checkBoletas(boletas(13630, 13649, 5), 14, last);
    expect(issue).toMatchObject({ code: "boletas-no-coinciden", level: "explain" });
    expect(issue.message).toBe("Usó 20 boletas y anuló 5: son 15 ventas, pero el SISMED registra 14. Explique la diferencia.");
  });

  it("errores que hay que corregir", () => {
    expect(codes(checkBoletas(boletas(13644, 13630), 15, last))).toEqual(["boletas-orden-0"]);
    expect(codes(checkBoletas(boletas(13630, 13634, 6), 0, last))).toEqual(["boletas-anuladas"]);
    expect(codes(checkBoletas(boletas(0, 0), 3, last))).toEqual(["boletas-numero-0"]);
    expect(codes(checkBoletas({ rangos: [], anuladas: 0 }, 3, last))).toEqual(["boletas-faltan"]);
    expect(codes(checkBoletas({ rangos: [{ serie: "107", del: 13630, al: 13640 }, { serie: "107", del: 13640, al: 13650 }], anuladas: 0 }, 21, last))).toEqual(["boletas-repetidas"]);
  });

  it("sin ventas no hacen falta boletas; el primer mes no tiene con qué seguir", () => {
    expect(checkBoletas({ rangos: [], anuladas: 0 }, 0, last)).toEqual([]);
    expect(checkBoletas(boletas(50, 64), 15, null)).toEqual([]);
  });

  it("dos series en el mes: la que continúa se revisa con el mes pasado", () => {
    const two = { rangos: [{ serie: "107", del: 13630, al: 13650 }, { serie: "108", del: 1, al: 4 }], anuladas: 0 };
    expect(checkBoletas(two, 25, last)).toEqual([]);
  });
});

describe("IME: depósitos (T6)", () => {
  const opts = { today: "2027-02-05" };
  const deuda = (depositos: ImeDeposit[], venta = 345.2, anteriores = [{ period: "2026-12", amount: 57.4 }]) => applyDeposits(anteriores, "2027-01", venta, depositos);
  const check = (depositos: ImeDeposit[], o: Parameters<typeof checkDeposits>[3] = opts, venta?: number) => checkDeposits(depositos, "2027-01", deuda(depositos, venta), o);

  it("completos, del mes y sin pasarse: sin observaciones", () => {
    expect(check([t6(300, "260015482", "2027-01-31"), t6(45.2, "260015483", "2027-02-03")])).toEqual([]);
  });

  it("errores que hay que corregir", () => {
    const issues = check([
      { fecha: "", numero: "", importe: 0 },
      { fecha: "2027-03-01", numero: "26-0015", importe: 10 },
      t6(10, "260015482"), t6(10, "260015482"),
    ], opts, 1000);
    expect(codes(issues)).toEqual(["t6-numero-0", "t6-importe-0", "t6-fecha-0", "t6-numero-1", "t6-fecha-1", "t6-repetido-3"]);
  });

  it("un T6 que ya está en el IME de otro mes es un error", () => {
    const usedElsewhere = new Map([["260015482", "diciembre 2026"]]);
    expect(check([t6(10)], { ...opts, usedElsewhere })).toMatchObject([{ code: "t6-usado-0", message: "El T6 260015482 ya está en el IME de diciembre 2026." }]);
  });

  it("fechas fuera del mes piden explicación", () => {
    expect(codes(check([t6(10, "1111", "2026-12-20")]))).toEqual(["t6-antes-0"]);
    expect(codes(check([t6(10, "1111", "2027-02-15")], { today: "2027-03-01" }))).toEqual(["t6-despues-0"]);
    expect(check([t6(10, "1111", "2027-02-10")], { today: "2027-03-01" })).toEqual([]);
  });

  it("depositar para el mes más de lo que se vendió pide explicación", () => {
    expect(check([t6(110)], opts, 100)).toMatchObject([{ code: "t6-de-mas", level: "explain" }]);
  });

  it("lo que dice que paga cada T6 tiene que cuadrar", () => {
    const split = (paga: { period: string; amount: number }[], importe = 100): ImeDeposit => ({ ...t6(importe), paga });
    expect(codes(check([split([{ period: "2026-12", amount: 57.4 }, { period: "2027-01", amount: 30 }])]))).toEqual(["t6-reparto-0"]);
    expect(codes(check([split([{ period: "2026-12", amount: 70 }, { period: "2027-01", amount: 30 }])]))).toEqual(["t6-paga-de-mas-2026-12"]);
    expect(codes(check([split([{ period: "2026-08", amount: 100 }])]))).toEqual(["t6-sin-deuda-0-2026-08"]);
    expect(check([split([{ period: "2026-12", amount: 57.4 }, { period: "2027-01", amount: 42.6 }])])).toEqual([]);
  });
});

describe("IME: explicaciones", () => {
  it("el hecho sin la pregunta, para la lista de explicaciones", () => {
    const [issue] = checkBoletas({ rangos: [{ serie: "107", del: 1, al: 3 }], anuladas: 0 }, 2, null);
    expect(issueFact(issue)).toBe("Usó 3 boletas: son 3 ventas, pero el SISMED registra 2.");
    const [early] = checkDeposits([t6(10, "1111", "2026-12-20")], "2027-01", applyDeposits([], "2027-01", 10, []), { today: "2027-02-05" });
    expect(issueFact(early)).toBe("T6 1 es del 20/12/2026, antes de enero.");
  });
});

describe("IME: gastos del 10 %", () => {
  const gasto = { fecha: "2027-01-20", partida: "2.3.1 5.1 2", detalle: "Papel bond", documento: "B001-4521", importe: 86.5 };

  it("completos y con saldo", () => {
    expect(checkExpenses([gasto], "2027-01", 6034.2)).toEqual([]);
  });

  it("incompletos, fuera del mes o sin saldo", () => {
    expect(codes(checkExpenses([{ ...gasto, detalle: "", documento: "", importe: 0, fecha: "" }], "2027-01", 100))).toEqual(["gasto-detalle-0", "gasto-documento-0", "gasto-importe-0", "gasto-fecha-0"]);
    expect(codes(checkExpenses([{ ...gasto, fecha: "2026-12-30" }], "2027-01", 100))).toEqual(["gasto-fecha-0"]);
    expect(codes(checkExpenses([gasto], "2027-01", 50))).toEqual(["gasto-sin-saldo"]);
  });
});

describe("IME: cadena de meses", () => {
  it("parte de los saldos guardados (importados) y calcula los meses siguientes", () => {
    const steps = imeChain([
      { period: "2027-01", inputs: inputs({ ventaSismed: 100, depositos: [t6(100)] }) },
      { period: "2026-12", stored: { ...prev, deudas: [{ period: "2026-12", amount: 20 }] } },
      { period: "2027-02", inputs: inputs({ ventaSismed: 0, consumoSis: 10 }) },
    ]);
    expect(steps.map((s) => s.period)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect("balances" in steps[1] && steps[1].balances).toMatchObject({ saldo90: 39275.17, deudas: [{ period: "2026-12", amount: 20 }] });
    expect("balances" in steps[2] && steps[2].balances).toMatchObject({ saldo90: 39275.17, reembolsoSis: 81152.19 });
  });

  it("si falta el mes anterior no calcula (el libro lo tomaba como 0 sin avisar)", () => {
    const steps = imeChain([{ period: "2026-12", stored: prev }, { period: "2027-02", inputs: inputs() }]);
    expect(steps[1]).toEqual({ period: "2027-02", missingPrevious: "2027-01" });
  });

  it("corregir un mes cambia los siguientes", () => {
    const enero = (importe: number) => imeChain([
      { period: "2026-12", stored: prev },
      { period: "2027-01", inputs: inputs({ depositos: [t6(importe)] }) },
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

describe("IME: periodos y guías", () => {
  it("periodos", () => {
    expect(previousPeriod("2027-01")).toBe("2026-12");
    expect(nextPeriod("2026-12")).toBe("2027-01");
    expect(periodLabel("2026-09")).toBe("setiembre 2026");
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

describe("IME: guías que entran al IME", () => {
  it("entran las SISMED; las demás solo si se marcan, y una SISMED se puede sacar", async () => {
    const { imeMonth, ZERO_BALANCES } = await import("./imeCalc");
    const base = { depositos: [], ventaSismed: 0, consumoSis: 0, consumoInterv: 0, exoneracion90: 0, exoneracion10: 0, gastos: [], fondos: [] };
    const guias = [
      { fecha: "2027-01-08", numero: "1", importe: 100, referencia: "SISMED ENERO" },
      { fecha: "2027-01-19", numero: "2", importe: 50, referencia: "ESTRATEGIA TBC" },
    ];
    expect(imeMonth(ZERO_BALANCES, { ...base, guias }, "2027-01").guias).toBe(100);
    expect(imeMonth(ZERO_BALANCES, { ...base, guias: [guias[0], { ...guias[1], ime: true }] }, "2027-01").guias).toBe(150);
    expect(imeMonth(ZERO_BALANCES, { ...base, guias: [{ ...guias[0], ime: false }, guias[1]] }, "2027-01").guias).toBe(0);
  });
});

