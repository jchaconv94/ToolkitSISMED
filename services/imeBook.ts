/**
 * Lectura del historial del IME guardado en el libro INFOSISMED v4.1 (hojas ocultas DATOS_IME,
 * DATOS_T6, DATOS_ABASTECIMIENTO, DATOS BIENES Y SERVICIOS y PORCONCEPTO DE SIS-INTERVENSION).
 * Se usa para importar el historial a la web; la importación se puede repetir (el usuario sube
 * noviembre y diciembre de 2026 después). Reglas en docs/IME_FARMACIA.md.
 *
 * Cada fila del libro se identifica con un texto: código + MES + año (`06515NOVIEMBRE2026`), y las
 * filas de detalle (T6, guías…) con un número de orden al final (`06515NOVIEMBRE20261`).
 */
import * as XLSX from "xlsx";
import { parseSheetNumber } from "./numberFormat";
import type { ImeBalances, ImeDeposit, ImeExpense, ImeFund, ImeGuide, ImePeriod } from "./imeCalc";
import { periodOf, round2 } from "./imeCalc";
import { bookDebtChain, type BookDebtPayment } from "./imeBookDebts";

export interface ImeRecipes {
  demanda: number;
  sis: number;
  interv: number;
  exoneraciones: number;
  donaciones: number;
}

export interface ImeBookMonth {
  site: string;
  period: ImePeriod;
  boletas: { serie: string; del: number; al: number; demanda: number; anuladas: number; externas: number };
  /** Lo depositado (la «venta» del libro). */
  venta: number;
  exoneracion90: number;
  exoneracion10: number;
  emitidas: ImeRecipes;
  dispensadas: ImeRecipes;
  consumoSis: number;
  consumoInterv: number;
  /** Saldos con que cerró el mes, tal como los guardó el libro. */
  balances: ImeBalances;
  /** Texto de la regularización («Se depositó S/.3178 de OCTUBRE y se regularizó: …»). */
  regularizacion: string;
  /** Deudas de meses anteriores que se pagaron este mes, leídas de la regularización. */
  pagos: BookDebtPayment[];
  noVenta: boolean;
  noDeposito: boolean;
  depositos: ImeDeposit[];
  guias: ImeGuide[];
  gastos: ImeExpense[];
  fondos: ImeFund[];
}

export interface ImeBookSite {
  code: string;
  name: string;
  microred: string;
}

export interface ImeBook {
  months: ImeBookMonth[];
  sites: ImeBookSite[];
  /** Filas de detalle cuyo mes no tiene IME guardado (no se importan). */
  orphans: number;
}

export const IME_BOOK_SHEETS = {
  ime: "DATOS_IME",
  t6: "DATOS_T6",
  guides: "DATOS_ABASTECIMIENTO",
  expenses: "DATOS BIENES Y SERVICIOS",
  funds: "PORCONCEPTO DE SIS-INTERVENSION",
  sites: "ESTABLECIMIENTOS",
} as const;

const BOOK_MONTHS = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SETIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];
const MONTH_INDEX: Record<string, number> = Object.fromEntries(BOOK_MONTHS.map((name, i) => [name, i + 1]));
MONTH_INDEX.SEPTIEMBRE = 9;
const KEY = new RegExp(`^(.+?)(${Object.keys(MONTH_INDEX).join("|")})(\\d{4})(\\d*)$`);

/** `06515NOVIEMBRE20261` → { site: "06515", period: "2026-11", line: 1 }. */
export const parseBookKey = (value: unknown): { site: string; period: ImePeriod; line: number } | null => {
  const match = KEY.exec(String(value ?? "").trim().toUpperCase());
  if (!match) return null;
  return { site: match[1], period: periodOf(Number(match[3]), MONTH_INDEX[match[2]]), line: Number(match[4] || 0) };
};

const totalOf = (debts: Array<{ amount: number }>) => debts.reduce((sum, d) => sum + d.amount, 0);
const text = (value: unknown) => (value === null || value === undefined ? "" : String(value).trim());
const amount = (value: unknown) => round2(parseSheetNumber(value));
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Fecha de una celda del libro como «2026-10-05». El libro las guarda de muchas formas: número de
 * serie de Excel, «05/10/2026», «05/10/26»; lo que no es una fecha («16/11 - 20/11», «varias»)
 * se deja como texto.
 */
export const bookDate = (value: unknown): string => {
  if (typeof value === "number" && value > 20000 && value < 80000) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000);
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }
  // «10/0872023»: el 7 en lugar de la barra (Mayús + 7 en el teclado en español).
  const raw = text(value).replace(/^(\d{1,2}\/\d{2})7(\d{4})$/, "$1/$2");
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(raw);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) return `${year}-${pad(month)}-${pad(day)}`;
  }
  return raw;
};

/** Número de documento: el libro guarda algunos como número (260015482) y otros como texto («0001992»). */
const docNumber = (value: unknown) => (typeof value === "number" ? String(Math.round(value)) : text(value));

const rowsOf = (book: XLSX.WorkBook, name: string): unknown[][] => {
  const sheet = book.Sheets[name];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null }).slice(1);
};

const recipes = (row: unknown[], from: number): ImeRecipes => ({
  demanda: amount(row[from]),
  sis: amount(row[from + 1]),
  interv: amount(row[from + 2]),
  exoneraciones: amount(row[from + 3]),
  donaciones: amount(row[from + 4]),
});

const NO_VENTA = "NO VENTA";
const NO_DEPOSITO = "NO DEPOSITO";

/** Lee el historial del IME de un libro INFOSISMED. Lanza un error si el archivo no lo trae. */
export const readImeBook = (data: ArrayBuffer | Uint8Array): ImeBook => {
  const book = XLSX.read(data, { type: "array", dense: true, sheets: Object.values(IME_BOOK_SHEETS) });
  if (!book.Sheets[IME_BOOK_SHEETS.ime]) {
    throw new Error("El archivo no trae la hoja DATOS_IME: no es un libro INFOSISMED con el IME.");
  }

  const months = new Map<string, ImeBookMonth>();
  for (const row of rowsOf(book, IME_BOOK_SHEETS.ime)) {
    const key = parseBookKey(row[0]);
    if (!key || key.line) continue;
    const del = amount(row[2]);
    const al = amount(row[3]);
    months.set(`${key.site}|${key.period}`, {
      site: key.site,
      period: key.period,
      boletas: { serie: docNumber(row[1]), del, al, demanda: amount(row[5]), anuladas: amount(row[6]), externas: amount(row[7]) },
      venta: amount(row[4]),
      exoneracion90: amount(row[8]),
      exoneracion10: amount(row[10]),
      emitidas: recipes(row, 12),
      dispensadas: recipes(row, 17),
      consumoSis: amount(row[22]),
      consumoInterv: amount(row[24]),
      balances: {
        saldo90: amount(row[9]),
        saldo10: amount(row[11]),
        reembolsoSis: amount(row[23]),
        reembolsoInterv: amount(row[25]),
        // Por ahora, lo que faltó depositar de la venta de este mes (DEUDA); al final se suman
        // las de meses anteriores que siguen sin pagar (`bookDebtChain`).
        deudas: amount(row[27]) > 0 ? [{ period: key.period, amount: amount(row[27]) }] : [],
      },
      regularizacion: text(row[26]),
      pagos: [],
      noVenta: false,
      noDeposito: false,
      depositos: [],
      guias: [],
      gastos: [],
      fondos: [],
    });
  }

  let orphans = 0;
  const detail = (name: string, add: (month: ImeBookMonth, row: unknown[], line: number) => void) => {
    const lines: { month: ImeBookMonth; row: unknown[]; line: number }[] = [];
    for (const row of rowsOf(book, name)) {
      const key = parseBookKey(row[0]);
      if (!key) continue;
      const month = months.get(`${key.site}|${key.period}`);
      if (!month) {
        orphans += 1;
        continue;
      }
      lines.push({ month, row, line: key.line });
    }
    // El libro inserta arriba lo último registrado: se ordena por el número de línea.
    lines.sort((a, b) => a.line - b.line).forEach(({ month, row, line }) => add(month, row, line));
  };

  detail(IME_BOOK_SHEETS.t6, (month, row) => {
    const flag = text(row[1]).toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (flag === NO_VENTA) month.noVenta = true;
    else if (flag === NO_DEPOSITO) month.noDeposito = true;
    const importe = amount(row[3]);
    if ((flag === NO_VENTA || flag === NO_DEPOSITO) && !importe) return;
    month.depositos.push({ fecha: bookDate(row[1]), numero: docNumber(row[2]), importe });
  });
  detail(IME_BOOK_SHEETS.guides, (month, row) => {
    month.guias.push({ fecha: bookDate(row[1]), numero: docNumber(row[2]), importe: amount(row[3]) });
  });
  detail(IME_BOOK_SHEETS.expenses, (month, row) => {
    month.gastos.push({ fecha: bookDate(row[1]), partida: text(row[2]), detalle: text(row[3]), documento: text(row[4]), importe: amount(row[5]) });
  });
  detail(IME_BOOK_SHEETS.funds, (month, row) => {
    month.fondos.push({ fecha: bookDate(row[1]), documento: text(row[2]), sis: amount(row[3]), interv: amount(row[4]) });
  });

  const sites = rowsOf(book, IME_BOOK_SHEETS.sites)
    .map((row) => ({ code: text(row[0]), name: text(row[1]), microred: text(row[2]) }))
    .filter((site) => site.code);

  const sorted = [...months.values()].sort((a, b) => a.site.localeCompare(b.site) || a.period.localeCompare(b.period));
  // Deudas acumuladas: la DEUDA de cada mes menos lo que MESES REGULARIZADOS dice que se pagó después.
  const bySite = new Map<string, ImeBookMonth[]>();
  for (const month of sorted) bySite.set(month.site, [...(bySite.get(month.site) ?? []), month]);
  for (const siteMonths of bySite.values()) {
    const chain = bookDebtChain(siteMonths.map((m) => ({ period: m.period, deuda: totalOf(m.balances.deudas), regularizacion: m.regularizacion, depositado: m.venta })));
    siteMonths.forEach((m, i) => {
      m.pagos = chain[i].pagos;
      m.balances.deudas = chain[i].deudas;
    });
  }
  return { months: sorted, sites, orphans };
};
