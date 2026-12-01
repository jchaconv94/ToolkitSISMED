import { describe, expect, it } from "vitest";
import { bookDebtChain, parseRegularization } from "./imeBookDebts";

const pays = (text: string) => parseRegularization(text).items.map((i) => ({ months: i.months.map((m) => m.month), amount: i.amount, demas: i.demas, nota: i.nota }));

describe("Libro INFOSISMED: lo que dice MESES REGULARIZADOS", () => {
  it("el formulario: lo depositado del mes no es pago de deudas; cada mes con su monto", () => {
    expect(pays("Se depositó S/.0 de SETIEMBRE y se regularizó: S/.779.6 de AGOSTO")).toEqual([{ months: [8], amount: 779.6, demas: false, nota: false }]);
    expect(pays("Se depositó S/.3178 de OCTUBRE y se regularizó: S/.424.5 de SETIEMBRE")).toEqual([{ months: [9], amount: 424.5, demas: false, nota: false }]);
    expect(pays("Se depositó S/.0 de AGOSTO y se regularizó: S/.94.3 de JUNIO, S/.73.8 de JULIO y S/.0.4 de  SALDO DEMAS")).toEqual([
      { months: [6], amount: 94.3, demas: false, nota: false },
      { months: [7], amount: 73.8, demas: false, nota: false },
      { months: [], amount: 0.4, demas: true, nota: false },
    ]);
    expect(pays("Se depositó S/.1.4210854715202E-14 de AGOSTO y se regularizó: S/.27.9 de JUNIO y S/.56.3 de JULIO").map((p) => p.amount)).toEqual([27.9, 56.3]);
  });

  it("un monto para varios meses", () => {
    expect(pays("Se depositó S/.0 de SETIEMBRE y se regularizó:S/.244.6 de  DEUDA DE JUNIO, JULIO Y AGOSTO")).toEqual([{ months: [6, 7, 8], amount: 244.6, demas: false, nota: false }]);
  });

  it("«Se regularizó el depósito de … Motivo»: el depósito es el monto, con los errores de tipeo", () => {
    expect(parseRegularization("Se regularizó el depósito de: S/.270.9, Motivo: deuda de agosto")).toMatchObject({ total: 270.9, items: [{ months: [{ month: 8 }], amount: null }] });
    expect(pays("Se regularizó el depósito de: S/.19.1, Motivo: DEUDA DE JUNIO Y JUILO")[0].months).toEqual([6, 7]);
    expect(pays("Se regularizó el depósito de: S/.15.1, Motivo: DUEDA DE MAYO")[0].months).toEqual([5]);
    expect(pays("Se regularizó el depósito de: S/.94, Motivo: DEUDA DE INVENTARIO DE FEBRRERO")[0].months).toEqual([2]);
    expect(pays("Se regularizó el depósito de: S/.430.4, Motivo: DEUDA DE 417.8 DE ABRIL Y 12.60 DE FEBRERO")).toEqual([
      { months: [4], amount: 417.8, demas: false, nota: false },
      { months: [2], amount: 12.6, demas: false, nota: false },
    ]);
  });

  it("los textos escritos a mano antes del formulario", () => {
    expect(pays("Setiembre S/.324.6 Y Octubre S/.346.6").map((p) => [p.months, p.amount])).toEqual([[[9], 324.6], [[10], 346.6]]);
    expect(pays("Julio, Agosto En Total S/. 208.10").map((p) => [p.months, p.amount])).toEqual([[[7, 8], 208.1]]);
    expect(pays("Octubre S/. 913.80 Del T6: 230017832").map((p) => [p.months, p.amount])).toEqual([[[10], 913.8]]);
    expect(pays("Noviembre, Diciembre").map((p) => [p.months, p.amount])).toEqual([[[11, 12], null]]);
    expect(pays("Debe S/.5.70")[0].nota).toBe(true);
    expect(parseRegularization("Se depositó S/.17.8 de DICIEMBRE y se regularizó: S/.6.1 de  JULIO 2022 Y SETIEMBRE 2023").items[0].months).toEqual([{ month: 7, year: 2022 }, { month: 9, year: 2023 }]);
  });
});

describe("Libro INFOSISMED: deudas acumuladas mes a mes", () => {
  const month = (period: string, deuda: number, regularizacion = "", depositado = 0) => ({ period, deuda, regularizacion, depositado });

  it("P.S. 06515: junio y julio se pagan juntos en agosto, agosto en setiembre; desde setiembre se debe", () => {
    const chain = bookDebtChain([
      month("2026-06", 111.7, "Se depositó S/.0 de JUNIO y se regularizó: S/.269.7 de MAYO", 269.7),
      month("2026-07", 292.9),
      month("2026-08", 779.6, "Se depositó S/.0 de AGOSTO y se regularizó:S/.404.6 de  DEUDA DE JUNIO Y JULIO", 404.6),
      month("2026-09", 130.7, "Se depositó S/.0 de SETIEMBRE y se regularizó: S/.779.6 de AGOSTO", 779.6),
      month("2026-10", 238.3),
      month("2026-11", 57.4),
    ]);
    expect(chain[1].deudas).toEqual([{ period: "2026-06", amount: 111.7 }, { period: "2026-07", amount: 292.9 }]);
    expect(chain[2].pagos).toEqual([{ period: "2026-06", amount: 111.7 }, { period: "2026-07", amount: 292.9 }]);
    expect(chain[2].deudas).toEqual([{ period: "2026-08", amount: 779.6 }]);
    expect(chain[3].pagos).toEqual([{ period: "2026-08", amount: 779.6 }]);
    expect(chain[5].deudas).toEqual([{ period: "2026-09", amount: 130.7 }, { period: "2026-10", amount: 238.3 }, { period: "2026-11", amount: 57.4 }]);
  });

  it("el mes sin año es el último con ese nombre antes del pago", () => {
    const chain = bookDebtChain([month("2025-12", 40), month("2026-01", 0, "Se depositó S/.10 de ENERO y se regularizó: S/.40 de DICIEMBRE", 50)]);
    expect(chain[1].pagos).toEqual([{ period: "2025-12", amount: 40 }]);
    expect(chain[1].deudas).toEqual([]);
  });

  it("un pago parcial deja el resto como deuda de ese mes", () => {
    const chain = bookDebtChain([month("2026-02", 22.5), month("2026-03", 0, "Se depositó S/.22.5 de MARZO y se regularizó: S/.13.7 de FEBRERO", 36.2)]);
    expect(chain[1].deudas).toEqual([{ period: "2026-02", amount: 8.8 }]);
  });

  it("mes mal elegido en el formulario o deuda sin mes: va a la deuda del mismo monto", () => {
    const wrongMonth = bookDebtChain([month("2026-02", 21.8), month("2026-03", 0, "Se depositó S/.18.2 de MARZO y se regularizó: S/.21.8 de ENERO", 40)]);
    expect(wrongMonth[1].pagos).toEqual([{ period: "2026-02", amount: 21.8 }]);
    const inventory = bookDebtChain([month("2025-03", 611.3), month("2025-04", 5), month("2025-05", 0, "Se depositó S/.10 de MAYO y se regularizó:S/.611.3 de  DEUDA DE INVENTARIO", 621.3)]);
    expect(inventory[2].deudas).toEqual([{ period: "2025-04", amount: 5 }]);
  });

  it("un mes sin texto que depositó justo lo que se debía se toma como pago, marcado", () => {
    const chain = bookDebtChain([month("2026-04", 66.7), month("2026-05", 92, "", 66.7), month("2026-06", 0, "", 50)]);
    expect(chain[1].pagos).toEqual([{ period: "2026-04", amount: 66.7, deducido: true }]);
    expect(chain[2].pagos).toEqual([]);
    expect(chain[2].deudas).toEqual([{ period: "2026-05", amount: 92 }]);
  });

  it("lo que no se puede cruzar no cambia nada: pagos de meses sin deuda anotada, saldo de más", () => {
    const chain = bookDebtChain([
      month("2025-01", 0, "Se depositó S/.64.2 de ENERO y se regularizó: S/.41.1 de DICIEMBRE", 105.3),
      month("2025-02", 30),
      month("2025-03", 0, "Se depositó S/.5 de MARZO y se regularizó: S/.30 de FEBRERO y S/.0.4 de  SALDO DEMAS", 35.4),
    ]);
    expect(chain[0].pagos).toEqual([]);
    expect(chain[2].pagos).toEqual([{ period: "2025-02", amount: 30 }]);
    expect(chain[2].deudas).toEqual([]);
  });
});
