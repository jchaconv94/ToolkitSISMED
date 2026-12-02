import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("./sendKeys", () => ({ callSendKeysRpc: (...args: unknown[]) => rpc(...args) }));

import {
  balancesOf, bookImportRows, IME_IMPORT_BATCH, imeApi, inputsOf, laterBalances, lastBoletaOf, siteBalances, staleBalances,
  type ImeBookData, type ImeReport, type ImeWebData,
} from "./imeStore";
import type { ImeBook } from "./imeBook";

const web = (over: Partial<ImeWebData> = {}): ImeWebData => ({
  kind: "web",
  boletas: { rangos: [{ serie: "107", del: 13630, al: 13644 }], anuladas: 0 },
  depositos: [{ fecha: "2027-01-31", numero: "260015482", importe: 300 }],
  gastos: [],
  fondos: [],
  sismed: { venta: 300, ventas: 15, sis: 100, interv: 0, recetas: { demanda: 15, sis: 10, interv: 0, exoneraciones: 0, donaciones: 0 }, guias: [{ fecha: "2027-01-08", numero: "0002100", importe: 40, referencia: "SISMED" }], leidoEl: "" },
  explicaciones: [],
  ...over,
});
const report = (period: string, data: ImeReport["data"], saldo90 = 0): ImeReport => ({
  code: "06515", period, source: data.kind === "web" ? "web" : "libro", data,
  balances: { saldo90, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] },
  updatedBy: "u", updatedByName: "U", updatedAt: "",
});

describe("IME guardado: lo que llega de la base", () => {
  it("saldos sin confiar en su forma", () => {
    expect(balancesOf({ saldo90: "12.5", deudas: [{ period: "2026-11", amount: 3 }, { period: "x", amount: 1 }, { period: "2026-12", amount: 0 }] }))
      .toEqual({ saldo90: 12.5, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [{ period: "2026-11", amount: 3 }] });
    expect(balancesOf(null).deudas).toEqual([]);
  });

  it("la última boleta del mes anterior, de la web o del libro", () => {
    expect(lastBoletaOf({ data: { boletas: { rangos: [{ serie: "107", del: 1, al: 50 }, { serie: "108", del: 1, al: 4 }], anuladas: 0 } } })).toEqual({ serie: "108", al: 4 });
    expect(lastBoletaOf({ data: { boletas: { serie: "107", del: 13595, al: 13598 } } })).toEqual({ serie: "107", al: 13598 });
    expect(lastBoletaOf({ data: { boletas: { serie: "0", del: 0, al: 0 } } })).toBeNull();
    expect(lastBoletaOf(undefined)).toBeNull();
  });

  it("lo registrado como datos del cálculo", () => {
    expect(inputsOf(web())).toMatchObject({ ventaSismed: 300, consumoSis: 100, guias: [{ numero: "0002100" }] });
  });
});

describe("IME guardado: corregir un mes recalcula los siguientes", () => {
  it("manda los saldos que cambian de los meses siguientes; después de un mes que falta, se queda lo guardado", () => {
    const rows = [report("2027-01", web(), 900), report("2027-02", web(), 1170), report("2027-03", web(), 1440), report("2027-05", web())];
    const later = laterBalances(rows, { ...rows[0], balances: { saldo90: 1000, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] } });
    expect(later.map((l) => l.period)).toEqual(["2027-02", "2027-03"]);
    expect(later.map((l) => l.balances.saldo90)).toEqual([1270, 1540]);
  });

  const book = (period: string, over: Partial<ImeBookData> = {}, deudas: ImeReport["balances"]["deudas"] = []): ImeReport => ({
    ...report(period, {
      kind: "libro", boletas: { serie: "107", del: 1, al: 2, demanda: 2, anuladas: 0, externas: 0 }, venta: 0, exoneracion90: 0, exoneracion10: 0,
      emitidas: { demanda: 0, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 }, dispensadas: { demanda: 0, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 },
      consumoSis: 0, consumoInterv: 0, regularizacion: "", pagos: [], noVenta: false, noDeposito: false, depositos: [], guias: [], gastos: [], fondos: [], ...over,
    }, 500),
    balances: { saldo90: 500, saldo10: 50, reembolsoSis: 7, reembolsoInterv: 0, deudas },
  });

  it("los meses del libro conservan sus saldos y rehacen sus deudas desde el mes anterior", () => {
    // El hospital: febrero quedó debiendo 595,40; marzo depositó sin texto que lo diga.
    const feb = book("2026-02", { deuda: 595.4 }, [{ period: "2026-02", amount: 595.4 }]);
    const mar = book("2026-03", { deuda: 0, venta: 3000 }, [{ period: "2026-02", amount: 595.4 }]);
    const abr = book("2026-04", { deuda: 0 }, [{ period: "2026-02", amount: 595.4 }]);
    expect(staleBalances([feb, mar, abr])).toEqual([]);
    // La UNGET revisa los T6 de marzo: uno pagó febrero.
    const regularized = { ...mar, data: { ...mar.data, regularizado: { pagos: [{ period: "2026-02", amount: 595.4 }], deuda: 0, nota: "T6 230017832" } } as ImeBookData };
    const all = siteBalances([feb, regularized, abr]);
    expect(all.get("2026-03")).toEqual({ saldo90: 500, saldo10: 50, reembolsoSis: 7, reembolsoInterv: 0, deudas: [] });
    expect(all.get("2026-04")?.deudas).toEqual([]);
    expect(laterBalances([feb, mar, abr], regularized).map((l) => l.period)).toEqual(["2026-04"]);
  });

  it("lo que quedó debiendo de un mes del libro: lo regularizado, su DEUDA o, si no la trae, sus saldos", () => {
    const old = book("2026-05", {}, [{ period: "2026-05", amount: 12 }]);
    expect(siteBalances([old]).get("2026-05")?.deudas).toEqual([{ period: "2026-05", amount: 12 }]);
    const fixed = book("2026-05", { deuda: 12, regularizado: { pagos: [], deuda: 4.5, nota: "" } }, [{ period: "2026-05", amount: 12 }]);
    expect(siteBalances([fixed]).get("2026-05")?.deudas).toEqual([{ period: "2026-05", amount: 4.5 }]);
  });

  it("un mes de la web después del libro paga lo que dicen sus T6", () => {
    const dic = book("2026-12", { deuda: 20 }, [{ period: "2026-12", amount: 20 }]);
    const ene = report("2027-01", web({ depositos: [{ fecha: "2027-01-31", numero: "1", importe: 320, paga: [{ period: "2026-12", amount: 20 }, { period: "2027-01", amount: 300 }] }] }));
    expect(siteBalances([dic, ene]).get("2027-01")).toMatchObject({ saldo90: 788, deudas: [] });
  });
});

describe("IME guardado: importar el libro", () => {
  const book: ImeBook = {
    sites: [],
    orphans: 0,
    months: Array.from({ length: IME_IMPORT_BATCH + 10 }, (_, i) => ({
      site: "06515", period: `20${String(10 + Math.floor(i / 12)).padStart(2, "0")}-${String((i % 12) + 1).padStart(2, "0")}`,
      boletas: { serie: "107", del: 1, al: 2, demanda: 2, anuladas: 0, externas: 0 }, venta: 10, exoneracion90: 0, exoneracion10: 0,
      emitidas: { demanda: 2, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 }, dispensadas: { demanda: 2, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 },
      consumoSis: 0, consumoInterv: 0, balances: { saldo90: i, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] },
      regularizacion: "", pagos: [], deuda: 0, noVenta: false, noDeposito: false, depositos: [], guias: [], gastos: [], fondos: [],
    })),
  };

  beforeEach(() => rpc.mockReset());

  it("cada mes va con lo que traía, marcado como del libro, y sus saldos aparte", () => {
    const [first] = bookImportRows(book);
    expect(first).toMatchObject({ code: "06515", period: "2010-01", data: { kind: "libro", venta: 10 }, balances: { saldo90: 0 } });
    expect(first.data).not.toHaveProperty("balances");
    expect(first.data).not.toHaveProperty("site");
  });

  it("se manda por partes y se suman los resultados", async () => {
    rpc.mockResolvedValueOnce({ imported: IME_IMPORT_BATCH, skippedWeb: 0, outside: ["06999"] }).mockResolvedValueOnce({ imported: 8, skippedWeb: 2, skippedCorrected: 1, outside: ["06999", "07000"] });
    const progress: number[] = [];
    const result = await imeApi.importBook(bookImportRows(book), (n) => progress.push(n));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][0]).toBe("app_ime_import");
    expect((rpc.mock.calls[1][1] as { p_rows: unknown[] }).p_rows).toHaveLength(10);
    expect(result).toEqual({ imported: IME_IMPORT_BATCH + 8, skippedWeb: 2, skippedCorrected: 1, outside: ["06999", "07000"] });
    expect(progress).toEqual([IME_IMPORT_BATCH, IME_IMPORT_BATCH + 10]);
  });

  it("después vuelve a calcular los saldos de los establecimientos con meses de la web o regularizados", async () => {
    const stored = [
      { ...report("2026-02", { ...bookImportRows(book)[0].data, deuda: 30 }), balances: { saldo90: 1, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [{ period: "2026-02", amount: 30 }] } },
      { ...report("2026-03", { ...bookImportRows(book)[0].data, regularizado: { pagos: [{ period: "2026-02", amount: 30 }], deuda: 0, nota: "" } }), balances: { saldo90: 2, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] } },
      // Lo que la importación acaba de escribir, sin saber de la regularización de marzo.
      { ...report("2026-04", bookImportRows(book)[0].data), balances: { saldo90: 3, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [{ period: "2026-02", amount: 30 }] } },
    ];
    rpc
      .mockResolvedValueOnce({ imported: IME_IMPORT_BATCH, skippedWeb: 0, outside: [], rebalance: ["06515"] })
      .mockResolvedValueOnce({ imported: 9, skippedWeb: 0, skippedCorrected: 1, outside: [], rebalance: ["06515"] })
      .mockResolvedValueOnce({ canEdit: true, reports: stored })
      .mockResolvedValueOnce({ updated: 1 });
    await imeApi.importBook(bookImportRows(book));
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["app_ime_import", "app_ime_import", "app_ime_site", "app_ime_balances"]);
    expect(rpc.mock.calls[3][1]).toEqual({ p_code: "06515", p_rows: [{ period: "2026-04", balances: { saldo90: 3, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] } }] });
  });
});
