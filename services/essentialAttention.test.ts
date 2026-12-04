import { describe, expect, it } from "vitest";
import { openDbf } from "./dbfFile";
import { buildDbf } from "./dbfTestUtils";
import { readWarehouseStock } from "./guidesReview";
import { StockStatus } from "../types";
import type { AvailabilityItem } from "./availabilityReport";
import { attendedSince, attentionNeed, attentionPlan, basisLabel, dayAfterCut, needsAttention, share, siteReport } from "./essentialAttention";

const item = (over: Partial<AvailabilityItem>): AvailabilityItem => ({
  red: "BELLAVISTA", microred: "BELLAVISTA", code: "06502", ipressCode: "06502", name: "Hospital II-E Bellavista", category: "II-E",
  medCode: "00200", description: "ACIDO FOLICO 500 µg", form: "TABLET", price: 0.03, medtip: "M", medpet: "P", medest: "S", consumption: [], stock: 0,
  cpa: 0, months: 0, status: StockStatus.DESABASTECIDO,
  nearestExpiry: null, lots: [], monthsToExpiry: null, expiryRisk: false,
  ...over,
});
/** 12 meses con el mismo consumo. */
const steady = (v: number) => Array.from({ length: 12 }, () => v);

describe("Atención de esenciales: qué sale (como la hoja LISTA MED ESENCIALES y su macro)", () => {
  it("consumo regular: para 6 meses, solo desabastecido, substock o normostock con 3 meses o menos", () => {
    // Caso del libro: CLINDAMICINA, stock 326, CPA 235,58 → 1087,5 (se redondea hacia arriba).
    expect(needsAttention(item({ consumption: steady(235.5833), stock: 326, cpa: 235.5833, months: 1.4, status: StockStatus.SUBSTOCK }))).toBe(1088);
    expect(needsAttention(item({ consumption: steady(3), stock: 0, cpa: 3, status: StockStatus.DESABASTECIDO }))).toBe(18);
    expect(needsAttention(item({ consumption: steady(50), stock: 233, cpa: 50, months: 4.7, status: StockStatus.NORMOSTOCK }))).toBe(0);
    expect(needsAttention(item({ consumption: steady(43.9), stock: 420, cpa: 43.9, months: 9.6, status: StockStatus.SOBRESTOCK }))).toBe(0);
    expect(needsAttention(item({ consumption: steady(0), stock: 10, cpa: 0, status: StockStatus.SIN_ROTACION }))).toBe(0);
  });

  it("como el Análisis de requerimiento: sin los picos, y el consumo esporádico solo para 3 meses", () => {
    // 11 meses de 10 y un pico de 100 (más de 1,5 veces la mediana): CPA 10, no 17,5.
    const spiky = attentionNeed(item({ consumption: [...steady(10).slice(0, 11), 100], stock: 0, cpa: 17.5, status: StockStatus.DESABASTECIDO }));
    expect([spiky.need, spiky.cover, spiky.spikes, spiky.basis]).toEqual([60, 6, 1, "regular"]);
    // Consumió en 3 de 12 meses: para 3 meses, no para 6.
    const sporadic = attentionNeed(item({ consumption: [0, 0, 0, 20, 0, 0, 10, 0, 0, 0, 30, 0], stock: 5, cpa: 20, months: 0.25, status: StockStatus.SUBSTOCK }));
    expect([sporadic.need, sporadic.cover, sporadic.basis]).toEqual([55, 3, "sporadic"]);
    expect(basisLabel(sporadic)).toBe("Consumo esporádico (3 de 12 meses): para 3 meses");
    // Nunca menos de 2 unidades: consumió 1 una vez hace poco.
    expect(needsAttention(item({ consumption: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], stock: 0, cpa: 1, status: StockStatus.DESABASTECIDO }))).toBe(3);
    expect(needsAttention(item({ consumption: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.3], stock: 0, cpa: 0.3, status: StockStatus.DESABASTECIDO }))).toBe(2);
  });

  it("si solo consumió en el mes más antiguo, pasará a sin rotación: no se sugiere nada", () => {
    const leaving = attentionNeed(item({ consumption: [12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], stock: 0, cpa: 12, status: StockStatus.DESABASTECIDO }));
    expect([leaving.need, leaving.basis]).toEqual([0, "leaving"]);
    // Con consumo también en otro mes, sí entra.
    expect(needsAttention(item({ consumption: [12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0], stock: 0, cpa: 8, status: StockStatus.DESABASTECIDO }))).toBe(24);
  });

  it("lo enviado desde el día siguiente al corte, por establecimiento y con todos los lotes y guías", () => {
    expect(dayAfterCut("202611")).toBe("2026-12-01");
    expect(dayAfterCut("202612")).toBe("2027-01-01");
    const lines = [
      { date: "2026-11-30", destination: "06502F01", product: "00200", quantity: 100, guide: "1" },
      { date: "2026-12-02", destination: "06502F01", product: "00200", quantity: 50, guide: "2" },
      { date: "2026-12-03", destination: "06502F03", product: "00200", quantity: 20, guide: "3" },
    ];
    const sent = attendedSince(lines, "2026-12-01").get("06502")?.get("00200");
    expect(sent?.quantity).toBe(70);
    expect([...(sent?.guides ?? [])]).toEqual(["2", "3"]);
  });

  it("si el almacén ya le envió el producto (aunque sea menos), no sale; vale el código de su grupo de fusionados", () => {
    const a = item({ medCode: "00200", fusedFrom: ["00200", "00199"], consumption: steady(10), status: StockStatus.DESABASTECIDO, cpa: 10 });
    const b = item({ code: "06515", ipressCode: "06515", medCode: "00200", fusedFrom: ["00200", "00199"], consumption: steady(10), status: StockStatus.DESABASTECIDO, cpa: 10 });
    const attended = attendedSince([{ date: "2026-12-02", destination: "06502", product: "00199", quantity: 5, guide: "9" }], "2026-12-01");
    const plan = attentionPlan([a, b], attended, new Map([["00200", 100], ["00199", 20]]));
    expect(plan.rows.map((r) => r.item.ipressCode)).toEqual(["06515"]);
    expect(plan.skipped).toBe(1);
    expect(plan.rows[0].warehouseStock).toBe(120);
  });
});

describe("Atención de esenciales: el stock del almacén alcanza para todos", () => {
  it("si alcanza, cada uno recibe lo que le falta", () => {
    expect(share([{ need: 30, first: true }, { need: 20, first: false }], 100)).toEqual([30, 20]);
  });

  it("si no alcanza, primero los desabastecidos y el resto en proporción, sin pasarse del stock", () => {
    expect(share([{ need: 30, first: true }, { need: 40, first: false }, { need: 20, first: false }], 60)).toEqual([30, 20, 10]);
    const parts = share([{ need: 10, first: true }, { need: 10, first: true }, { need: 10, first: true }], 20);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(20);
    expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
    expect(share([{ need: 50, first: true }, { need: 50, first: false }], 0)).toEqual([0, 0]);
  });

  it("el reporte de un establecimiento: todos sus esenciales, lo ya atendido y lo sugerido", () => {
    const a = item({ medCode: "00200", description: "ACIDO FOLICO", consumption: steady(10), status: StockStatus.DESABASTECIDO, cpa: 10 });
    const b = item({ medCode: "00143", description: "ACICLOVIR", consumption: steady(10), status: StockStatus.SUBSTOCK, stock: 5, cpa: 10, months: 0.5 });
    const c = item({ medCode: "05335", description: "PARACETAMOL", consumption: steady(10), status: StockStatus.SOBRESTOCK, stock: 500, cpa: 10, months: 50 });
    const other = item({ code: "06515", ipressCode: "06515", medCode: "00200", consumption: steady(10), status: StockStatus.DESABASTECIDO, cpa: 10 });
    const attended = attendedSince([{ date: "2026-12-02", destination: "06502F01", product: "00143", quantity: 20, guide: "0001900" }], "2026-12-01");
    const stock = new Map([["00200", 80], ["00143", 100]]);
    const plan = attentionPlan([a, b, c, other], attended, stock);
    const rows = siteReport([a, b, c, other], "06502", attended, stock, plan);
    expect(rows.map((r) => [r.item.description, r.state, r.attended, r.need, r.suggested])).toEqual([
      ["ACICLOVIR", "attended", 20, 55, 0],
      ["ACIDO FOLICO", "pending", 0, 60, 40],
      ["PARACETAMOL", "ok", 0, 0, 0],
    ]);
    expect(rows[0].guides).toEqual(["0001900"]);
  });
});

describe("Atención de esenciales: stock del almacén", () => {
  it("suma el saldo de cada lote de MSTKALMDE por producto, con el código a 5 cifras", () => {
    const table = openDbf(buildDbf(
      [["ALMCOD", "C", 8], ["MEDCOD", "C", 5], ["MEDLOTE", "C", 12], ["STKSALDODE", "N", 12, 2]],
      [
        { ALMCOD: "030S05", MEDCOD: "00200", MEDLOTE: "A", STKSALDODE: 4000 },
        { ALMCOD: "030S05", MEDCOD: "00200", MEDLOTE: "B", STKSALDODE: 840 },
        { ALMCOD: "030S05", MEDCOD: "143", MEDLOTE: "C", STKSALDODE: 520 },
        { ALMCOD: "030S05", MEDCOD: "00259", MEDLOTE: "D", STKSALDODE: 0 },
      ],
    ));
    expect([...readWarehouseStock(table)]).toEqual([["00200", 4840], ["00143", 520]]);
  });
});
