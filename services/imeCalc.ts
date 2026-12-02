/**
 * Cálculo y validaciones del IME (Informe de Movimiento Económico de farmacia), como lo hace el
 * libro INFOSISMED v4.1 del usuario. Reglas y decisiones en docs/IME_FARMACIA.md; léelo antes de
 * tocar esto.
 *
 * Lo esencial, comprobado con los 1 814 meses que guarda el libro:
 * - La **venta** del mes es lo depositado (suma de los T6), pagos de deudas incluidos.
 * - El **saldo del 90 %** sube con el 90 % de lo depositado (más el 90 % de los fondos que
 *   entregue la DISA y la valorización de exoneraciones) y **no baja**: el renglón «( − ) Valor
 *   del abastecimiento del mes» queda en 0.
 * - El **saldo del 10 %** sube igual con el 10 % y baja con los gastos de bienes y servicios.
 * - Las **guías** (solo las de referencia SISMED) bajan el **reembolso SIS pendiente**:
 *   anterior + consumo SIS valorizado del ICI − guías.
 * - La **deuda** es lo vendido según el SISMED que aún no se depositó, **mes por mes**. **Cada T6
 *   dice qué paga** (la venta del mes o la deuda de un mes anterior, o varias con su monto):
 *   una deuda vieja puede quedarse sin pagar mucho tiempo, así que el sistema no decide por su
 *   cuenta (decisión del usuario del 2026-12-01). Un T6 sin reparto paga la venta del mes.
 */
import { referenceGroup } from "./guidesReview";
import { formatSoles } from "./numberFormat";

/** Periodo de un IME: «2026-11». */
export type ImePeriod = string;

/** Venta de un mes que falta depositar. */
export interface ImeDebt {
  period: ImePeriod;
  amount: number;
}

export interface ImeBalances {
  saldo90: number;
  saldo10: number;
  reembolsoSis: number;
  reembolsoInterv: number;
  /** Lo que falta depositar, por mes de venta, del más antiguo al más reciente. */
  deudas: ImeDebt[];
}

/** Lo que paga un T6: la venta de un mes (el del IME o uno anterior que se debía). */
export interface ImePayment {
  period: ImePeriod;
  amount: number;
}

export interface ImeDeposit {
  /** «2027-01-31», o el texto tal como vino del libro si no es una fecha. */
  fecha: string;
  numero: string;
  importe: number;
  /** Qué paga. Vacío o sin dar: todo el importe paga la venta del mes del IME. */
  paga?: ImePayment[];
}

export interface ImeGuide {
  fecha: string;
  numero: string;
  importe: number;
  /** Referencia del almacén (SISMED, Estrategia, Transferencias…); al IME van solo las de SISMED. */
  referencia?: string;
  /**
   * Lo que decidió quien registra o revisa: `true` entra al IME, `false` no. Sin decidir, entra
   * si su referencia es SISMED (`countsForIme`). El sistema puede equivocarse con la referencia,
   * así que se puede cambiar (pedido del usuario del 2026-12-02).
   */
  ime?: boolean;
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
  /** Venta del mes en el SISMED; null si no se conoce (meses importados del libro). */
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

export interface ImeDebtResult {
  /** Deudas con que empezó el mes. */
  anteriores: ImeDebt[];
  ventaSismed: number | null;
  /** Lo que había que depositar: las deudas anteriores más la venta del mes. */
  porDepositar: number;
  depositado: number;
  /** Qué pagó lo depositado, mes por mes (el más antiguo primero). */
  pagado: ImeDebt[];
  /** Lo que queda por depositar, mes por mes. */
  pendientes: ImeDebt[];
  saldo: number;
  /** Lo depositado de más (no paga nada). */
  deMas: number;
}

export interface ImeResult {
  /** Lo depositado en el mes (la «venta» del IME). */
  venta: number;
  /** De lo depositado, lo que pagó deudas de meses anteriores. */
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
  deuda: ImeDebtResult;
  balances: ImeBalances;
}

/** Redondeo a céntimos, para que no se arrastren 39886.81000000001. */
export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const sum = <T>(items: T[], pick: (item: T) => number) => round2(items.reduce((total, item) => total + (pick(item) || 0), 0));

const CENT = 0.004;

export const totalDebt = (debts: ImeDebt[]) => sum(debts, (d) => d.amount);

/** Lo depositado en un grupo de T6. */
export const sumDeposits = (depositos: ImeDeposit[]) => sum(depositos, (d) => d.importe);

export const ZERO_BALANCES: ImeBalances = { saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] };

/** Lo que paga cada T6, mes por mes; un T6 sin reparto paga la venta del mes del IME. */
export const depositPayments = (deposito: ImeDeposit, period: ImePeriod): ImePayment[] =>
  deposito.paga && deposito.paga.length ? deposito.paga : [{ period, amount: deposito.importe }];

/** Lo que un T6 puede pagar: la venta del mes del IME o la deuda de un mes anterior. */
export interface ImePayOption {
  period: ImePeriod;
  /** Lo que se vendió (el mes del IME) o lo que se debía (un mes anterior). */
  owed: number;
  current: boolean;
}

/** Los meses que paga un T6; sin reparto, la venta del mes del IME. */
export const paymentPeriods = (deposito: ImeDeposit, period: ImePeriod): ImePeriod[] =>
  deposito.paga ? deposito.paga.map((p) => p.period) : [period];

/**
 * Marca o desmarca lo que paga un T6. Con una sola cosa marcada, la paga entera; con varias, cada
 * deuda propone lo que se debía y la venta del mes se queda con el resto del importe.
 */
export const togglePayment = (deposito: ImeDeposit, target: ImePeriod, period: ImePeriod, options: ImePayOption[]): ImeDeposit => {
  const selected = paymentPeriods(deposito, period);
  const next = selected.includes(target) ? selected.filter((p) => p !== target) : [...selected, target];
  if (next.length <= 1) return { ...deposito, paga: next.map((p) => ({ period: p, amount: deposito.importe })) };
  const debts = next.filter((p) => p !== period).sort();
  const paga: ImePayment[] = debts.map((p) => ({
    period: p,
    amount: (deposito.paga && deposito.paga.length > 1 ? deposito.paga.find((x) => x.period === p)?.amount : undefined) ?? options.find((o) => o.period === p)?.owed ?? 0,
  }));
  if (next.includes(period)) paga.unshift({ period, amount: Math.max(0, round2(deposito.importe - paga.reduce((t, x) => t + x.amount, 0))) });
  return { ...deposito, paga };
};

/** Cuánto paga un T6 de un mes, cuando paga varios. */
export const setPaymentAmount = (deposito: ImeDeposit, target: ImePeriod, amount: number): ImeDeposit =>
  ({ ...deposito, paga: deposito.paga?.map((p) => (p.period === target ? { ...p, amount } : p)) });

/** El importe de un T6; si paga una sola cosa, la paga entera. */
export const setDepositAmount = (deposito: ImeDeposit, importe: number): ImeDeposit =>
  ({ ...deposito, importe, paga: deposito.paga && deposito.paga.length === 1 ? [{ ...deposito.paga[0], amount: importe }] : deposito.paga });

/**
 * Lo que había que depositar (las deudas de meses anteriores y la venta del mes) frente a lo que
 * cada T6 dice que paga. Lo que nadie pagó sigue como deuda de su mes; lo pagado de más (o a un mes
 * que no se debía) queda aparte.
 */
export const applyDeposits = (
  anteriores: ImeDebt[],
  period: ImePeriod,
  ventaSismed: number | null,
  depositos: ImeDeposit[],
): ImeDebtResult => {
  const owed = [...anteriores]
    .filter((d) => d.amount > CENT && d.period !== period)
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((d) => ({ ...d, amount: round2(d.amount) }));
  if (ventaSismed !== null && ventaSismed > CENT) owed.push({ period, amount: round2(ventaSismed) });
  const paid = new Map<ImePeriod, number>();
  for (const deposito of depositos) {
    for (const p of depositPayments(deposito, period)) paid.set(p.period, round2((paid.get(p.period) ?? 0) + (p.amount || 0)));
  }
  const pagado: ImeDebt[] = [];
  const pendientes: ImeDebt[] = [];
  let deMas = 0;
  for (const debt of owed) {
    const given = paid.get(debt.period) ?? 0;
    paid.delete(debt.period);
    const pays = round2(Math.min(given, debt.amount));
    if (pays > CENT) pagado.push({ period: debt.period, amount: pays });
    const rest = round2(debt.amount - pays);
    if (rest > CENT) pendientes.push({ period: debt.period, amount: rest });
    deMas = round2(deMas + Math.max(0, given - debt.amount));
  }
  for (const extra of paid.values()) deMas = round2(deMas + extra);
  return {
    anteriores: owed.filter((d) => d.period !== period),
    ventaSismed,
    porDepositar: totalDebt(owed),
    depositado: sum(depositos, (d) => d.importe),
    pagado,
    pendientes,
    saldo: totalDebt(pendientes),
    deMas: deMas > CENT ? deMas : 0,
  };
};

/** El mes de un IME a partir de los saldos con que cerró el mes anterior. */
export const imeMonth = (prev: ImeBalances, input: ImeInputs, period: ImePeriod = ""): ImeResult => {
  const venta = sum(input.depositos, (d) => d.importe);
  const fondoSis = sum(input.fondos, (f) => f.sis);
  const fondoInterv = sum(input.fondos, (f) => f.interv);
  const guias = sum(input.guias.filter(guideInIme), (g) => g.importe);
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

  const deuda = applyDeposits(prev.deudas, period, input.ventaSismed, input.depositos);
  const regularizado = sum(deuda.pagado.filter((d) => d.period !== period), (d) => d.amount);

  return {
    venta, regularizado, fondoSis, fondoInterv, bloque90, bloque10,
    saldoTotal: round2(bloque90.saldo + bloque10.saldo),
    reembolsoSis, reembolsoInterv, guias, gastos, deuda,
    balances: {
      saldo90: bloque90.saldo, saldo10: bloque10.saldo,
      reembolsoSis: reembolsoSis.saldo, reembolsoInterv: reembolsoInterv.saldo, deudas: deuda.pendientes,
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

/** ¿Entra al IME? Lo que se decidió a mano o, si no, su referencia. */
export function guideInIme(guide: ImeGuide): boolean {
  return guide.ime ?? countsForIme(guide);
}

// --- Periodos ------------------------------------------------------------------------------

export const MONTH_NAMES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

export const periodOf = (year: number, month: number): ImePeriod => `${year}-${String(month).padStart(2, "0")}`;

export const previousPeriod = (period: ImePeriod): ImePeriod => {
  const [year, month] = period.split("-").map(Number);
  return month === 1 ? periodOf(year - 1, 12) : periodOf(year, month - 1);
};

export const nextPeriod = (period: ImePeriod): ImePeriod => {
  const [year, month] = period.split("-").map(Number);
  return month === 12 ? periodOf(year + 1, 1) : periodOf(year, month + 1);
};

/** «noviembre 2026». */
export const periodLabel = (period: ImePeriod) => {
  const [year, month] = period.split("-").map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
};

/** «noviembre». */
export const monthName = (period: ImePeriod) => MONTH_NAMES[Number(period.split("-")[1]) - 1];

// --- Validaciones --------------------------------------------------------------------------

/**
 * Algo que revisar antes de enviar el IME. `error`: hay que corregirlo; `explain`: puede pasar en
 * la realidad (un talonario perdido, una boleta anulada sin contar), pero el responsable tiene que
 * explicarlo y la explicación va con el IME para la UNGET.
 */
export interface ImeIssue {
  code: string;
  level: "error" | "explain";
  message: string;
  /** Explicaciones frecuentes para tocar en vez de escribir. */
  reasons?: string[];
}

export interface ImeBoletaRange {
  serie: string;
  del: number;
  al: number;
}

export interface ImeBoletas {
  rangos: ImeBoletaRange[];
  /** Boletas anuladas o de exoneraciones dentro de los rangos: no son ventas. */
  anuladas: number;
}

/** Boletas usadas en el mes (cada rango del, al). */
export const boletasUsadas = (boletas: ImeBoletas) =>
  boletas.rangos.reduce((total, r) => total + (r.al >= r.del && r.del > 0 ? r.al - r.del + 1 : 0), 0);

/** Ventas según las boletas: las usadas menos las anuladas o exoneradas. */
export const ventasPorBoletas = (boletas: ImeBoletas) => Math.max(0, boletasUsadas(boletas) - boletas.anuladas);

/** La última boleta usada el mes anterior, para seguir la numeración. */
export interface ImeLastBoleta {
  serie: string;
  al: number;
}

const BOLETA_GAP_REASONS = ["Se perdió una boleta", "Se perdió el talonario", "Se dañó una boleta y no se contó", "Las usé el mes pasado y no las registré"];
const BOLETA_SERIES_REASONS = ["Empecé un talonario nuevo", "Me entregaron otra serie"];
const BOLETA_COUNT_REASONS = ["Anulé una boleta y no la conté", "Una venta no se registró en el SISMED", "Registré en el SISMED una venta sin boleta"];

/**
 * Las boletas del mes: que sigan a la última del mes anterior, que «al» no sea menor que «del», que
 * los rangos no se pisen y que las ventas por boletas coincidan con las ventas del SISMED.
 */
export const checkBoletas = (boletas: ImeBoletas, ventasSismed: number, previous: ImeLastBoleta | null): ImeIssue[] => {
  const issues: ImeIssue[] = [];
  const rangos = boletas.rangos;
  if (rangos.length === 0) {
    if (ventasSismed > 0) issues.push({ code: "boletas-faltan", level: "error", message: `El SISMED registra ${ventasSismed} ventas: escriba las boletas que usó.` });
    return issues;
  }
  rangos.forEach((r, i) => {
    const which = rangos.length > 1 ? ` (rango ${i + 1})` : "";
    if (!r.serie.trim()) issues.push({ code: `boletas-serie-${i}`, level: "error", message: `Escriba la serie de las boletas${which}.` });
    if (!(r.del > 0) || !(r.al > 0)) issues.push({ code: `boletas-numero-${i}`, level: "error", message: `Escriba la primera y la última boleta${which}.` });
    else if (r.al < r.del) issues.push({ code: `boletas-orden-${i}`, level: "error", message: `La última boleta (${r.al}) no puede ser menor que la primera (${r.del})${which}.` });
  });
  for (let i = 0; i < rangos.length; i += 1) {
    for (let j = i + 1; j < rangos.length; j += 1) {
      const a = rangos[i];
      const b = rangos[j];
      if (a.serie.trim() === b.serie.trim() && a.del <= b.al && b.del <= a.al) {
        issues.push({ code: "boletas-repetidas", level: "error", message: `Los rangos ${i + 1} y ${j + 1} repiten boletas de la serie ${a.serie}.` });
      }
    }
  }
  if (boletas.anuladas < 0 || !Number.isInteger(boletas.anuladas)) {
    issues.push({ code: "boletas-anuladas", level: "error", message: "Las boletas anuladas deben ser un número entero." });
  } else if (boletas.anuladas > boletasUsadas(boletas)) {
    issues.push({ code: "boletas-anuladas", level: "error", message: `Anuló ${boletas.anuladas} boletas, pero solo usó ${boletasUsadas(boletas)}.` });
  }
  if (issues.some((i) => i.level === "error")) return issues;

  if (previous && previous.al > 0) {
    const same = rangos.filter((r) => r.serie.trim() === previous.serie.trim()).sort((a, b) => a.del - b.del);
    const expected = previous.al + 1;
    if (same.length === 0) {
      issues.push({
        code: "boletas-serie-nueva", level: "explain",
        message: `El mes pasado usó la serie ${previous.serie} (terminó en la ${previous.al}) y ahora la serie ${rangos[0].serie}. Explique el cambio.`,
        reasons: BOLETA_SERIES_REASONS,
      });
    } else if (same[0].del <= previous.al) {
      issues.push({ code: "boletas-ya-usadas", level: "error", message: `La boleta ${same[0].del} ya se usó: el mes pasado terminó en la ${previous.al}. Esta debería empezar en la ${expected}.` });
    } else if (same[0].del > expected) {
      const last = same[0].del - 1;
      issues.push({
        code: "boletas-salto", level: "explain",
        message: last === expected
          ? `Falta la boleta ${expected}: el mes pasado terminó en la ${previous.al} y este empieza en la ${same[0].del}. Explique qué pasó.`
          : `Faltan las boletas ${expected} a ${last}: el mes pasado terminó en la ${previous.al} y este empieza en la ${same[0].del}. Explique qué pasó.`,
        reasons: BOLETA_GAP_REASONS,
      });
    }
  }

  const ventas = ventasPorBoletas(boletas);
  if (ventas !== ventasSismed) {
    issues.push({
      code: "boletas-no-coinciden", level: "explain",
      message: `Usó ${boletasUsadas(boletas)} boletas${boletas.anuladas ? ` y anuló ${boletas.anuladas}` : ""}: son ${ventas} ventas, pero el SISMED registra ${ventasSismed}. Explique la diferencia.`,
      reasons: BOLETA_COUNT_REASONS,
    });
  }
  return issues;
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const T6_NUMBER = /^\d{4,12}$/;
/** Días después de cerrar el mes en que todavía es normal depositar la venta. */
export const DEPOSIT_GRACE_DAYS = 10;

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const lastDayOf = (period: ImePeriod) => {
  const [year, month] = period.split("-").map(Number);
  return `${period}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}`;
};

/**
 * Los T6 del mes: número, fecha e importe completos; ningún T6 repetido (en el mes ni en otro IME);
 * la fecha dentro del mes o pocos días después; y que no se deposite más de lo que se debía.
 */
export const checkDeposits = (
  depositos: ImeDeposit[],
  period: ImePeriod,
  deuda: ImeDebtResult,
  options: { today: string; usedElsewhere?: Map<string, string> },
): ImeIssue[] => {
  const issues: ImeIssue[] = [];
  const first = `${period}-01`;
  const last = lastDayOf(period);
  const seen = new Map<string, number>();
  depositos.forEach((d, i) => {
    const n = `T6 ${i + 1}`;
    const numero = d.numero.trim();
    if (!numero) issues.push({ code: `t6-numero-${i}`, level: "error", message: `${n}: escriba el número del T6.` });
    else if (!T6_NUMBER.test(numero)) issues.push({ code: `t6-numero-${i}`, level: "error", message: `${n}: el número del T6 solo lleva cifras (por ejemplo 260015482).` });
    else if (seen.has(numero)) issues.push({ code: `t6-repetido-${i}`, level: "error", message: `El T6 ${numero} está escrito dos veces.` });
    else if (options.usedElsewhere?.has(numero)) issues.push({ code: `t6-usado-${i}`, level: "error", message: `El T6 ${numero} ya está en el IME de ${options.usedElsewhere.get(numero)}.` });
    if (numero) seen.set(numero, i);

    if (!(d.importe > 0)) issues.push({ code: `t6-importe-${i}`, level: "error", message: `${n}: escriba el importe depositado.` });

    if (!ISO_DATE.test(d.fecha)) issues.push({ code: `t6-fecha-${i}`, level: "error", message: `${n}: escriba la fecha del depósito.` });
    else if (d.fecha > options.today) issues.push({ code: `t6-fecha-${i}`, level: "error", message: `${n}: la fecha ${d.fecha.split("-").reverse().join("/")} todavía no llega.` });
    else if (d.fecha < first) {
      issues.push({ code: `t6-antes-${i}`, level: "explain", message: `${n} es del ${d.fecha.split("-").reverse().join("/")}, antes de ${monthName(period)}. ¿Ya lo registró en el IME de otro mes?`, reasons: ["No lo registré antes", "Es un depósito atrasado"] });
    } else if (daysBetween(last, d.fecha) > DEPOSIT_GRACE_DAYS) {
      issues.push({ code: `t6-despues-${i}`, level: "explain", message: `${n} es del ${d.fecha.split("-").reverse().join("/")}, mucho después de cerrar ${monthName(period)}. ¿Es de este mes?`, reasons: ["Deposité tarde la venta de este mes", "Pagué una deuda"] });
    }
  });
  // Qué paga cada T6: lo repartido suma el importe, y cada deuda no recibe más de lo que era.
  const owed = new Map<ImePeriod, number>(deuda.anteriores.map((d) => [d.period, d.amount]));
  depositos.forEach((d, i) => {
    if (!d.paga || d.paga.length === 0 || !(d.importe > 0)) return;
    const n = `T6 ${i + 1}`;
    const spread = sum(d.paga, (p) => p.amount);
    if (Math.abs(spread - d.importe) > CENT) {
      issues.push({ code: `t6-reparto-${i}`, level: "error", message: `${n} es de ${formatSoles(d.importe)}, pero lo que dice que paga suma ${formatSoles(spread)}.` });
    }
    d.paga.forEach((p) => {
      if (p.period !== period && !owed.has(p.period)) issues.push({ code: `t6-sin-deuda-${i}-${p.period}`, level: "error", message: `${n} dice que paga ${periodLabel(p.period)}, pero de ese mes no se debe nada.` });
    });
  });
  const paid = new Map<ImePeriod, number>();
  depositos.forEach((d) => depositPayments(d, period).forEach((p) => paid.set(p.period, round2((paid.get(p.period) ?? 0) + (p.amount || 0)))));
  for (const [p, amount] of owed) {
    const given = paid.get(p) ?? 0;
    if (given - amount > CENT) issues.push({ code: `t6-paga-de-mas-${p}`, level: "error", message: `La deuda de ${periodLabel(p)} es ${formatSoles(amount)} y los T6 pagan ${formatSoles(given)}.` });
  }
  const venta = deuda.ventaSismed ?? 0;
  const forMonth = paid.get(period) ?? 0;
  if (forMonth - venta > CENT) {
    issues.push({
      code: "t6-de-mas", level: "explain",
      message: `Para la venta de ${monthName(period)} depositó ${formatSoles(forMonth)}, pero el SISMED dice que vendió ${formatSoles(venta)}. Revise los importes; si está bien, explique por qué.`,
      reasons: ["Redondeé el depósito", "Deposité una venta que el SISMED no tiene"],
    });
  }
  return issues;
};

/** Quita la pregunta final de un mensaje («… Explique la diferencia.») para listarlo con su respuesta. */
export const issueFact = (issue: ImeIssue) => issue.message.replace(/\s*(Explique|Revise)[^.]*\.$/, "").replace(/\s*¿[^?]*\?$/, "");

/** Los gastos del 10 %: completos, del mes y sin pasar del saldo disponible. */
export const checkExpenses = (gastos: ImeExpense[], period: ImePeriod, disponible10: number): ImeIssue[] => {
  const issues: ImeIssue[] = [];
  gastos.forEach((g, i) => {
    const n = `Gasto ${i + 1}`;
    if (!g.detalle.trim()) issues.push({ code: `gasto-detalle-${i}`, level: "error", message: `${n}: escriba qué se compró.` });
    if (!g.documento.trim()) issues.push({ code: `gasto-documento-${i}`, level: "error", message: `${n}: escriba el documento (boleta o factura).` });
    if (!(g.importe > 0)) issues.push({ code: `gasto-importe-${i}`, level: "error", message: `${n}: escriba el importe.` });
    if (!ISO_DATE.test(g.fecha)) issues.push({ code: `gasto-fecha-${i}`, level: "error", message: `${n}: escriba la fecha.` });
    else if (!g.fecha.startsWith(period)) issues.push({ code: `gasto-fecha-${i}`, level: "explain", message: `${n} es del ${g.fecha.split("-").reverse().join("/")}, fuera de ${monthName(period)}.`, reasons: ["Es un gasto atrasado"] });
  });
  const total = sum(gastos, (g) => g.importe);
  if (total - disponible10 > CENT) {
    issues.push({ code: "gasto-sin-saldo", level: "error", message: `Los gastos suman ${formatSoles(total)} y el saldo para gastos es ${formatSoles(disponible10)}.` });
  }
  return issues;
};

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
    const result = imeMonth(prev, entry.inputs, entry.period);
    known.set(entry.period, result.balances);
    return { period: entry.period, balances: result.balances, result };
  });
};
