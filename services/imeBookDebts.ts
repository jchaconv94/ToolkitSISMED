/**
 * Las deudas del libro INFOSISMED, mes a mes, con sus pagos (docs/IME_FARMACIA.md §2.1).
 *
 * El libro anota en cada mes dos cosas por separado (hoja DATOS_IME):
 *
 * - **DEUDA** (columna AB): lo que faltó depositar de la venta de ese mes («Clic aquí si faltó
 *   depositar ventas del mes»). Se anota desde enero 2025.
 * - **MESES REGULARIZADOS** (columna AA): en el mes en que se pagó, qué deudas de meses anteriores
 *   se pagaron y cuánto. Lo arma el formulario «Regularizar depósitos» (hasta seis meses con su
 *   monto y «otro motivo»): «Se depositó S/.0 de SETIEMBRE y se regularizó: S/.779.6 de AGOSTO».
 *   Los meses van sin año: es el último mes con ese nombre antes del pago. Antes de 2025 el texto
 *   se escribía a mano («Noviembre, Diciembre», «Octubre S/. 913.80 Del T6: 230017832»).
 *
 * Con las dos se sabe qué sigue debiendo cada establecimiento al cerrar cada mes, y desde cuándo.
 */
import { periodOf, round2, type ImeDebt, type ImePeriod } from "./imeCalc";

const MONTHS = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SETIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];

/** Mes escrito a mano, con los errores de tipeo del libro («JUILO», «FEBRRERO», «SEPTIEMBRE»). */
const monthOf = (word: string): number | null => {
  if (word === "SEPTIEMBRE") return 9;
  if (word.length < 4) return null;
  const exact = MONTHS.indexOf(word);
  if (exact >= 0) return exact + 1;
  const close = MONTHS.findIndex((m) => Math.abs(m.length - word.length) <= 1 && editDistance(m, word) <= 1);
  return close >= 0 ? close + 1 : null;
};

/** Distancia de edición con transposiciones (Damerau–Levenshtein restringida). */
const editDistance = (a: string, b: string): number => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
};

/** Una línea de lo regularizado: uno o más meses (o un motivo) y su monto. */
export interface BookRegularization {
  months: Array<{ month: number; year: number | null }>;
  /** Monto pagado; `null` si el texto solo nombra los meses (se pagaron completos). */
  amount: number | null;
  /** Las palabras que acompañan («DEUDA DE INVENTARIO», «DEUDA DE DARLIN»). */
  motivo: string;
  /** Depositado de más o saldo sobrante: no paga ninguna deuda. */
  demas: boolean;
  /** «Debe S/.5.70»: una nota de lo que se debe, no un pago. */
  nota: boolean;
}

const normalize = (text: string) => text.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const num = (raw: string) => {
  const value = Number(raw.replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(value) ? round2(value) : 0;
};

/**
 * Lee el texto de MESES REGULARIZADOS. `total` es el depósito que se regularizó cuando el texto lo
 * dice aparte («Se regularizó el depósito de: S/.270.9, Motivo: deuda de agosto»).
 */
export const parseRegularization = (raw: string): { total: number | null; items: BookRegularization[] } => {
  let text = normalize(raw)
    .replace(/\bT6\s*:?\s*\d+/g, " ")
    .replace(/N\s*[°º]\s*\d+/g, " ");
  let total: number | null = null;
  // Lo depositado para el propio mes no es un pago de deudas.
  const deposited = /^\s*SE DEPOSITO\s+S\/\.?\s*-?[\d.,]+(?:E-?\d+)?\s+DE\s+[A-Z]+\s+Y\s+SE\s+REGULARIZO\s*:?/.exec(text);
  if (deposited) text = text.slice(deposited[0].length);
  else {
    const withReason = /^\s*SE REGULARIZO EL DEPOSITO DE\s*:?\s*S\/\.?\s*(\d+(?:[.,]\d+)?)\s*,?\s*MOTIVO\s*:?/.exec(text);
    if (withReason) {
      total = num(withReason[1]);
      text = text.slice(withReason[0].length);
    } else {
      text = text.replace(/^\s*SE REGULARIZO( EL DEPOSITO DE)?\s*:?/, " ");
    }
  }

  const items: BookRegularization[] = [];
  let style: "amount" | "month" | null = null;
  let current: BookRegularization | null = null;
  // Las palabras antes del primer monto o mes («DEUDA DE 417.8 DE ABRIL») van con la primera línea.
  let leading = "";
  const flags = (words: string) => ({ demas: /\b(DEMAS|SOBRANTE)\b|\bDE MAS\b/.test(words), nota: /\bDEBE\b/.test(words) });
  const start = () => {
    current = { months: [], amount: null, motivo: leading, ...flags(leading) };
    leading = "";
    items.push(current);
    return current;
  };
  const tokens = text.match(/S\/\.?|\d+(?:[.,]\d+)*|[A-Z]+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.startsWith("S/")) continue;
    if (/^\d/.test(token)) {
      const prev = current as BookRegularization | null;
      // «JULIO 2022»: el año del mes que lo antecede.
      if (/^20\d\d$/.test(token) && prev?.months.length && /^[A-Z]/.test(tokens[i - 1] ?? "") && monthOf(tokens[i - 1]) !== null) {
        prev.months[prev.months.length - 1].year = Number(token);
        continue;
      }
      style ??= "amount";
      const item: BookRegularization = style === "amount" || !prev || prev.amount !== null ? start() : prev;
      item.amount = num(token);
      continue;
    }
    const month = monthOf(token);
    if (month !== null) {
      style ??= "month";
      const prev = current as BookRegularization | null;
      const item: BookRegularization = !prev || (style === "month" && prev.amount !== null) ? start() : prev;
      item.months.push({ month, year: null });
      continue;
    }
    const item = current as BookRegularization | null;
    if (!item) {
      leading = `${leading} ${token}`.trim();
      continue;
    }
    if (token === "DEMAS" || token === "SOBRANTE" || (token === "MAS" && tokens[i - 1] === "DE")) item.demas = true;
    else if (token === "DEBE") item.nota = true;
    item.motivo = `${item.motivo} ${token}`.trim();
  }
  // Sin montos ni meses («Motivo: DEUDA DE INVENTARIO»): todo el depósito regularizado.
  if (!items.length && leading) {
    items.push({ months: [], amount: null, motivo: leading, ...flags(leading) });
  }
  return { total, items };
};

/** Palabras que solo dicen «deuda» sin decir de qué: se paga lo más antiguo. */
const GENERIC = new Set(["DEUDA", "DEUDAS", "DE", "DEL", "LA", "EL", "Y", "EN", "MES", "MESES", "ANTERIOR", "ANTERIORES", "ACUMULADA", "ARRASTRADA", "ARRASTADA", "REGULARIZACION", "SALDO", "TOTAL", "PENDIENTE", "MOTIVO"]);
const isGeneric = (motivo: string) => motivo.split(" ").every((w) => !w || GENERIC.has(w));

/** Un pago de deuda que se hizo en un mes. */
export interface BookDebtPayment {
  period: ImePeriod;
  amount: number;
  /** El libro no dice que se pagó: el mes no tiene texto y depositó justo lo que se debía. */
  deducido?: boolean;
}

export interface BookDebtMonth {
  period: ImePeriod;
  /** Lo que faltó depositar de la venta del mes (DEUDA). */
  deuda: number;
  /** MESES REGULARIZADOS, tal como está en el libro. */
  regularizacion: string;
  /** Lo depositado en el mes (VENTA). */
  depositado: number;
}

/**
 * Un mes del libro a partir de lo que se debía al empezarlo: lo que pagó de deudas anteriores y lo
 * que quedó debiendo al cerrar, mes por mes.
 *
 * - Cada pago va al mes que nombra el texto; si ese mes no debe nada (el mes mal elegido en el
 *   formulario, o «DEUDA DE INVENTARIO» sin mes), a la deuda que tiene justo ese monto.
 * - Un mes **sin texto** que depositó justo lo que se debía (una deuda o todas) se toma como pago y
 *   se marca `deducido`: el libro no lo anotó, pero el monto lo dice.
 * - Lo demás no cambia nada: lo que no se pudo cruzar sigue como deuda y el texto se ve tal cual.
 */
export const bookDebtStep = (start: ImeDebt[], m: BookDebtMonth): { pagos: BookDebtPayment[]; deudas: ImeDebt[] } => {
  const open = openDebts(start, m.period);
  const [year, monthNumber] = m.period.split("-").map(Number);
  const paid = new Map<ImePeriod, number>();
  const pay = (period: ImePeriod, wanted: number | null) => {
    const owed = open.get(period) ?? 0;
    const amount = round2(Math.min(owed, wanted ?? owed));
    if (amount <= 0.004) return 0;
    const left = round2(owed - amount);
    if (left > 0.004) open.set(period, left);
    else open.delete(period);
    paid.set(period, round2((paid.get(period) ?? 0) + amount));
    return amount;
  };
  /** El último mes con ese nombre antes del pago; si ese no debe nada, uno anterior que sí deba. */
  const resolve = (month: number, explicitYear: number | null): ImePeriod | null => {
    if (explicitYear) return periodOf(explicitYear, month);
    const candidates = [0, 1, 2, 3, 4].map((k) => periodOf(year - k - (month >= monthNumber ? 1 : 0), month));
    return candidates.find((p) => (open.get(p) ?? 0) > 0.004) ?? null;
  };
  /** La deuda pendiente que tiene justo ese monto (el mes mal elegido o «DEUDA DE INVENTARIO»). */
  const sameAmount = (amount: number | null): ImePeriod | null =>
    amount === null ? null : [...open.keys()].sort().find((p) => Math.abs((open.get(p) ?? 0) - amount) <= 0.05) ?? null;

  const inferred = new Set<ImePeriod>();
  if (!m.regularizacion.trim() && m.depositado > 0.004 && open.size) {
    const all = round2([...open.values()].reduce((sum, v) => sum + v, 0));
    const match = Math.abs(all - m.depositado) <= 0.05 ? [...open.keys()] : [sameAmount(m.depositado)].filter((p): p is ImePeriod => p !== null);
    for (const period of match) {
      pay(period, null);
      inferred.add(period);
    }
  }

  const { total, items } = parseRegularization(m.regularizacion);
  const payments = items.filter((item) => !item.demas && !item.nota);
  for (const item of payments) {
    const amount = item.amount ?? (payments.length === 1 ? total : null);
    // Sin monto, solo se paga lo que el texto nombra: los meses completos.
    if (amount === null && !item.months.length) continue;
    let targets: ImePeriod[];
    if (item.months.length) {
      const named = item.months.map((x) => resolve(x.month, x.year)).filter((p): p is ImePeriod => p !== null).sort();
      const match = named.length ? null : sameAmount(amount);
      targets = named.length ? named : match ? [match] : [];
    } else {
      const match = sameAmount(amount);
      targets = match ? [match] : isGeneric(item.motivo) || /\bDEUDA\b/.test(item.motivo) ? [...open.keys()].sort() : [];
    }
    let left = amount;
    for (const period of targets) {
      if (left !== null && left <= 0.004) break;
      const done = pay(period, left);
      if (left !== null) left = round2(left - done);
    }
  }

  if (m.deuda > 0.004) open.set(m.period, round2((open.get(m.period) ?? 0) + m.deuda));
  return {
    pagos: [...paid].map(([period, amount]) => (inferred.has(period) ? { period, amount, deducido: true } : { period, amount })).sort((a, b) => a.period.localeCompare(b.period)),
    deudas: sortedDebts(open),
  };
};

/**
 * Recorre los meses de un establecimiento (en orden) y devuelve, para cada uno, lo que pagó de
 * deudas anteriores y lo que quedó debiendo al cerrar, mes por mes (`bookDebtStep`).
 */
export const bookDebtChain = (months: BookDebtMonth[]): Array<{ period: ImePeriod; pagos: BookDebtPayment[]; deudas: ImeDebt[] }> => {
  let deudas: ImeDebt[] = [];
  return [...months].sort((a, b) => a.period.localeCompare(b.period)).map((m) => {
    const step = bookDebtStep(deudas, m);
    deudas = step.deudas;
    return { period: m.period, ...step };
  });
};

/**
 * Lo que la UNGET dejó escrito al regularizar un mes del libro, revisando sus T6: qué deudas de
 * meses anteriores se pagaron ese mes y cuánto quedó debiendo de la venta del propio mes. Reemplaza
 * lo que se leía de MESES REGULARIZADOS y DEUDA.
 */
export interface ImeBookRegularization {
  pagos: ImeDebt[];
  deuda: number;
  nota: string;
}

/** Un mes del libro regularizado por la UNGET: paga lo que dice y suma lo que quedó debiendo. */
export const regularizedStep = (start: ImeDebt[], period: ImePeriod, reg: ImeBookRegularization): { pagos: BookDebtPayment[]; deudas: ImeDebt[] } => {
  const open = openDebts(start, period);
  const pagos: BookDebtPayment[] = [];
  for (const p of [...reg.pagos].sort((a, b) => a.period.localeCompare(b.period))) {
    const owed = open.get(p.period) ?? 0;
    const amount = round2(Math.min(owed, p.amount || 0));
    if (amount <= 0.004) continue;
    const left = round2(owed - amount);
    if (left > 0.004) open.set(p.period, left);
    else open.delete(p.period);
    pagos.push({ period: p.period, amount });
  }
  if (reg.deuda > 0.004) open.set(period, round2(reg.deuda));
  return { pagos, deudas: sortedDebts(open) };
};

/** Lo que se debía al empezar el mes (solo meses anteriores, del más antiguo al más reciente). */
const openDebts = (start: ImeDebt[], period: ImePeriod) =>
  new Map<ImePeriod, number>(
    [...start].filter((d) => d.period < period && d.amount > 0.004).sort((a, b) => a.period.localeCompare(b.period)).map((d) => [d.period, round2(d.amount)]),
  );

const sortedDebts = (open: Map<ImePeriod, number>): ImeDebt[] =>
  [...open].map(([period, amount]) => ({ period, amount })).sort((a, b) => a.period.localeCompare(b.period));
