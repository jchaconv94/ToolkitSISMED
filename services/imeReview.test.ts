import { describe, expect, it } from "vitest";
import { monthLedger, monthsLabel, reviewMonth } from "./imeReview";
import type { ImeBookData, ImeReport, ImeWebData } from "./imeStore";

const web = (over: Partial<ImeWebData> = {}): ImeWebData => ({
  kind: "web",
  boletas: { rangos: [{ serie: "107", del: 13630, al: 13644 }], anuladas: 0 },
  depositos: [{ fecha: "2027-01-31", numero: "260015482", importe: 300 }],
  gastos: [],
  fondos: [],
  sismed: { venta: 300, ventas: 15, sis: 0, interv: 0, recetas: { demanda: 15, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 }, guias: [], leidoEl: "" },
  explicaciones: [],
  ...over,
});
const book = (over: Partial<ImeBookData> = {}): ImeBookData => ({
  kind: "libro", boletas: { serie: "107", del: 13573, al: 13585, demanda: 13, anuladas: 0, externas: 0 }, venta: 779.6, exoneracion90: 0, exoneracion10: 0,
  emitidas: { demanda: 13, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 }, dispensadas: { demanda: 13, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 },
  consumoSis: 0, consumoInterv: 0, regularizacion: "", pagos: [], deuda: 0, noVenta: false, noDeposito: false,
  depositos: [{ fecha: "2026-09-25", numero: "260015045", importe: 779.6 }], guias: [], gastos: [], fondos: [], ...over,
});
const month = (period: string, data: ImeReport["data"]) => ({ period, data, balances: { saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] } });
const prev = (al: number, deudas: Array<{ period: string; amount: number }> = []) => ({ balances: { deudas }, data: { boletas: { rangos: [{ serie: "107", del: 1, al }], anuladas: 0 } } });
const today = "2027-02-10";

describe("Revisión del IME: la cuenta de lo que debía depositar", () => {
  it("un T6 de 50 paga la deuda de 20 y 30 de la venta (pedido del usuario: un solo T6 con todo)", () => {
    const ledger = monthLedger([{ period: "2026-12", amount: 20 }], month("2027-01", web({
      sismed: { ...web().sismed, venta: 30 },
      depositos: [{ fecha: "2027-01-31", numero: "1", importe: 50, paga: [{ period: "2026-12", amount: 20 }, { period: "2027-01", amount: 30 }] }],
    })));
    expect(ledger.rows).toEqual([
      { period: "2026-12", current: false, debia: 20, pago: 20, queda: 0 },
      { period: "2027-01", current: true, debia: 30, pago: 30, queda: 0 },
    ]);
    expect(ledger).toMatchObject({ depositado: 50, pagadoDeudas: 20, debe: 0 });
  });

  it("el hospital: varios T6 de la venta, uno de la deuda, y lo que falta de la venta queda para el mes siguiente", () => {
    const ledger = monthLedger([{ period: "2026-12", amount: 400 }], month("2027-01", web({
      sismed: { ...web().sismed, venta: 1000 },
      depositos: [
        { fecha: "2027-01-03", numero: "1", importe: 400, paga: [{ period: "2026-12", amount: 400 }] },
        { fecha: "2027-01-10", numero: "2", importe: 300 },
        { fecha: "2027-01-20", numero: "3", importe: 350 },
      ],
    })));
    expect(ledger.rows.map((r) => [r.period, r.pago, r.queda])).toEqual([["2026-12", 400, 0], ["2027-01", 650, 350]]);
    expect(ledger.deudas).toEqual([{ period: "2027-01", amount: 350 }]);
  });

  it("un mes del libro: lo que pagó de deudas, lo depositado para el mes y lo que quedó debiendo", () => {
    const ledger = monthLedger([{ period: "2026-08", amount: 779.6 }], month("2026-09", book({
      deuda: 130.7, regularizacion: "Se depositó S/.0 de SETIEMBRE y se regularizó: S/.779.6 de AGOSTO",
    })));
    expect(ledger.rows).toEqual([
      { period: "2026-08", current: false, debia: 779.6, pago: 779.6, queda: 0, deducido: undefined },
      { period: "2026-09", current: true, debia: 130.7, pago: 0, queda: 130.7 },
    ]);
    expect(ledger.debe).toBe(130.7);
  });

  it("nombra los meses juntos por año", () => {
    expect(monthsLabel(["2026-10", "2026-09", "2026-11"])).toBe("setiembre, octubre y noviembre 2026");
    expect(monthsLabel(["2026-12", "2027-01"])).toBe("diciembre 2026 y enero 2027");
  });
});

describe("Revisión del IME: comprobaciones", () => {
  it("todo bien: venta depositada, boletas que siguen y coinciden, T6 completo, sin deuda", () => {
    const review = reviewMonth(month("2027-01", web()), prev(13629), { today });
    expect(review.checks.map((c) => c.state)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(review.flags).toEqual([]);
  });

  it("depositó menos, saltó boletas y un T6 muy tarde: cada cosa con su etiqueta", () => {
    const review = reviewMonth(month("2027-01", web({
      boletas: { rangos: [{ serie: "107", del: 13633, al: 13647 }], anuladas: 0 },
      depositos: [{ fecha: "2027-02-25", numero: "260015482", importe: 250 }],
    })), prev(13629), { today: "2027-03-01" });
    expect(review.flags).toEqual(["Depositó menos", "Salto de boletas", "T6 fuera de fecha"]);
    expect(review.checks[0]).toMatchObject({ value: "S/ 300,00", detail: "Depositó S/ 250,00: falta S/ 50,00 de la venta de enero" });
    expect(review.checks[3]).toMatchObject({ state: "danger", value: "S/ 50,00" });
  });

  it("boletas que empiezan en una ya usada el mes pasado", () => {
    const review = reviewMonth(month("2027-01", web()), prev(13640), { today });
    expect(review.checks[1]).toMatchObject({ state: "danger", flag: "Boletas repetidas" });
  });

  it("un mes del libro: la numeración contra el mes anterior y los T6 contra lo que dice el libro", () => {
    const ok = reviewMonth(month("2026-09", book()), prev(13572), { today });
    expect(ok.flags).toEqual([]);
    const off = reviewMonth(month("2026-09", book({ venta: 800 })), prev(13560), { today });
    expect(off.flags).toEqual(["Salto de boletas", "T6 no suman"]);
  });
});
