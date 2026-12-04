import { describe, expect, it } from "vitest";
import { StockStatus } from "../types";
import type { AvailabilityItem } from "./availabilityReport";
import {
  abcXyzReport, asSupplier, expiresBy, lotExpiryOf, lotPlace, hasOutflows, isStill, lotRiskReport, overstockAtRisk, consumptionReport, isSeparateSite, planUsage, redistributionPlan, siteGapReport, lotRiskOf, pharmacyKind, overstockReport, peakOf, productGapReport, variationOf, warehouseReport, xyzOf,
} from "./availabilityInsights";

const today = new Date(2026, 9, 7);
const inMonths = (m: number) => new Date(today.getTime() + m * 30.4375 * 86400000);

const item = (over: Partial<AvailabilityItem>): AvailabilityItem => ({
  red: "BELLAVISTA", microred: "MR1", code: "00001", ipressCode: "00001", name: "P.S. UNO", category: "I-1",
  medCode: "01000", description: "PRODUCTO", form: "", price: 1, medtip: "M", medpet: "P", medest: "S",
  consumption: Array(12).fill(10), stock: 0, cpa: 10, months: 0, status: StockStatus.DESABASTECIDO,
  nearestExpiry: null, lots: [], monthsToExpiry: null, expiryRisk: false,
  ...over,
});

describe("riesgo de vencimiento por lote (FEFO)", () => {
  it("usa primero el lote que vence antes y deja en riesgo lo que no alcanza", () => {
    const it = item({ cpa: 10, stock: 70, price: 2, lots: [
      { lot: "B", expiry: inMonths(12), balance: 30 },
      { lot: "A", expiry: inMonths(2), balance: 40 },
    ] });
    const rows = lotRiskOf(it, today);
    expect(rows).toHaveLength(1);
    expect(rows[0].lot.lot).toBe("A");
    expect(rows[0].usable).toBe(20);
    expect(rows[0].atRisk).toBe(20);
    expect(rows[0].value).toBe(40);
  });

  it("el segundo lote solo puede usar el tiempo que deja libre el primero", () => {
    const it = item({ cpa: 10, lots: [
      { lot: "A", expiry: inMonths(3), balance: 30 },
      { lot: "B", expiry: inMonths(4), balance: 30 },
    ] });
    const rows = lotRiskOf(it, today);
    expect(rows.map((r) => [r.lot.lot, r.atRisk])).toEqual([["B", 20]]);
  });

  it("dónde está cada lote: farmacia del hospital por su nombre, puesto comunal directo", () => {
    const names: Record<string, string> = { "06502F01": "Hospital II-E Bellavista", "06502F03": "Farmacia Emergencia", "06563F02": "P.S. Barranca PUESTO" };
    const base = { nameOf: (c: string) => names[c], isSeparate: (c: string) => c === "06563F02" };
    const hosp = { ...base, code: "06502", ipressCode: "06502", unitName: "Hospital II-E Bellavista · farmacias F01, F03", establishmentName: "Hospital II-E Bellavista", lots: [{ site: "06502F01" }, { site: "06502F03" }] };
    expect(lotPlace({ ...hosp, site: "06502F01" })).toBe("Hospital II-E Bellavista · farmacia principal");
    expect(lotPlace({ ...hosp, site: "06502F03" })).toBe("Farmacia Emergencia");
    // Un puesto evaluado aparte: su nombre, sin «Establecimiento › F02 …».
    expect(lotPlace({ ...base, code: "06563F02", ipressCode: "06563", unitName: "P.S. Barranca PUESTO", establishmentName: "P.S. Barranca", lots: [{ site: "06563F02" }], site: "06563F02" })).toBe("P.S. Barranca PUESTO");
    // El establecimiento entero (Sobrestock) con su puesto: la F01 sin «farmacia principal», el puesto por su nombre.
    const centro = { ...base, code: "06563", ipressCode: "06563", unitName: "P.S. Barranca", establishmentName: "P.S. Barranca", lots: [{ site: "06563F01" }, { site: "06563F02" }] };
    expect(lotPlace({ ...centro, site: "06563F01" })).toBe("P.S. Barranca");
    expect(lotPlace({ ...centro, site: "06563F02" })).toBe("P.S. Barranca PUESTO");
    // Lotes de una sola farmacia: el establecimiento.
    expect(lotPlace({ ...hosp, lots: [{ site: "06502F01" }], site: "06502F01" })).toBe("Hospital II-E Bellavista");
  });

  it("todos los lotes (para «Vence hasta»): los que se usan a tiempo quedan con 0 en riesgo", () => {
    const it = item({ cpa: 10, lots: [
      { lot: "A", expiry: inMonths(3), balance: 30 },
      { lot: "B", expiry: inMonths(4), balance: 30 },
    ] });
    expect(lotExpiryOf(it, today).map((r) => [r.lot.lot, r.usable, r.atRisk])).toEqual([["A", 30, 0], ["B", 10, 20]]);
  });

  it("sin consumo todo el saldo está en riesgo", () => {
    expect(lotRiskOf(item({ cpa: 0, lots: [{ lot: "A", expiry: inMonths(20), balance: 15 }] }), today)[0].atRisk).toBe(15);
  });

  it("«Vence hasta»: entra lo que vence hasta fin de ese mes, también lo ya vencido", () => {
    const lot = (expiry: Date | null) => ({ lot: { lot: "A", expiry, balance: 1 } });
    const rows = [lot(new Date(2026, 8, 15)), lot(new Date(2027, 2, 31)), lot(new Date(2027, 1, 1)), lot(null)];
    expect(rows.map((r) => expiresBy(r, "202702"))).toEqual([true, false, true, false]);
  });
});

describe("consumo irregular", () => {
  it("marca un pico de 3 veces el promedio de los demás meses", () => {
    const p = peakOf(item({ consumption: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 60] }));
    expect(p?.peakIndex).toBe(11);
    expect(p?.ratio).toBe(6);
  });

  it("un consumo parejo desde que empezó a usarse no es pico ni irregular", () => {
    const it = item({ consumption: [0, 0, 0, 0, 0, 0, 0, 0, 0, 30, 30, 30] });
    expect(peakOf(it)).toBeNull();
    const r = consumptionReport([it]);
    expect(r.peaks).toHaveLength(0);
    expect(r.classified[0].xyz).toBe("X");
  });

  it("los meses en cero no bajan el promedio de comparación", () => {
    const p = peakOf(item({ consumption: [0, 0, 5, 0, 5, 0, 5, 0, 0, 0, 0, 40] }));
    expect(p?.othersAverage).toBe(5);
    expect(p?.ratio).toBe(8);
  });

  it("no marca pico con pocos meses de consumo o pocas unidades", () => {
    expect(peakOf(item({ consumption: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 60] }))).toBeNull();
    expect(peakOf(item({ consumption: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 10] }))).toBeNull();
  });

  it("XYZ por coeficiente de variación", () => {
    expect(variationOf(Array(12).fill(5))).toBe(0);
    expect(xyzOf(0.3)).toBe("X");
    expect(xyzOf(0.8)).toBe("Y");
    expect(xyzOf(1.5)).toBe("Z");
  });
});

describe("ABC por valor consumido", () => {
  it("A junta el 80 % del valor", () => {
    const data = abcXyzReport([
      item({ medCode: "A", price: 80, consumption: Array(12).fill(1) }),
      item({ medCode: "B", price: 15, consumption: Array(12).fill(1) }),
      item({ medCode: "C", price: 5, consumption: Array(12).fill(1) }),
    ]);
    expect(data.products.map((p) => `${p.medCode}${p.abc}${p.xyz}`)).toEqual(["AAX", "BBX", "CCX"]);
  });
});

describe("sobrestock, redistribución y faltantes", () => {
  const donor = item({ code: "00002", name: "DONANTE", stock: 100, cpa: 10, months: 10, status: StockStatus.SOBRESTOCK, price: 2 });
  const needy = item({ code: "00003", name: "RECIBE", stock: 0, cpa: 10, months: 0, status: StockStatus.DESABASTECIDO });
  const far = item({ code: "00004", name: "OTRA MICRORED", microred: "MR2", stock: 0, cpa: 5, status: StockStatus.DESABASTECIDO });

  it("el excedente es lo que pasa de 6 meses de consumo", () => {
    const r = overstockReport([donor], 6);
    expect(r.rows[0].excess).toBe(40);
    expect(r.value).toBe(80);
  });

  it("redistribuye lo justo para llegar al mínimo sin bajar del límite al que entrega", () => {
    const plan = redistributionPlan({ items: [donor, needy, far], subMax: 2, sobreMin: 6 });
    // Primero la misma microred; el donante no baja de su límite (le sobran 40 y entrega 30).
    expect(plan.rows.map((r) => [r.to.name, r.sources.reduce((a, x) => a + x.qty, 0)])).toEqual([["RECIBE", 20], ["OTRA MICRORED", 10]]);
  });

  it("cuenta dónde falta y quién tiene excedente", () => {
    const [g] = productGapReport([donor, needy, far], [{ code: "030S05", name: "ALMACEN", medCode: "01000", description: "", price: 1, stock: 50, lots: [] }]);
    expect(g.desabastecido).toBe(2);
    expect(g.donors).toBe(1);
    expect(g.warehouseStock).toBe(50);
  });

  it("almacén: cobertura de la necesidad de los establecimientos", () => {
    const r = warehouseReport([{ code: "030S05", name: "ALMACEN", medCode: "01000", description: "", price: 1, stock: 15, lots: [] }], [donor, needy, far], 2);
    expect(r.rows[0].inNeed).toBe(2);
    expect(r.rows[0].needUnits).toBe(30);
    expect(r.rows[0].coverage).toBe(50);
  });
});

describe("farmacias del hospital y puestos comunales", () => {
  it("F01 y las farmacias del hospital se suman; los puestos comunales y las sin tipo van aparte", () => {
    expect(isSeparateSite("06502F01", undefined)).toBe(false);
    expect(isSeparateSite("06502F02", "FARMACIA")).toBe(false);
    expect(isSeparateSite("06528F02", "PUESTO_COMUNAL")).toBe(true);
    expect(isSeparateSite("06528F03", undefined)).toBe(true);
    expect(isSeparateSite("06502", undefined)).toBe(false);
  });

  it("nombra el tipo de cada farmacia", () => {
    expect(pharmacyKind("06502F01")).toBe("Principal");
    expect(pharmacyKind("06502F02", "FARMACIA")).toBe("Farmacia del hospital");
    expect(pharmacyKind("06528F02", "PUESTO_COMUNAL")).toBe("Puesto comunal");
    expect(pharmacyKind("06528F03")).toBe("Sin tipo");
    expect(pharmacyKind("06502")).toBeNull();
  });

  it("la F01 que abastece a sus puestos cuenta lo que les entrega en su ritmo de salida", () => {
    // Dispensa 10 al mes y entrega 20 a sus puestos (OTRAS_SAL): para el vencimiento salen 30.
    const f01 = item({ code: "06520F01", ipressCode: "06520", cpa: 10, otherOut: Array(12).fill(20), lots: [{ lot: "A", expiry: inMonths(3), balance: 90 }] });
    expect(lotRiskOf(f01, today)[0].atRisk).toBe(60);
    const supplier = asSupplier(f01);
    expect(supplier.cpa).toBe(30);
    expect(supplier.dispensedCpa).toBe(10);
    expect(lotRiskOf(supplier, today)).toHaveLength(0);
    // Sin otras salidas no cambia nada.
    expect(asSupplier(item({ cpa: 10 }))).toEqual(item({ cpa: 10 }));
  });
});

describe("puestos comunales escondidos en la cifra del establecimiento", () => {
  const puesto = (code: string, over: Partial<AvailabilityItem>) => item({ code, ipressCode: code.slice(0, 5), medCode: "02149", ...over });
  const isSeparate = (code: string) => isSeparateSite(code, undefined);
  const f01 = puesto("06528F01", { stock: 586, cpa: 100, months: 5.86, status: StockStatus.NORMOSTOCK });
  const f02 = puesto("06528F02", { stock: 0, cpa: 15, months: 0, status: StockStatus.DESABASTECIDO });
  const f03 = puesto("06528F03", { stock: 10, cpa: 30, months: 0.33, status: StockStatus.SUBSTOCK });

  it("encuentra el puesto desabastecido que la cifra sumada no muestra", () => {
    const ipress = puesto("06528", { stock: 596, cpa: 145, months: 4.1, status: StockStatus.NORMOSTOCK });
    const rows = siteGapReport([ipress], [f01, f02, f03], isSeparate);
    // Solo el desabastecido (el substock no), con su F01 al lado.
    expect(rows.map((r) => [r.item.code, r.main?.code])).toEqual([["06528F02", "06528F01"]]);
    // Si el establecimiento ya figura como faltante, no se repite aquí.
    expect(siteGapReport([{ ...ipress, status: StockStatus.SUBSTOCK }], [f01, f02], isSeparate)).toHaveLength(0);
    // Las farmacias del hospital no son puestos.
    expect(siteGapReport([ipress], [f01, f02], (c) => isSeparateSite(c, "FARMACIA"))).toHaveLength(0);
  });

});

describe("plan de redistribución", () => {
  const at = (code: string, over: Partial<AvailabilityItem>) => item({ code, ipressCode: code.slice(0, 5), name: code, medCode: "00807", price: 1, ...over });
  const need = at("06001", { microred: "MR1", stock: 0, cpa: 58, months: 0, status: StockStatus.DESABASTECIDO });
  const donor = at("06002", { microred: "MR1", stock: 419, cpa: 58, months: 7.2, status: StockStatus.SOBRESTOCK });
  const wh = [{ code: "030S05", name: "ALMACEN", medCode: "00807", description: "AMOX", price: 1, stock: 2973, lots: [] }];

  it("usa primero el excedente de otro establecimiento y completa con el almacén", () => {
    const plan = redistributionPlan({ items: [need, donor], warehouse: wh, subMax: 2, sobreMin: 6 });
    const row = plan.rows[0];
    expect(row.need).toBe(116);
    // Al donante le sobran 419 − 58 × 6 = 71; el almacén pone los 45 que faltan.
    expect(row.sources.map((x) => [plan.pools[x.pool].kind, x.qty])).toEqual([["donor", 71], ["warehouse", 45]]);
  });

  it("no pasa del saldo de cada fuente entre varias necesidades", () => {
    const other = at("06003", { microred: "MR2", stock: 0, cpa: 50, months: 0, status: StockStatus.DESABASTECIDO });
    const plan = redistributionPlan({ items: [need, other, donor], subMax: 2, sobreMin: 6 });
    const used = planUsage(plan.rows);
    expect(used["d|06002|00807"]).toBe(71);
    // Lo que no alcanza queda como faltante, no se inventa.
    const covered = plan.rows.reduce((a, r) => a + r.sources.reduce((b, x) => b + x.qty, 0), 0);
    expect(covered).toBe(71);
    // Una fila que no se distribuye libera su parte.
    expect(planUsage(plan.rows.map((r, i) => ({ ...r, excluded: i === 0 })))["d|06002|00807"] ?? 0).toBeLessThan(71);
  });

  it("el puesto comunal recibe solo de su F01", () => {
    const f01 = at("06528F01", { stock: 586, cpa: 100, months: 5.86, status: StockStatus.NORMOSTOCK });
    const f02 = at("06528F02", { stock: 0, cpa: 15, months: 0, status: StockStatus.DESABASTECIDO });
    const plan = redistributionPlan({ items: [donor], pharmacyItems: [f01, f02], warehouse: wh, subMax: 2, sobreMin: 6, isSeparate: (c) => isSeparateSite(c, undefined) });
    const row = plan.rows.find((r) => r.site)!;
    expect(row.sources.map((x) => [plan.pools[x.pool].kind, x.qty])).toEqual([["internal", 30]]);
  });
});

describe("sobrestock que ya vence", () => {
  it("no cuenta dos veces las unidades que son excedente y vencen en 12 meses", () => {
    const it = item({ code: "06502", ipressCode: "06502", stock: 100, cpa: 5, months: 20, price: 2, status: StockStatus.SOBRESTOCK,
      lots: [{ lot: "A", expiry: inMonths(4), balance: 100 }] });
    const over = overstockReport([it], 6);
    const risk = lotRiskOf(it, today);
    // Excedente 100 − 5 × 6 = 70; en 4 meses se usan 20 y vencen 80. Se repiten 70.
    expect(over.rows[0].excess).toBe(70);
    expect(risk[0].atRisk).toBe(80);
    expect(overstockAtRisk(over.rows, risk)).toEqual({ units: 70, value: 140 });
  });
});

describe("productos sin consumo: quietos o que salen por otra vía (punto F)", () => {
  it("distingue el que no se mueve del que sale por devoluciones", () => {
    const quieto = item({ cpa: 0, stock: 10, consumption: Array(12).fill(0) });
    const devuelve = item({ cpa: 0, stock: 10, consumption: Array(12).fill(0), outflows: { DEVOL: [0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0] } });
    const ceros = item({ cpa: 0, stock: 10, consumption: Array(12).fill(0), outflows: { DEVOL: Array(12).fill(0) } });
    expect(hasOutflows(devuelve)).toBe(true);
    expect(isStill(quieto)).toBe(true);
    expect(isStill(devuelve)).toBe(false);
    expect(isStill(ceros)).toBe(true);
    expect(isStill(item({ cpa: 5, stock: 10 }))).toBe(false); // con consumo nunca está quieto
  });

  it("el riesgo de vencimiento separa el valor de lo que no se mueve nada", () => {
    const lote = (n: string) => [{ lot: n, expiry: inMonths(6), balance: 10 }];
    const quieto = item({ code: "00001", cpa: 0, stock: 10, price: 3, consumption: Array(12).fill(0), lots: lote("Q") });
    const devuelve = item({ code: "00002", ipressCode: "00002", cpa: 0, stock: 10, price: 2, consumption: Array(12).fill(0), outflows: { DEVOL: [1, ...Array(11).fill(0)] }, lots: lote("D") });
    const r = lotRiskReport([quieto, devuelve], today);
    expect(r.noUseValue).toBe(50);
    expect(r.stillValue).toBe(30);
    expect(r.stillLots).toBe(1);
  });
});
