/**
 * El IME guardado en Supabase (`supabase/SUPABASE_IME.sql`): leer un mes de la jurisdicción o los
 * meses de un establecimiento, registrar o corregir un mes, y cargar el historial del libro
 * INFOSISMED. Reglas en docs/IME_FARMACIA.md.
 *
 * La base guarda lo registrado y los saldos con que cierra cada mes; los saldos los calcula la web
 * (`imeCalc.ts`). Al corregir un mes, la web vuelve a calcular los meses siguientes del mismo
 * establecimiento y los manda junto (`laterBalances`).
 */
import type { ImeBook, ImeBookMonth, ImeRecipes } from "./imeBook";
import { bookDebtStep, regularizedStep, type BookDebtPayment, type ImeBookRegularization } from "./imeBookDebts";
import {
  imeMonth, previousPeriod, sumDeposits,
  type ImeBalances, type ImeBoletas, type ImeDebt, type ImeDeposit, type ImeExpense, type ImeFund, type ImeGuide, type ImeInputs, type ImeLastBoleta, type ImePeriod,
} from "./imeCalc";
import { callSendKeysRpc } from "./sendKeys";

export const IME_SQL = "SUPABASE_IME.sql";

/** Lo que la web leyó del SISMED del establecimiento (todas sus farmacias y puestos sumados). */
export interface ImeSismedData {
  /** Venta valorizada del mes (VENTA × PRECIO del TFORMDET). */
  venta: number;
  /** Ventas por demanda del mes (recetas de venta de TFORMATO). */
  ventas: number;
  /** Consumo SIS e intervención sanitaria valorizados (SIS × PRECIO, INTERSAN × PRECIO). */
  sis: number;
  interv: number;
  recetas: ImeRecipes;
  /** Guías de ingreso del almacén del mes (solo las de referencia SISMED cuentan). */
  guias: ImeGuide[];
  /** Cuándo se leyó (ISO). */
  leidoEl: string;
}

export interface ImeExplanation {
  code: string;
  message: string;
  reason: string;
}

/** Un mes registrado en la web. */
export interface ImeWebData {
  kind: "web";
  boletas: ImeBoletas;
  depositos: ImeDeposit[];
  gastos: ImeExpense[];
  fondos: ImeFund[];
  sismed: ImeSismedData;
  explicaciones: ImeExplanation[];
}

/**
 * Un mes importado del libro INFOSISMED, tal como venía. `regularizado`: lo que la UNGET corrigió
 * de sus deudas al revisar los T6 (reemplaza lo que se leía de MESES REGULARIZADOS y DEUDA). Los
 * importados antes del 2026-12-02 no traen `deuda` aparte: sale de sus saldos (`bookOwnDebt`).
 */
export type ImeBookData = { kind: "libro" } & Omit<ImeBookMonth, "site" | "period" | "balances" | "deuda"> & {
  deuda?: number;
  regularizado?: ImeBookRegularization;
};

export type ImeSource = "libro" | "web";

export interface ImeReport {
  code: string;
  period: ImePeriod;
  source: ImeSource;
  data: ImeWebData | ImeBookData;
  balances: ImeBalances;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
  /** Quién lo registró o importó. */
  createdBy?: string;
  createdByName?: string;
  createdAt?: string;
  /** La última corrección de la UNGET (o del ADMIN), si la hubo. */
  correctedBy?: string | null;
  correctedByName?: string | null;
  correctedAt?: string | null;
}

/** Del mes anterior solo llegan los saldos y las boletas (para seguir la numeración). */
export type ImePreviousReport = Omit<ImeReport, "data"> & { data: { boletas?: ImeBoletas | ImeBookData["boletas"] } };

export interface ImeMonthData {
  level: string;
  canEdit: boolean;
  canImport: boolean;
  /** Los establecimientos (código de 5 cifras) que ve quien pregunta. */
  codes: string[];
  reports: ImeReport[];
  previous: ImePreviousReport[];
  /** Todos los meses con algo guardado en la jurisdicción. */
  periods: ImePeriod[];
}

export interface ImeSiteData {
  canEdit: boolean;
  reports: ImeReport[];
}

export interface ImeImportResult {
  imported: number;
  skippedWeb: number;
  /** Meses del libro que la UNGET regularizó: no se pisan. */
  skippedCorrected: number;
  outside: string[];
}

const BALANCE_KEYS = ["saldo90", "saldo10", "reembolsoSis", "reembolsoInterv"] as const;

/** Saldos tal como llegan de la base, sin confiar en su forma. */
export const balancesOf = (value: unknown): ImeBalances => {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const balances = Object.fromEntries(BALANCE_KEYS.map((k) => [k, Number(raw[k]) || 0])) as Omit<ImeBalances, "deudas">;
  const deudas = Array.isArray(raw.deudas)
    ? raw.deudas
        .map((d) => ({ period: String((d as { period?: unknown })?.period ?? ""), amount: Number((d as { amount?: unknown })?.amount) || 0 }))
        .filter((d) => /^\d{4}-\d{2}$/.test(d.period) && d.amount > 0)
    : [];
  return { ...balances, deudas };
};

const normalize = <T extends { balances: unknown }>(row: T) => ({ ...row, balances: balancesOf(row.balances) });

/** La última boleta del mes anterior, para que el mes siga la numeración. */
export const lastBoletaOf = (report: { data: { boletas?: unknown } } | undefined): ImeLastBoleta | null => {
  const boletas = report?.data?.boletas as Partial<ImeBoletas> & { serie?: unknown; al?: unknown } | undefined;
  if (!boletas) return null;
  if (Array.isArray(boletas.rangos)) {
    const used = boletas.rangos.filter((r) => r && Number(r.al) > 0);
    const last = used[used.length - 1];
    return last ? { serie: String(last.serie ?? "").trim(), al: Number(last.al) } : null;
  }
  const al = Number(boletas.al);
  return al > 0 ? { serie: String(boletas.serie ?? "").trim(), al } : null;
};

/** Lo registrado de un mes como datos del cálculo. Del libro no se conoce la venta del SISMED. */
export const inputsOf = (data: ImeWebData | ImeBookData): ImeInputs =>
  data.kind === "web"
    ? {
        depositos: data.depositos, ventaSismed: data.sismed.venta, consumoSis: data.sismed.sis, consumoInterv: data.sismed.interv,
        exoneracion90: 0, exoneracion10: 0, guias: data.sismed.guias, gastos: data.gastos, fondos: data.fondos,
      }
    : {
        depositos: data.depositos, ventaSismed: null, consumoSis: data.consumoSis, consumoInterv: data.consumoInterv,
        exoneracion90: data.exoneracion90, exoneracion10: data.exoneracion10, guias: data.guias, gastos: data.gastos, fondos: data.fondos,
      };

/** Lo depositado en el mes (la «venta» del IME). */
export const depositedOf = (data: ImeWebData | ImeBookData) => (data.kind === "web" ? sumDeposits(data.depositos) : data.venta);

/** Lo que faltó depositar de la venta de un mes del libro: lo regularizado o su DEUDA. */
export const bookOwnDebt = (report: { period: ImePeriod; data: ImeBookData; balances: ImeBalances }) =>
  report.data.regularizado?.deuda ?? report.data.deuda ?? report.balances.deudas.find((d) => d.period === report.period)?.amount ?? 0;

/**
 * Las deudas de un mes del libro a partir de lo que se debía al empezarlo: lo regularizado por la
 * UNGET o, si no, lo que dicen MESES REGULARIZADOS y DEUDA.
 */
export const bookMonthDebts = (start: ImeDebt[], report: { period: ImePeriod; data: ImeBookData; balances: ImeBalances }): { pagos: BookDebtPayment[]; deudas: ImeDebt[] } =>
  report.data.regularizado
    ? regularizedStep(start, report.period, report.data.regularizado)
    : bookDebtStep(start, { period: report.period, deuda: bookOwnDebt(report), regularizacion: report.data.regularizacion, depositado: report.data.venta });

/**
 * Los saldos de todos los meses de un establecimiento, recalculados en orden:
 *
 * - Un mes **del libro** conserva sus saldos del 90 %, del 10 % y de los reembolsos (los guardó el
 *   libro) y vuelve a armar sus deudas desde las del mes anterior (`bookMonthDebts`).
 * - Un mes **de la web** se calcula entero desde el mes anterior (`imeMonth`); si falta el mes
 *   anterior, se queda con lo guardado.
 *
 * Así, regularizar un mes del libro o corregir uno de la web corrige todos los siguientes.
 */
export const siteBalances = (reports: ImeReport[]): Map<ImePeriod, ImeBalances> => {
  const out = new Map<ImePeriod, ImeBalances>();
  let prev: { period: ImePeriod; balances: ImeBalances } | null = null;
  for (const report of [...reports].sort((a, b) => a.period.localeCompare(b.period))) {
    let balances: ImeBalances;
    if (report.data.kind === "libro") {
      const step = bookMonthDebts(prev?.balances.deudas ?? [], { period: report.period, data: report.data as ImeBookData, balances: report.balances });
      balances = { ...report.balances, deudas: step.deudas };
    } else if (prev && prev.period === previousPeriod(report.period)) {
      balances = imeMonth(prev.balances, inputsOf(report.data), report.period).balances;
    } else {
      balances = report.balances;
    }
    out.set(report.period, balances);
    prev = { period: report.period, balances };
  }
  return out;
};

const sameBalances = (a: ImeBalances, b: ImeBalances) =>
  JSON.stringify({ ...a, deudas: [...a.deudas].sort((x, y) => x.period.localeCompare(y.period)) }) ===
  JSON.stringify({ ...b, deudas: [...b.deudas].sort((x, y) => x.period.localeCompare(y.period)) });

/**
 * Al corregir un mes, los saldos de los meses siguientes del mismo establecimiento, recalculados con
 * el mes corregido (`siteBalances`). Solo van los que cambian.
 */
export const laterBalances = (siteReports: ImeReport[], changed: ImeReport): Array<{ period: ImePeriod; balances: ImeBalances }> => {
  const reports = [...siteReports.filter((r) => r.period !== changed.period), changed];
  const stored = new Map(siteReports.map((r) => [r.period, r.balances]));
  return [...siteBalances(reports)]
    .filter(([period, balances]) => period > changed.period && (!stored.has(period) || !sameBalances(stored.get(period)!, balances)))
    .map(([period, balances]) => ({ period, balances }));
};

/** Los meses cuyos saldos guardados no son los recalculados (después de importar el libro). */
export const staleBalances = (siteReports: ImeReport[]): Array<{ period: ImePeriod; balances: ImeBalances }> => {
  const stored = new Map(siteReports.map((r) => [r.period, r.balances]));
  return [...siteBalances(siteReports)]
    .filter(([period, balances]) => !sameBalances(stored.get(period)!, balances))
    .map(([period, balances]) => ({ period, balances }));
};

/** Las filas para importar el libro: cada mes con lo que traía y sus saldos guardados. */
export const bookImportRows = (book: ImeBook) =>
  book.months.map(({ site, period, balances, ...rest }) => ({ code: site, period, data: { kind: "libro" as const, ...rest }, balances }));

/** De cuántos meses en cuántos se manda el libro (una sola llamada pesaría varios MB). */
export const IME_IMPORT_BATCH = 150;

export const imeApi = {
  month: async (period: ImePeriod): Promise<ImeMonthData> => {
    const data = await callSendKeysRpc<Partial<ImeMonthData> | null>("app_ime_month", { p_period: period }, IME_SQL);
    return {
      level: data?.level ?? "",
      canEdit: Boolean(data?.canEdit),
      canImport: Boolean(data?.canImport),
      codes: data?.codes ?? [],
      reports: (data?.reports ?? []).map(normalize),
      previous: (data?.previous ?? []).map(normalize),
      periods: data?.periods ?? [],
    };
  },
  site: async (code: string): Promise<ImeSiteData> => {
    const data = await callSendKeysRpc<Partial<ImeSiteData> | null>("app_ime_site", { p_code: code }, IME_SQL);
    return { canEdit: Boolean(data?.canEdit), reports: (data?.reports ?? []).map(normalize) };
  },
  /** En qué IME están ya estos T6 (sin contar el mes que se registra): número → «noviembre 2026 (06515)». */
  t6Used: async (numbers: string[], code: string, period: ImePeriod) =>
    numbers.length
      ? (await callSendKeysRpc<Array<{ numero: string; code: string; period: string }> | null>("app_ime_t6_used", { p_numbers: numbers, p_code: code, p_period: period }, IME_SQL)) ?? []
      : [],
  save: (code: string, period: ImePeriod, data: ImeWebData, balances: ImeBalances, later: Array<{ period: ImePeriod; balances: ImeBalances }>) =>
    callSendKeysRpc<{ saved: boolean }>("app_ime_save", { p_code: code, p_period: period, p_data: data, p_balances: balances, p_later: later }, IME_SQL),
  /** Regulariza las deudas de un mes del libro (solo la UNGET y el ADMIN); `null` vuelve a lo del libro. */
  regularize: (code: string, period: ImePeriod, regularizado: ImeBookRegularization | null, balances: ImeBalances, later: Array<{ period: ImePeriod; balances: ImeBalances }>) =>
    callSendKeysRpc<{ saved: boolean }>("app_ime_regularize", { p_code: code, p_period: period, p_regularizado: regularizado, p_balances: balances, p_later: later }, IME_SQL),
  /** Guarda saldos recalculados de meses ya guardados. */
  balances: (code: string, rows: Array<{ period: ImePeriod; balances: ImeBalances }>) =>
    callSendKeysRpc<{ updated: number }>("app_ime_balances", { p_code: code, p_rows: rows }, IME_SQL),
  /**
   * Carga el libro por partes; `onProgress` recibe cuántos meses van. Después vuelve a calcular los
   * saldos de los establecimientos que tienen meses de la web o regularizados por la UNGET: los
   * meses del libro se calculan sin ellos.
   */
  importBook: async (rows: ReturnType<typeof bookImportRows>, onProgress?: (done: number, total: number, step: "import" | "rebalance") => void): Promise<ImeImportResult> => {
    const total: ImeImportResult = { imported: 0, skippedWeb: 0, skippedCorrected: 0, outside: [] };
    const rebalance = new Set<string>();
    for (let i = 0; i < rows.length; i += IME_IMPORT_BATCH) {
      const part = await callSendKeysRpc<ImeImportResult & { rebalance?: string[] }>("app_ime_import", { p_rows: rows.slice(i, i + IME_IMPORT_BATCH) }, IME_SQL);
      total.imported += part?.imported ?? 0;
      total.skippedWeb += part?.skippedWeb ?? 0;
      total.skippedCorrected += part?.skippedCorrected ?? 0;
      for (const code of part?.outside ?? []) if (!total.outside.includes(code)) total.outside.push(code);
      for (const code of part?.rebalance ?? []) rebalance.add(code);
      onProgress?.(Math.min(rows.length, i + IME_IMPORT_BATCH), rows.length, "import");
    }
    const codes = [...rebalance].sort();
    for (let i = 0; i < codes.length; i += 1) {
      const site = await imeApi.site(codes[i]);
      const stale = staleBalances(site.reports);
      if (stale.length) await imeApi.balances(codes[i], stale);
      onProgress?.(i + 1, codes.length, "rebalance");
    }
    return total;
  },
};
