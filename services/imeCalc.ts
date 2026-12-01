/**
 * Cálculo del IME (Informe de Movimiento Económico de farmacia), como lo hace el libro
 * INFOSISMED v4.1 del usuario. Reglas y decisiones en docs/IME_FARMACIA.md; léelo antes de
 * tocar esto.
 *
 * Lo esencial, comprobado con los 1 814 meses que guarda el libro:
 * - La **venta** del mes es lo depositado (suma de los T6), regularizaciones incluidas.
 * - El **saldo del 90 %** sube con el 90 % de lo depositado (más el 90 % de los fondos que
 *   entregue la DISA y la valorización de exoneraciones) y **no baja**: el renglón «( − ) Valor
 *   del abastecimiento del mes» queda en 0.
 * - El **saldo del 10 %** sube igual con el 10 % y baja con los gastos de bienes y servicios.
 * - Las **guías** (solo las de referencia SISMED) bajan el **reembolso SIS pendiente**:
 *   anterior + consumo SIS valorizado del ICI − guías.
 * - La **deuda** es lo vendido según el SISMED que aún no se depositó.
 */
import { referenceGroup } from "./guidesReview";

/** Periodo de un IME: «2026-11». */
export type ImePeriod = string;

export interface ImeBalances {
  saldo90: number;
  saldo10: number;
  reembolsoSis: number;
  reembolsoInterv: number;
  /** Venta del SISMED aún sin depositar (negativa si se depositó de más). */
  deuda: number;
}

export interface ImeDeposit {
  /** «2026-10-05», o el texto tal como vino si no es una fecha. */
  fecha: string;
  numero: string;
  importe: number;
  /** Periodo anterior que regulariza este depósito, si es de un mes pasado. */
  regulariza?: ImePeriod;
}

export interface ImeGuide {
  fecha: string;
  numero: string;
  importe: number;
  /** Referencia del almacén (SISMED, Estrategia, Transferencias…); al IME van solo las de SISMED. */
  referencia?: string;
}

export interface ImeExpense {
  fecha: string;
  partida: string;
  detalle: string;
  documento: string;
  importe: number;
}

/** Fondos que la DISA acredita haber entregado por SIS o intervención sanitaria. */
export interface ImeFund {
  fecha: string;
  documento: string;
  sis: number;
  interv: number;
}

export interface ImeInputs {
  depositos: ImeDeposit[];
  /** Venta valorizada del mes en el SISMED (VENTA × PRECIO); null si no se conoce. */
  ventaSismed: number | null;
  consumoSis: number;
  consumoInterv: number;
  exoneracion90: number;
  exoneracion10: number;
  guias: ImeGuide[];
  gastos: ImeExpense[];
  fondos: ImeFund[];
}

export interface ImeFundBlock {
  anterior: number;
  demanda: number;
  fondoSis: number;
  fondoInterv: number;
  exoneracion: number;
  disponible: number;
  /** Lo que se resta: abastecimiento en el 90 % (siempre 0) y gastos en el 10 %. */
  resta: number;
  saldo: number;
}

export interface ImeRefundBlock {
  anterior: number;
  consumo: number;
  total: number;
  entregado: number;
  saldo: number;
}

export interface ImeResult {
  /** Lo depositado en el mes (la «venta» del IME). */
  venta: number;
  /** De lo depositado, lo que regulariza meses anteriores. */
  regularizado: number;
  fondoSis: number;
  fondoInterv: number;
  bloque90: ImeFundBlock;
  bloque10: ImeFundBlock;
  saldoTotal: number;
  reembolsoSis: ImeRefundBlock;
  reembolsoInterv: ImeRefundBlock;
  guias: number;
  gastos: number;
  deuda: { anterior: number; ventaSismed: number | null; depositado: number; saldo: number };
  balances: ImeBalances;
}

/** Redondeo a céntimos, para que no se arrastren 39886.81000000001. */
export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const sum = <T>(items: T[], pick: (item: T) => number) => round2(items.reduce((total, item) => total + (pick(item) || 0), 0));

export const ZERO_BALANCES: ImeBalances = { saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deuda: 0 };

/** El mes de un IME a partir de los saldos con que cerró el mes anterior. */
export const imeMonth = (prev: ImeBalances, input: ImeInputs): ImeResult => {
  const venta = sum(input.depositos, (d) => d.importe);
  const regularizado = sum(input.depositos.filter((d) => d.regulariza), (d) => d.importe);
  const fondoSis = sum(input.fondos, (f) => f.sis);
  const fondoInterv = sum(input.fondos, (f) => f.interv);
  const guias = sum(input.guias, (g) => g.importe);
  const gastos = sum(input.gastos, (g) => g.importe);

  const block = (anterior: number, share: number, exoneracion: number, resta: number): ImeFundBlock => {
    const demanda = round2(venta * share);
    const sis = round2(fondoSis * share);
    const interv = round2(fondoInterv * share);
    const disponible = round2(anterior + demanda + sis + interv + exoneracion);
    return { anterior, demanda, fondoSis: sis, fondoInterv: interv, exoneracion, disponible, resta, saldo: round2(disponible - resta) };
  };
  const bloque90 = block(prev.saldo90, 0.9, input.exoneracion90, 0);
  const bloque10 = block(prev.saldo10, 0.1, input.exoneracion10, gastos);

  const refund = (anterior: number, consumo: number, entregado: number): ImeRefundBlock => {
    const total = round2(anterior + consumo);
    return { anterior, consumo, total, entregado, saldo: round2(total - entregado) };
  };
  const reembolsoSis = refund(prev.reembolsoSis, round2(input.consumoSis), guias);
  const reembolsoInterv = refund(prev.reembolsoInterv, round2(input.consumoInterv), 0);

  const deudaSaldo = input.ventaSismed === null ? prev.deuda : round2(prev.deuda + input.ventaSismed - venta);
  const deuda = { anterior: prev.deuda, ventaSismed: input.ventaSismed, depositado: venta, saldo: deudaSaldo };

  return {
    venta, regularizado, fondoSis, fondoInterv, bloque90, bloque10,
    saldoTotal: round2(bloque90.saldo + bloque10.saldo),
    reembolsoSis, reembolsoInterv, guias, gastos, deuda,
    balances: {
      saldo90: bloque90.saldo, saldo10: bloque10.saldo,
      reembolsoSis: reembolsoSis.saldo, reembolsoInterv: reembolsoInterv.saldo, deuda: deudaSaldo,
    },
  };
};

/**
 * Solo entran al IME las guías de referencia SISMED (decisión del usuario del 2026-12-01), con la
 * misma regla que agrupa las «Guías valorizadas» de Revisión de guías. Las importadas del libro no
 * traen referencia: las registró el usuario, así que cuentan.
 */
export const countsForIme = (guide: ImeGuide) =>
  guide.referencia === undefined || referenceGroup(guide.referencia) === "SISMED";

// --- Periodos y boletas -------------------------------------------------------------------

export const MONTH_NAMES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

export const periodOf = (year: number, month: number): ImePeriod => `${year}-${String(month).padStart(2, "0")}`;

export const previousPeriod = (period: ImePeriod): ImePeriod => {
  const [year, month] = period.split("-").map(Number);
  return month === 1 ? periodOf(year - 1, 12) : periodOf(year, month - 1);
};

/** «noviembre 2026». */
export const periodLabel = (period: ImePeriod) => {
  const [year, month] = period.split("-").map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
};

/** Boletas emitidas en el mes (del, al): «DEMANDA» del libro. */
export const boletasEmitidas = (del: number, al: number) => (al > 0 ? al - del + 1 : 0);

/** Recetas por demanda: las boletas emitidas menos las exoneradas o anuladas. */
export const recetasPorDemanda = (del: number, al: number, anuladas: number) =>
  Math.max(0, boletasEmitidas(del, al) - anuladas);

// --- Cadena de meses ----------------------------------------------------------------------

/** Un mes guardado: o trae sus saldos (los importados del libro) o sus datos para calcularlos. */
export type ImeChainEntry =
  | { period: ImePeriod; stored: ImeBalances }
  | { period: ImePeriod; inputs: ImeInputs };

export type ImeChainStep =
  | { period: ImePeriod; balances: ImeBalances; result?: ImeResult }
  | { period: ImePeriod; missingPrevious: ImePeriod };

/**
 * Saldos de cada mes de un establecimiento, en orden. Un mes calculado necesita el mes anterior:
 * si falta, no se calcula (el libro lo tomaba como 0 sin avisar). El primer mes de la cadena sin
 * mes anterior parte de `opening` si se da.
 */
export const imeChain = (entries: ImeChainEntry[], opening?: { before: ImePeriod; balances: ImeBalances }): ImeChainStep[] => {
  const sorted = [...entries].sort((a, b) => a.period.localeCompare(b.period));
  const known = new Map<ImePeriod, ImeBalances>();
  if (opening) known.set(opening.before, opening.balances);
  return sorted.map((entry) => {
    if ("stored" in entry) {
      known.set(entry.period, entry.stored);
      return { period: entry.period, balances: entry.stored };
    }
    const before = previousPeriod(entry.period);
    const prev = known.get(before);
    if (!prev) return { period: entry.period, missingPrevious: before };
    const result = imeMonth(prev, entry.inputs);
    known.set(entry.period, result.balances);
    return { period: entry.period, balances: result.balances, result };
  });
};
