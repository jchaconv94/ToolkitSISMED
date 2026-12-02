/**
 * Lo que revisa el informático SISMED de la UNGET en el IME de un mes (pedido del usuario del
 * 2026-12-02: «necesito ver si está bien realmente su T6, revisar sus ventas, revisar sus boletas.
 * Si está mal, corregirlo»):
 *
 * - **La cuenta de lo que debía depositar** (`monthLedger`): cada deuda de meses anteriores y la
 *   venta del mes, con lo que debía, lo que pagaron los T6 y lo que queda.
 * - **Las comprobaciones** (`reviewMonth`): venta frente a lo depositado, boletas frente a las
 *   ventas del SISMED y su numeración, los T6 y la deuda al cierre. Cada una dice si está bien y,
 *   si no, una etiqueta corta para la tabla del mes.
 *
 * Sirve igual para un mes registrado en la web y para uno importado del libro (que no tiene la
 * venta del SISMED: ahí la venta del mes es lo depositado para el mes más lo que quedó debiendo).
 */
import {
  applyDeposits, boletasUsadas, checkBoletas, checkDeposits, monthName, round2, sumDeposits, totalDebt, ventasPorBoletas,
  type ImeDebt, type ImeIssue, type ImePeriod,
} from "./imeCalc";
import { formatSoles } from "./numberFormat";
import { bookMonthDebts, lastBoletaOf, type ImeBookData, type ImeReport } from "./imeStore";

export interface ImeLedgerRow {
  period: ImePeriod;
  /** La venta del propio mes (no una deuda anterior). */
  current: boolean;
  debia: number;
  pago: number;
  queda: number;
  /** Mes del libro: el libro no anotó el pago, pero el depósito es justo esa deuda. */
  deducido?: boolean;
}

export interface ImeLedger {
  rows: ImeLedgerRow[];
  depositado: number;
  /** De lo depositado, lo que pagó deudas de meses anteriores. */
  pagadoDeudas: number;
  deMas: number;
  /** Lo que queda por depositar al cerrar el mes, de todos los meses. */
  debe: number;
  deudas: ImeDebt[];
}

type MonthReport = Pick<ImeReport, "period" | "data" | "balances">;

/** La cuenta del mes: lo que debía depositar (deudas y venta), lo que pagó y lo que queda. */
export const monthLedger = (prevDeudas: ImeDebt[], report: MonthReport): ImeLedger => {
  const { period } = report;
  if (report.data.kind === "web") {
    const d = applyDeposits(prevDeudas, period, report.data.sismed.venta, report.data.depositos);
    const owed = [...d.anteriores, ...(d.ventaSismed && d.ventaSismed > 0.004 ? [{ period, amount: round2(d.ventaSismed) }] : [])];
    return {
      rows: owed.map((o) => ({
        period: o.period, current: o.period === period, debia: o.amount,
        pago: d.pagado.find((p) => p.period === o.period)?.amount ?? 0,
        queda: d.pendientes.find((p) => p.period === o.period)?.amount ?? 0,
      })),
      depositado: d.depositado,
      pagadoDeudas: round2(d.pagado.filter((p) => p.period !== period).reduce((t, p) => t + p.amount, 0)),
      deMas: d.deMas,
      debe: d.saldo,
      deudas: d.pendientes,
    };
  }
  const book = report.data as ImeBookData;
  const step = bookMonthDebts(prevDeudas, { period, data: book, balances: report.balances });
  const rows: ImeLedgerRow[] = prevDeudas
    .filter((d) => d.period < period && d.amount > 0.004)
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((d) => {
      const paid = step.pagos.find((p) => p.period === d.period);
      return { period: d.period, current: false, debia: d.amount, pago: paid?.amount ?? 0, queda: step.deudas.find((x) => x.period === d.period)?.amount ?? 0, deducido: paid?.deducido };
    });
  const pagadoDeudas = round2(step.pagos.reduce((t, p) => t + p.amount, 0));
  const own = step.deudas.find((d) => d.period === period)?.amount ?? 0;
  const forMonth = Math.max(0, round2(book.venta - pagadoDeudas));
  if (forMonth + own > 0.004) rows.push({ period, current: true, debia: round2(forMonth + own), pago: forMonth, queda: own });
  return { rows, depositado: book.venta, pagadoDeudas, deMas: 0, debe: totalDebt(step.deudas), deudas: step.deudas };
};

export type ImeCheckState = "ok" | "warning" | "danger" | "neutral";

export interface ImeCheck {
  id: "venta" | "boletas" | "t6" | "deuda";
  label: string;
  state: ImeCheckState;
  value: string;
  detail: string;
  /** Etiqueta corta para la tabla del mes cuando hay algo que revisar. */
  flag?: string;
}

export interface ImeMonthReview {
  ledger: ImeLedger;
  checks: ImeCheck[];
  /** Lo que se encontró en boletas y T6, con sus mensajes completos. */
  boletaIssues: ImeIssue[];
  depositIssues: ImeIssue[];
  /** Las etiquetas de lo que hay que revisar. */
  flags: string[];
}

/** «setiembre, octubre y noviembre 2026». */
export const monthsLabel = (periods: ImePeriod[]) => {
  const byYear = new Map<string, string[]>();
  for (const p of [...periods].sort()) byYear.set(p.slice(0, 4), [...(byYear.get(p.slice(0, 4)) ?? []), monthName(p)]);
  const parts = [...byYear].map(([year, names]) => `${names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : names[0]} ${year}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : parts[0] ?? "";
};

const NUMBERING = new Set(["boletas-salto", "boletas-serie-nueva"]);

const boletasCheck = (issues: ImeIssue[], used: number, ventas: number | null, numberingOnly: boolean): ImeCheck => {
  const errors = issues.filter((i) => i.level === "error");
  const repeated = issues.find((i) => i.code === "boletas-ya-usadas");
  const jump = issues.find((i) => NUMBERING.has(i.code));
  const mismatch = issues.find((i) => i.code === "boletas-no-coinciden");
  const value = `${used} boletas`;
  if (repeated) return { id: "boletas", label: "Boletas", state: "danger", value, detail: repeated.message, flag: "Boletas repetidas" };
  if (errors.length) return { id: "boletas", label: "Boletas", state: "danger", value, detail: errors[0].message, flag: "Boletas incompletas" };
  if (jump) return { id: "boletas", label: "Boletas", state: "warning", value, detail: jump.message.replace(/\s*Explique[^.]*\.$/, ""), flag: jump.code === "boletas-salto" ? "Salto de boletas" : "Cambio de serie" };
  if (mismatch) return { id: "boletas", label: "Boletas", state: "warning", value, detail: mismatch.message.replace(/\s*Explique[^.]*\.$/, ""), flag: "Boletas no cuadran" };
  return { id: "boletas", label: "Boletas", state: "ok", value, detail: numberingOnly || ventas === null ? "La numeración sigue a la del mes anterior" : `Coinciden con las ${ventas} ventas del SISMED y siguen la numeración` };
};

/**
 * Las comprobaciones de un mes. `prev`: el mes anterior del establecimiento (sus saldos y sus
 * boletas), o `null` si no está.
 */
export const reviewMonth = (
  report: MonthReport,
  prev: { balances: { deudas: ImeDebt[] }; data: { boletas?: unknown } } | null,
  options: { today: string; usedElsewhere?: Map<string, string> },
): ImeMonthReview => {
  const ledger = monthLedger(prev?.balances.deudas ?? [], report);
  const { period } = report;
  const debtCheck: ImeCheck = ledger.debe > 0.004
    ? {
        id: "deuda", label: "Deuda al cierre", state: "danger", value: formatSoles(ledger.debe),
        detail: `Falta depositar ${ledger.deudas.length === 1 ? "la venta" : "las ventas"} de ${monthsLabel(ledger.deudas.map((d) => d.period))}`,
      }
    : { id: "deuda", label: "Deuda al cierre", state: "ok", value: "No debe", detail: "Todo lo vendido está depositado" };

  if (report.data.kind === "web") {
    const data = report.data;
    const hadSales = data.sismed.ventas > 0 || data.sismed.venta > 0;
    const boletaIssues = hadSales ? checkBoletas(data.boletas, data.sismed.ventas, lastBoletaOf(prev ?? undefined)) : [];
    const deuda = applyDeposits(prev?.balances.deudas ?? [], period, data.sismed.venta, data.depositos);
    const depositIssues = checkDeposits(data.depositos, period, deuda, options);
    const sale = ledger.rows.find((r) => r.current);
    const venta: ImeCheck = !sale
      ? { id: "venta", label: "Venta del mes", state: "neutral", value: "Sin ventas", detail: `En ${monthName(period)} no hubo ventas en el SISMED` }
      : sale.queda > 0.004
        ? { id: "venta", label: "Venta del mes", state: "warning", value: formatSoles(sale.debia), detail: `Depositó ${formatSoles(sale.pago)}: falta ${formatSoles(sale.queda)} de la venta de ${monthName(period)}`, flag: sale.pago > 0.004 ? "Depositó menos" : "No depositó" }
        : { id: "venta", label: "Venta del mes", state: "ok", value: formatSoles(sale.debia), detail: "Depositó toda la venta del SISMED" };
    const boletas: ImeCheck = hadSales
      ? boletasCheck(boletaIssues, ventasPorBoletas(data.boletas), data.sismed.ventas, false)
      : { id: "boletas", label: "Boletas", state: "neutral", value: "Sin ventas", detail: "Sin ventas no se piden boletas" };
    const t6Errors = depositIssues.filter((i) => i.level === "error");
    const t6Warn = depositIssues.filter((i) => i.level === "explain");
    const t6Value = data.depositos.length ? `${data.depositos.length} T6 · ${formatSoles(sumDeposits(data.depositos))}` : "Sin T6";
    const t6: ImeCheck = t6Errors.length
      ? { id: "t6", label: "Depósitos T6", state: "danger", value: t6Value, detail: t6Errors[0].message, flag: "T6 con error" }
      : t6Warn.length
        ? { id: "t6", label: "Depósitos T6", state: "warning", value: t6Value, detail: t6Warn[0].message.replace(/\s*(Revise|Explique)[^.]*\.$/, "").replace(/\s*¿[^?]*\?$/, ""), flag: t6Warn.some((i) => i.code === "t6-de-mas") ? "Depositó de más" : "T6 fuera de fecha" }
        : { id: "t6", label: "Depósitos T6", state: data.depositos.length ? "ok" : "neutral", value: t6Value, detail: data.depositos.length ? "Números, fechas e importes completos" : "No registró depósitos este mes" };
    const checks = [venta, boletas, t6, debtCheck];
    const flags = checks.map((c) => c.flag).filter((f): f is string => Boolean(f));
    return { ledger, checks, boletaIssues, depositIssues, flags };
  }

  const book = report.data as ImeBookData;
  const used = book.boletas.al >= book.boletas.del && book.boletas.del > 0 ? book.boletas.al - book.boletas.del + 1 : 0;
  const rangos = used ? [{ serie: book.boletas.serie, del: book.boletas.del, al: book.boletas.al }] : [];
  const boletaIssues = used
    ? checkBoletas({ rangos, anuladas: 0 }, boletasUsadas({ rangos, anuladas: 0 }), lastBoletaOf(prev ?? undefined)).filter((i) => i.code !== "boletas-no-coinciden")
    : [];
  const t6Sum = sumDeposits(book.depositos);
  const t6Value = book.depositos.length ? `${book.depositos.length} T6 · ${formatSoles(t6Sum)}` : "Sin T6";
  const t6: ImeCheck = Math.abs(t6Sum - book.venta) > 0.05
    ? { id: "t6", label: "Depósitos T6", state: "warning", value: t6Value, detail: `Los T6 suman ${formatSoles(t6Sum)} y el libro dice que depositó ${formatSoles(book.venta)}`, flag: "T6 no suman" }
    : { id: "t6", label: "Depósitos T6", state: book.depositos.length ? "ok" : "neutral", value: t6Value, detail: book.depositos.length ? "Suman lo que el libro dice que depositó" : book.noVenta ? "No hubo venta" : "No depositó este mes" };
  const sale = ledger.rows.find((r) => r.current);
  const venta: ImeCheck = !sale
    ? { id: "venta", label: "Venta del mes", state: "neutral", value: book.noVenta ? "No hubo venta" : formatSoles(0), detail: ledger.pagadoDeudas > 0.004 ? `Lo depositado pagó deudas de ${monthsLabel(ledger.rows.filter((r) => r.pago > 0.004).map((r) => r.period))}` : "El libro no anota venta este mes" }
    : sale.queda > 0.004
      ? { id: "venta", label: "Venta del mes", state: "warning", value: formatSoles(sale.debia), detail: `Depositó ${formatSoles(sale.pago)}: quedó debiendo ${formatSoles(sale.queda)} de la venta de ${monthName(period)}`, flag: sale.pago > 0.004 ? "Depositó menos" : "No depositó" }
      : { id: "venta", label: "Venta del mes", state: "ok", value: formatSoles(sale.debia), detail: `Depositó la venta de ${monthName(period)}` };
  const checks = [venta, used ? boletasCheck(boletaIssues, used, null, true) : { id: "boletas" as const, label: "Boletas", state: "neutral" as const, value: "Sin boletas", detail: "El libro no anota boletas este mes" }, t6, debtCheck];
  const flags = checks.map((c) => c.flag).filter((f): f is string => Boolean(f));
  return { ledger, checks, boletaIssues, depositIssues: [], flags };
};

/** «2026-09-25» → «25/09/2026»; una fecha del libro que no es fecha se deja como vino. */
export const dayLabel = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : iso || "—");

/** «el 25/09/2026 a las 10:30», de una marca de tiempo (hora de este equipo). */
export const momentLabel = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `el ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} a las ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
