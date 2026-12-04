/**
 * Revisión de guías (2026-10-28, pedido del usuario): lo que el almacén de la UNGET envió a cada
 * establecimiento en un mes frente a lo que el establecimiento ingresó en su ICI, **por
 * producto**, como la hoja CONTROL del Excel con macros «REVISAR_GUIAS» del usuario, que
 * reemplaza y cuyas cifras da. Los lotes de cada producto se guardan para verlos en el detalle
 * (primero se comparó por producto y lote y el usuario no reconocía sus cifras).
 *
 * - **Lo enviado** sale del SISMED del almacén: cada salida vigente (`TMOVIM.MOVCODITIP='S'`,
 *   `MOVSITUA='1'`) con su detalle por producto y lote (`TMOVIMDET`), en el mes de su fecha de
 *   registro (`MOVFECHREG`). La guía es `MOVNUMEDCO` y el destino `ALMCODIDST`. Las salidas a
 *   otro almacén (AEM, almacén logístico) no se revisan: no tienen ICI.
 * - **Lo ingresado** sale del TFORMDET del SISMED donde se importa el ICI de cada
 *   establecimiento: `INGRE + REINGRE` del mes, por producto y lote (como el Excel: «Total
 *   ingreso»). Un establecimiento con farmacias recibe del almacén en su F01: `06519` se
 *   compara con el ICI de `06519F01` (las demás farmacias reciben de la F01, no del almacén).
 *
 * Comprobado con septiembre 2026 del ALM. ANEXO BELLAVISTA: las 2 486 líneas del reporte de
 * guías de salida del Excel y los 34 establecimientos de su hoja CONTROL dan lo mismo. Reglas y
 * casos en docs/REVISION_GUIAS.md.
 */
import { dbfField, dbfRecords, type DbfTable } from "./dbfFile";
import { formatNumber } from "./numberFormat";

export type GuideState = "short" | "notReceived" | "extra" | "notSent" | "complete";

/** Orden de gravedad: primero lo que el establecimiento dejó de ingresar. */
export const GUIDE_STATES: GuideState[] = ["short", "notReceived", "extra", "notSent", "complete"];

/**
 * Orden en pantalla (columnas, indicadores y filtros): lo completo, lo que falta ingresar
 * (una parte o todo) y lo que entró sin estar en las guías (de más o sin guía).
 */
export const GUIDE_STATE_ORDER: GuideState[] = ["complete", "short", "notReceived", "extra", "notSent"];

/**
 * Nombres de los estados. El 2026-10-29 el usuario pidió hacerlos más entendibles: «Falta»
 * pasó a «Incompleto» (ingresó una parte; «No ingresó» es nada) y «No se dio salida» a «Sin
 * guía» (lo ingresó a mano, sin guía del almacén). «Sobra» se quedó: es como él lo dice.
 */
export const GUIDE_STATE_LABEL: Record<GuideState, string> = {
  complete: "Completo",
  short: "Incompleto",
  notReceived: "No ingresó",
  extra: "Sobra",
  notSent: "Sin guía",
};

/** Qué quiere decir cada estado, en una línea. */
export const GUIDE_STATE_HINT: Record<GuideState, string> = {
  complete: "Ingresó lo mismo que salió del almacén",
  short: "Ingresó menos de lo que salió del almacén",
  notReceived: "Salió del almacén y no lo ingresó",
  extra: "Ingresó más de lo que salió: además de la guía, un ingreso manual",
  notSent: "Lo ingresó sin guía del almacén: un ingreso manual",
};

/** Una línea de una guía de salida del almacén. */
export interface GuideLine {
  /** Fecha de registro, `AAAA-MM-DD`. */
  date: string;
  /** Mes, `AAAAMM` (como `ANNOMES` del TFORMDET). */
  month: string;
  guide: string;
  destination: string;
  concept: string;
  product: string;
  lot: string;
  quantity: number;
  /**
   * Referencia de la guía (`MOVREFE` de TMOVIM): el pedido o ICI con que se atendió. Va en el
   * reporte de guías, como el del Toolkit de escritorio. Una copia guardada antes no la trae.
   */
  reference?: string;
  /** Valor de la línea en soles (`MOVTOTAL` de TMOVIMDET), para el total de cada guía. */
  total?: number;
}

export interface WarehouseData {
  /** Código del almacén que emite las guías (el origen más frecuente de sus salidas). */
  code: string;
  lines: GuideLine[];
  /** Meses con guías, del más reciente al más antiguo. */
  months: string[];
  /**
   * Qué se leyó además de las guías (2026-11-06): la referencia (`MOVREFE`) y el valor
   * (`MOVTOTAL`), si los DBF los traen. Falta en lo leído antes de ese día (una copia guardada):
   * la ventana del establecimiento pide volver a leer el almacén.
   */
  details?: { reference: boolean; total: boolean };
}

export interface IciData {
  /** Meses del TFORMDET, del más reciente al más antiguo. */
  months: string[];
  /** Códigos con ICI en cada mes (aunque no hayan ingresado nada). */
  codes: Map<string, Set<string>>;
  /** Ingreso + reingreso por mes, código y producto|lote (solo lo distinto de cero). */
  received: Map<string, Map<string, Map<string, number>>>;
  /**
   * Cada lote del ICI del último mes (`STOCK_MONTHS`), con sus movimientos y su saldo, para el
   * Excel de stock (2026-12-01, pedido del usuario); otro mes se lee al descargar. Falta en lo
   * leído antes de ese día (una copia guardada) o si el TFORMDET no trae `STOCK_FIN`.
   */
  stock?: Map<string, StockLot[]>;
  /**
   * Recetas de cada farmacia en cada mes, por `mes|CODIGO_PRE` (`TFORMATO`), para la fila «Nro.
   * Recetas» del ICI en PDF (2026-12-01). Falta si el SISMED del ICI no trae TFORMATO.DBF o en lo
   * leído antes de ese día.
   */
  prescriptions?: Map<string, IciPrescriptions>;
}

/**
 * Recetas del mes por columna de consumo del ICI (los campos del TFORMDET), sumadas de todos
 * los tipos de suministro de TFORMATO. No son recetas médicas distintas sino dispensaciones
 * (docs/ICI_SISMED.md §3.1). Defensa nacional (`REC_DN`) el SISMED nunca la calcula.
 */
export type IciPrescriptions = Partial<Record<"VENTA" | "SIS" | "INTERSAN" | "EXO" | "SOAT" | "CREDHOSP" | "OTR_CONV", number>>;

const PRESCRIPTION_FIELDS: ReadonlyArray<[string, keyof IciPrescriptions]> = [
  ["REC_VTAS", "VENTA"],
  ["REC_SIS", "SIS"],
  ["REC_INTS", "INTERSAN"],
  ["REC_EXO", "EXO"],
  ["REC_SOAT", "SOAT"],
  ["REC_CREHOS", "CREDHOSP"],
  ["REC_OTRCON", "OTR_CONV"],
];

/** Descripción y unidad de consumo de un producto, como las muestra el ICI del SISMED. */
export interface IciProduct {
  /** «ACICLOVIR - 200 mg» (`MEDNOM` y `MEDCNC`). */
  description: string;
  /** Unidad de consumo (`MEDFF`): «TABLET», «INYECT»… El ICI del SISMED muestra las cuatro primeras letras. */
  unit: string;
}

/** Un lote con saldo al cierre del mes en una farmacia, tal como lo declara su ICI (TFORMDET). */
export interface StockLot {
  /** `CODIGO_PRE`: la farmacia (`06502F02`) o el establecimiento. */
  pharmacy: string;
  product: string;
  lot: string;
  /** Vencimiento (`FEC_EXP`), `AAAA-MM-DD`, o vacío. */
  expiry: string;
  /** Registro sanitario (`MEDREGSAN`). */
  regSan: string;
  /** Tipo de suministro (`TIPSUM2` o `TIPSUM`). */
  supply: string;
  /** Fuente de financiamiento (`FFINAN`). */
  funding: string;
  /** Precio (`PRECIO`). */
  price: number;
  /** Saldo final disponible (`STOCK_FIN`). */
  stock: number;
  /**
   * Los movimientos del mes por campo del TFORMDET (`ICI_MOVES`), solo los distintos de cero:
   * saldo anterior, ingresos, reingresos, cada salida, total… Para ver por dónde entró y salió
   * cada lote (pedido del usuario del 2026-12-01). Falta en una copia guardada antes de ese día.
   */
  moves?: Record<string, number>;
}

/**
 * Columnas del ICI que se leen de cada lote (TFORMDET), en el orden y con los nombres del ICI
 * del SISMED (`docs/ICI_SISMED.md`). `always`: van siempre en el Excel; las demás (que el Excel
 * del SISMED no muestra), solo si algún lote las tiene.
 */
export const ICI_MOVES: ReadonlyArray<{ field: string; label: string; always?: boolean }> = [
  { field: "SALDO", label: "Saldo mes anterior", always: true },
  { field: "INGRE", label: "Ingresos", always: true },
  { field: "REINGRE", label: "Reingresos", always: true },
  { field: "ING_REGULA", label: "Ingreso regula." },
  { field: "VENTA", label: "Ventas", always: true },
  { field: "SIS", label: "S.I.S.", always: true },
  { field: "INTERSAN", label: "Interv. sanit.", always: true },
  { field: "FAC_PERD", label: "F. pérdida", always: true },
  { field: "DEFNAC", label: "Defensa nacional", always: true },
  { field: "EXO", label: "Exoneración", always: true },
  { field: "SOAT", label: "SOAT", always: true },
  { field: "CREDHOSP", label: "Crédito hosp.", always: true },
  { field: "OTR_CONV", label: "Otros conv.", always: true },
  { field: "DEVOL", label: "Devolución", always: true },
  { field: "VENCIDO", label: "Vencidos", always: true },
  { field: "MERMA", label: "Merma", always: true },
  { field: "DISTRI", label: "Distribución" },
  { field: "TRANSF", label: "Transferencias" },
  { field: "VENTAINST", label: "Venta inst." },
  { field: "ESSALUD", label: "EsSalud" },
  { field: "DEV_VEN", label: "Dev. vencidos" },
  { field: "DEV_MERMA", label: "Dev. merma" },
  { field: "OTRAS_SAL", label: "Otras sal.", always: true },
  { field: "SAL_REGULA", label: "Regula.", always: true },
  { field: "SAL_CONINS", label: "Cons. ins.", always: true },
  { field: "TOTAL", label: "Salidas (total)", always: true },
];

export interface Place {
  name: string;
  /** `ALMTIPO` de MALMACEN: P puesto, C centro, H hospital, A/S/L almacenes, V virtual. */
  type: string;
}

/** Un lote de un producto: lo que salió y lo que ingresó con ese número de lote. */
export interface ReviewLot {
  lot: string;
  sent: number;
  received: number;
}

/** Un producto en un establecimiento: lo enviado y lo ingresado sumando todos sus lotes. */
export interface ReviewRow {
  product: string;
  sent: number;
  received: number;
  state: GuideState;
  /** Lotes enviados o ingresados, ordenados por número de lote. */
  lots: ReviewLot[];
  /** Guías del mes con este producto. */
  guides: string[];
  /** Última guía de un mes anterior con este producto al mismo establecimiento. */
  previous: { date: string; guide: string } | null;
}

export interface ReviewSite {
  /** Código al que el almacén envía (`ALMCODIDST`). */
  destination: string;
  /** Código del ICI con que se compara (`06519` o `06519F01`); null si no tiene ICI en el mes. */
  iciCode: string | null;
  guides: string[];
  rows: ReviewRow[];
  counts: Record<GuideState, number>;
  /** Productos con algo distinto de «Completo». */
  differences: number;
  /** Productos que salieron del almacén en el mes («Salida med» del Excel). */
  sentProducts: number;
  /** Productos que el establecimiento ingresó en el mes («Ingreso med» del Excel). */
  receivedProducts: number;
}

export const lineKey = (product: string, lot: string) => `${product}|${lot}`;
const splitKey = (key: string) => {
  const at = key.indexOf("|");
  return { product: key.slice(0, at), lot: key.slice(at + 1) };
};

const text = (value: unknown) => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
/** Redondeo para comparar cantidades sin arrastrar decimales de punto flotante. */
const qty = (value: number) => Math.round(value * 1000) / 1000;
const byMonthDesc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

/** Un código de almacén o subalmacén del SISMED (030A04, 030S05…): no tiene ICI propio. */
export const looksLikeWarehouse = (code: string) => /^\d{3}[AS]\d/i.test(code);

/** Guías de salida vigentes del almacén, con su detalle por producto y lote. */
/**
 * Stock actual del almacén por producto (`MSTKALMDE.DBF`: el saldo de cada lote, `STKSALDODE`),
 * sumado como el «Stock General» del Toolkit de escritorio (`stock_report_manager.py`). Para la
 * atención de esenciales de Disponibilidad (2026-12-04).
 */
export const readWarehouseStock = (mstkalmde: DbfTable): Map<string, number> => {
  const out = new Map<string, number>();
  const saldo = ["STKSALDODE", "STKSALDO", "STKSAL"].find((n) => dbfField(mstkalmde, n));
  if (!saldo || !dbfField(mstkalmde, "MEDCOD")) return out;
  for (const r of dbfRecords(mstkalmde, ["MEDCOD", saldo as "STKSALDODE"])) {
    const code = text(r.MEDCOD).trim().padStart(5, "0");
    const qty = num(r[saldo as "STKSALDODE"]);
    if (code && qty) out.set(code, (out.get(code) ?? 0) + qty);
  }
  return out;
};

export const readWarehouse = (tmovim: DbfTable, tmovimdet: DbfTable): WarehouseData => {
  const headers = new Map<string, { origin: string; destination: string; guide: string; concept: string; date: string; reference: string }>();
  const origins = new Map<string, number>();
  // El mes es el de la fecha de registro; si una salida no la tiene, el de su fecha de emisión.
  const names: Array<"MOVNUMERO" | "ALMCODIORG" | "ALMCODIDST" | "MOVNUMEDCO" | "CCTCODIGO" | "MOVFECHREG" | "MOVFECHEMI" | "MOVREFE"> =
    ["MOVNUMERO", "ALMCODIORG", "ALMCODIDST", "MOVNUMEDCO", "CCTCODIGO", "MOVFECHREG"];
  if (dbfField(tmovim, "MOVFECHEMI")) names.push("MOVFECHEMI");
  if (dbfField(tmovim, "MOVREFE")) names.push("MOVREFE");
  for (const r of dbfRecords(tmovim, names, (t) => t("MOVCODITIP") === "S" && t("MOVSITUA") === "1")) {
    const date = text(r.MOVFECHREG) || text(r.MOVFECHEMI);
    if (!date) continue;
    const origin = text(r.ALMCODIORG);
    origins.set(origin, (origins.get(origin) ?? 0) + 1);
    headers.set(text(r.MOVNUMERO), { origin, destination: text(r.ALMCODIDST), guide: text(r.MOVNUMEDCO), concept: text(r.CCTCODIGO), date, reference: text(r.MOVREFE) });
  }
  const code = [...origins.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  const lines: GuideLine[] = [];
  const detail: Array<"MOVNUMERO" | "MEDCOD" | "MEDLOTE" | "MOVCANTID" | "MOVTOTAL"> = ["MOVNUMERO", "MEDCOD", "MEDLOTE", "MOVCANTID"];
  const withTotal = Boolean(dbfField(tmovimdet, "MOVTOTAL"));
  if (withTotal) detail.push("MOVTOTAL");
  for (const r of dbfRecords(tmovimdet, detail, (t) => t("MOVCODITIP") === "S")) {
    const header = headers.get(text(r.MOVNUMERO));
    if (!header || header.destination === header.origin) continue;
    lines.push({
      date: header.date,
      month: header.date.slice(0, 4) + header.date.slice(5, 7),
      guide: header.guide,
      destination: header.destination,
      concept: header.concept,
      product: text(r.MEDCOD),
      lot: text(r.MEDLOTE),
      quantity: num(r.MOVCANTID),
      ...(header.reference ? { reference: header.reference } : {}),
      ...(withTotal ? { total: num(r.MOVTOTAL) } : {}),
    });
  }
  return {
    code,
    lines,
    months: [...new Set(lines.map((l) => l.month))].sort(byMonthDesc),
    details: { reference: Boolean(dbfField(tmovim, "MOVREFE")), total: withTotal },
  };
};

/** Una guía de salida con sus líneas sumadas: el «Reporte de Guías» del Toolkit sin detallar. */
export interface GuideSummary {
  guide: string;
  date: string;
  reference: string;
  /** Productos distintos y líneas (producto y lote) de la guía. */
  products: number;
  lines: number;
  /** Valor de la guía en soles (`MOVTOTAL` sumado); `null` si lo leído no lo trae. */
  total: number | null;
}

/**
 * De qué es una guía según su referencia (`MOVREFE`), que el almacén escribe a mano: la misma
 * regla que el Toolkit de escritorio (`reference_group` de `toolskit/ici_excel.py`). Reconoce la
 * palabra mal escrita («ESTRAGIA : REGULARIZACION», «ESTRATEJIA») e «INTERVENCIÓN»; si dice
 * estrategia y SISMED, va a estrategia.
 */
export const REFERENCE_GROUPS = ["SISMED", "ESTRATEGIA", "TRANSFERENCIAS"] as const;
export const OTHER_REFERENCES = "OTRAS REFERENCIAS";
export type ReferenceGroup = (typeof REFERENCE_GROUPS)[number] | typeof OTHER_REFERENCES;

/** Coincidencia entre dos palabras como `difflib.SequenceMatcher.ratio` de Python (2·M / total). */
export const similarity = (a: string, b: string): number => {
  const matched = (x: string, y: string): number => {
    let best = 0, bi = 0, bj = 0;
    for (let i = 0; i < x.length; i++) {
      for (let j = 0; j < y.length; j++) {
        let k = 0;
        while (i + k < x.length && j + k < y.length && x[i + k] === y[j + k]) k++;
        if (k > best) { best = k; bi = i; bj = j; }
      }
    }
    return best ? best + matched(x.slice(0, bi), y.slice(0, bj)) + matched(x.slice(bi + best), y.slice(bj + best)) : 0;
  };
  return a.length + b.length ? (2 * matched(a, b)) / (a.length + b.length) : 0;
};

export const referenceGroup = (reference: string): ReferenceGroup => {
  const plain = reference.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const words = plain.match(/[A-Z]+/g) ?? [];
  const looks = (word: string, target: string) => similarity(word, target) >= 0.75;
  if (words.some((w) => w.startsWith("ESTRA") || w.startsWith("INTERV") || looks(w, "ESTRATEGIA"))) return "ESTRATEGIA";
  if (plain.includes("SISMED") || words.some((w) => looks(w, "SISMED"))) return "SISMED";
  if (words.some((w) => w.startsWith("TRANSF") || looks(w, "TRANSFERENCIA"))) return "TRANSFERENCIAS";
  return OTHER_REFERENCES;
};

/** Las guías de unas líneas, cada una con su fecha, referencia, productos y valor. */
export const guideSummaries = (lines: GuideLine[]): GuideSummary[] => {
  const byGuide = new Map<string, { first: GuideLine; products: Set<string>; lines: number; total: number | null }>();
  for (const line of lines) {
    const key = `${line.guide}|${line.date}`;
    let entry = byGuide.get(key);
    if (!entry) {
      entry = { first: line, products: new Set(), lines: 0, total: 0 };
      byGuide.set(key, entry);
    }
    entry.products.add(line.product);
    entry.lines += 1;
    entry.total = entry.total === null || line.total === undefined ? null : entry.total + line.total;
  }
  return [...byGuide.values()].map(({ first, products, lines: count, total }) => ({
    guide: first.guide,
    date: first.date,
    reference: first.reference ?? "",
    products: products.size,
    lines: count,
    total: total === null ? null : Math.round(total * 100) / 100,
  }));
};

/**
 * Qué hay en un TMOVIM: sirve para explicar por qué una carpeta no tiene guías de salida (la del
 * SISMED del ICI, o una copia vacía fuera de DATOS) en vez de solo decir que no las tiene.
 */
export const movementSummary = (tmovim: DbfTable) => {
  const summary = { total: 0, entries: 0, exits: 0, activeExits: 0, undated: 0, dateType: dbfField(tmovim, "MOVFECHREG")?.type ?? "", first: "", last: "" };
  for (const r of dbfRecords(tmovim, ["MOVCODITIP", "MOVSITUA", "MOVFECHREG"] as const)) {
    summary.total++;
    const type = text(r.MOVCODITIP);
    const date = text(r.MOVFECHREG);
    if (type === "E") summary.entries++;
    if (type === "S") {
      summary.exits++;
      if (text(r.MOVSITUA) === "1") {
        summary.activeExits++;
        if (!date) summary.undated++;
      }
    }
    if (date && (!summary.first || date < summary.first)) summary.first = date;
    if (date && date > summary.last) summary.last = date;
  }
  return summary;
};

/**
 * Por qué las salidas de un TMOVIM no encuentran su detalle en el TMOVIMDET: cuántos registros
 * trae (y cuántos están borrados), cuántos son de salidas y cuántos tienen el número de una
 * salida vigente, con un número de ejemplo de cada archivo para compararlos.
 */
export const detailSummary = (tmovim: DbfTable, tmovimdet: DbfTable) => {
  const numbers = new Set<string>();
  let sampleHeader = "";
  for (const r of dbfRecords(tmovim, ["MOVNUMERO"] as const, (t) => t("MOVCODITIP") === "S" && t("MOVSITUA") === "1")) {
    const number = text(r.MOVNUMERO);
    numbers.add(number);
    if (!sampleHeader) sampleHeader = number;
  }
  const summary = { records: tmovimdet.recordCount, live: 0, exits: 0, matched: 0, sampleHeader, sampleDetail: "" };
  for (const r of dbfRecords(tmovimdet, ["MOVCODITIP", "MOVNUMERO"] as const)) {
    summary.live++;
    if (text(r.MOVCODITIP) !== "S") continue;
    summary.exits++;
    const number = text(r.MOVNUMERO);
    if (!summary.sampleDetail) summary.sampleDetail = number;
    if (numbers.has(number)) summary.matched++;
  }
  return summary;
};

/**
 * Meses del ICI que se guardan lote por lote al leer el SISMED, para el Excel de stock: el último
 * (el que se revisa casi siempre), así sale aunque la carpeta no responda. Otro mes se lee del
 * TFORMDET al descargar (`loadIciStock`): con todas sus columnas, un año de una UNGET (~16 000
 * lotes por mes) pesaría unos 100 MB en la copia de este equipo. El Excel trae siempre solo el
 * mes elegido (pedido del usuario del 2026-12-01).
 */
export const STOCK_MONTHS = 1;

/** «AAAA-MM-DD» de un vencimiento: fecha del DBF, o texto «dd/mm/aaaa». */
const isoDate = (value: unknown) => {
  const raw = text(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : raw;
};

/**
 * Cada lote del ICI de los meses pedidos, con sus movimientos y su saldo y los campos que el
 * TFORMDET traiga. Van también los que quedaron en cero en el mes (tuvieron movimiento); no los
 * que no tienen nada.
 */
export const readStock = (tformdet: DbfTable, months: Set<string>): Map<string, StockLot[]> => {
  const stock = new Map<string, StockLot[]>();
  if (!months.size || !dbfField(tformdet, "STOCK_FIN")) return stock;
  const has = (name: string) => Boolean(dbfField(tformdet, name));
  const supply = ["TIPSUM2", "TIPSUM"].find(has);
  const moveFields = ICI_MOVES.map((m) => m.field).filter(has);
  const optional = ["FEC_EXP", "MEDREGSAN", "FFINAN", "PRECIO", ...(supply ? [supply] : []), ...moveFields].filter(has);
  const names = ["CODIGO_PRE", "ANNOMES", "CODIGO_MED", "MEDLOTE", "STOCK_FIN", ...optional];
  for (const r of dbfRecords(tformdet, names, (read) => months.has(read("ANNOMES")))) {
    const quantity = num(r.STOCK_FIN);
    const month = text(r.ANNOMES);
    const moves: Record<string, number> = {};
    for (const field of moveFields) {
      const value = num(r[field]);
      if (value) moves[field] = value;
    }
    if (!quantity && !Object.keys(moves).length) continue;
    if (!stock.has(month)) stock.set(month, []);
    stock.get(month)!.push({
      pharmacy: text(r.CODIGO_PRE),
      product: text(r.CODIGO_MED),
      lot: text(r.MEDLOTE),
      expiry: isoDate(r.FEC_EXP),
      regSan: text(r.MEDREGSAN),
      supply: supply ? text(r[supply]) : "",
      funding: text(r.FFINAN),
      price: num(r.PRECIO),
      stock: quantity,
      moves,
    });
  }
  return stock;
};

/** Recetas por `mes|CODIGO_PRE` de TFORMATO (una fila por farmacia, mes y tipo de suministro). */
export const readPrescriptions = (tformato: DbfTable): Map<string, IciPrescriptions> => {
  const prescriptions = new Map<string, IciPrescriptions>();
  const fields = PRESCRIPTION_FIELDS.filter(([field]) => dbfField(tformato, field));
  if (!fields.length || !dbfField(tformato, "CODIGO_PRE") || !dbfField(tformato, "ANNOMES")) return prescriptions;
  for (const r of dbfRecords(tformato, ["CODIGO_PRE", "ANNOMES", ...fields.map(([field]) => field)])) {
    const key = `${text(r.ANNOMES)}|${text(r.CODIGO_PRE)}`;
    const counts = prescriptions.get(key) ?? {};
    for (const [field, column] of fields) {
      const value = num(r[field]);
      if (value) counts[column] = (counts[column] ?? 0) + value;
    }
    prescriptions.set(key, counts);
  }
  return prescriptions;
};

/** Ingreso + reingreso de cada establecimiento por mes, producto y lote, del TFORMDET (y las recetas de TFORMATO, si está). */
export const readIci = (tformdet: DbfTable, tformato?: DbfTable | null): IciData => {
  const codes = new Map<string, Set<string>>();
  const received = new Map<string, Map<string, Map<string, number>>>();
  for (const r of dbfRecords(tformdet, ["CODIGO_PRE", "ANNOMES", "CODIGO_MED", "MEDLOTE", "INGRE", "REINGRE"] as const)) {
    const month = text(r.ANNOMES);
    const code = text(r.CODIGO_PRE);
    if (!month || !code) continue;
    if (!codes.has(month)) codes.set(month, new Set());
    codes.get(month)!.add(code);
    const q = num(r.INGRE) + num(r.REINGRE);
    if (!q) continue;
    if (!received.has(month)) received.set(month, new Map());
    const site = received.get(month)!;
    if (!site.has(code)) site.set(code, new Map());
    const key = lineKey(text(r.CODIGO_MED), text(r.MEDLOTE));
    site.get(code)!.set(key, (site.get(code)!.get(key) ?? 0) + q);
  }
  const months = [...codes.keys()].sort(byMonthDesc);
  const ici: IciData = { months, codes, received, stock: readStock(tformdet, new Set(months.slice(0, STOCK_MONTHS))) };
  if (tformato) ici.prescriptions = readPrescriptions(tformato);
  return ici;
};

/**
 * A qué destino del almacén pertenece el saldo de una farmacia. Una farmacia o puesto que el
 * almacén atiende aparte (`06563F02` con sus propias guías) es de su propia fila; las demás
 * (la F01 y las farmacias de un hospital) son del establecimiento (`06502` o `06502F01`). Así
 * el stock de todos no cuenta dos veces el mismo lote.
 */
export const stockOwner = (pharmacy: string, destinations: Set<string>): string | null => {
  if (pharmacy.length > 5 && !/F01$/i.test(pharmacy) && destinations.has(pharmacy)) return pharmacy;
  const ipress = pharmacy.slice(0, 5);
  if (destinations.has(ipress)) return ipress;
  if (destinations.has(`${ipress}F01`)) return `${ipress}F01`;
  return destinations.has(pharmacy) ? pharmacy : null;
};

/**
 * Lotes con saldo de un destino en el mes, con la regla de `stockOwner`; `null` si no tiene ICI
 * del mes (no se sabe su stock). `destinations`: todos los destinos revisados en el mes.
 */
export const siteStock = (lots: StockLot[], site: Pick<ReviewSite, "destination" | "iciCode">, destinations: Set<string>): StockLot[] | null =>
  site.iciCode ? lots.filter((l) => stockOwner(l.pharmacy, destinations) === site.destination) : null;

/**
 * Las farmacias (`CODIGO_PRE` con ICI en el mes) de un destino, con la regla de `stockOwner`: un
 * PDF del ICI por cada una (2026-12-01, pedido del usuario: «un PDF por farmacia»). Vacío si el
 * destino no tiene ICI del mes.
 */
export const sitePharmacies = (codes: Iterable<string>, site: Pick<ReviewSite, "destination" | "iciCode">, destinations: Set<string>): string[] =>
  site.iciCode ? [...codes].filter((code) => stockOwner(code, destinations) === site.destination).sort() : [];

/**
 * Recetas de una farmacia en un mes. TFORMATO puede traer el código con otra forma que el
 * TFORMDET (`06504` o `06504F01` para el mismo establecimiento con una sola farmacia): se prueba
 * el código y su otra forma.
 */
export const prescriptionsFor = (prescriptions: Map<string, IciPrescriptions> | undefined, month: string, code: string): IciPrescriptions | undefined => {
  if (!prescriptions) return undefined;
  const variants = [code, code.length === 5 ? `${code}F01` : /F01$/i.test(code) ? code.slice(0, 5) : ""].filter(Boolean);
  for (const variant of variants) {
    const found = prescriptions.get(`${month}|${variant}`);
    if (found) return found;
  }
  return undefined;
};

/** Saldo de un destino en el mes, por producto: la suma de sus lotes y farmacias. */
export const stockByProduct = (lots: StockLot[]) => {
  const totals = new Map<string, number>();
  for (const l of lots) totals.set(l.product, (totals.get(l.product) ?? 0) + l.stock);
  return [...totals].map(([product, stock]) => ({ product, stock: Math.round(stock * 1000) / 1000 })).filter((r) => r.stock !== 0);
};

/** Nombre de cada producto, como lo muestra el ICI: «ACICLOVIR - 200 mg - TABLET». */
export const readProducts = (mproducto: DbfTable): Map<string, string> => {
  const names = new Map<string, string>();
  for (const r of dbfRecords(mproducto, ["MEDCOD", "MEDNOM", "MEDCNC", "MEDFF", "MEDPRES"] as const)) {
    const parts = [r.MEDNOM, r.MEDCNC, r.MEDFF, r.MEDPRES].map(text).filter(Boolean);
    names.set(text(r.MEDCOD), parts.join(" - "));
  }
  return names;
};

/** Descripción («ACICLOVIR - 200 mg») y unidad de consumo de cada producto, para el ICI en PDF. */
export const readCatalog = (mproducto: DbfTable): Map<string, IciProduct> => {
  const catalog = new Map<string, IciProduct>();
  const fields = (["MEDNOM", "MEDCNC", "MEDFF"] as const).filter((f) => dbfField(mproducto, f));
  for (const r of dbfRecords(mproducto, ["MEDCOD", ...fields])) {
    catalog.set(text(r.MEDCOD), { description: [r.MEDNOM, r.MEDCNC].map(text).filter(Boolean).join(" - "), unit: text(r.MEDFF) });
  }
  return catalog;
};

/**
 * Nombre de cada concepto de movimiento (`MTIPOCONP`: `TIPCCTCO` → `TIPCCTDSC`, como lo lee el
 * Toolkit de escritorio), para decir en palabras el concepto de cada guía (2026-12-01, pedido del
 * usuario: «necesito saber en texto cuál es ese concepto y no solo el número»).
 */
export const readConcepts = (mtipoconp: DbfTable): Map<string, string> => {
  const concepts = new Map<string, string>();
  if (!dbfField(mtipoconp, "TIPCCTCO") || !dbfField(mtipoconp, "TIPCCTDSC")) return concepts;
  for (const r of dbfRecords(mtipoconp, ["TIPCCTCO", "TIPCCTDSC"] as const)) {
    const code = text(r.TIPCCTCO);
    const name = text(r.TIPCCTDSC);
    if (code && name) concepts.set(code, name);
  }
  return concepts;
};

/**
 * Los conceptos que se conocen sin MTIPOCONP (docs/ICI_SISMED.md §3.2), para cuando se suben los
 * archivos sin él. Con MTIPOCONP manda el nombre del SISMED.
 */
const KNOWN_CONCEPTS: Record<string, string> = {
  "04": "DISTRIBUCION",
  "05": "RIESGO DE VENCIMIENTO",
  "06": "DETERIORO",
  "07": "DEVOLUCION POR SOBRESTOCK",
  "21": "AJUSTE DE INVENTARIO",
  "22": "DEVOLUCION POR PACIENTE",
  "33": "CONSUMO INSTITUCIONAL",
  "35": "DEVOLUCION DE VENCIDO",
  "36": "R.S. CANCELADO O VENCIDO",
};

/** «04 - DISTRIBUCION»: el código del concepto con su nombre (o solo el código, si no se conoce). */
export const conceptLabel = (code: string, concepts?: Map<string, string>) => {
  const name = concepts?.get(code) || KNOWN_CONCEPTS[code];
  return code && name ? `${code} - ${name}` : code;
};

/**
 * Nombre de una farmacia (`06524F01`, `06502F03`) para el Excel y el ICI en PDF (2026-12-01: salía
 * vacío). `nameOf` busca un código en el registro de Establecimientos y en el MALMACEN de los dos
 * SISMED. Si la farmacia no figura, el nombre de su establecimiento; desde la F02, con su código
 * («P.S. Barranca - F02»).
 */
export const pharmacyLabel = (code: string, nameOf: (code: string) => string | undefined) => {
  const own = nameOf(code);
  if (own) return own;
  const base = nameOf(code.slice(0, 5)) || "";
  if (!base || code.length <= 5 || /F01$/i.test(code)) return base;
  return `${base} - ${code.slice(5).toUpperCase()}`;
};

/** Nombre y tipo de cada almacén o establecimiento del catálogo del SISMED. */
export const readPlaces = (malmacen: DbfTable): Map<string, Place> => {
  const places = new Map<string, Place>();
  for (const r of dbfRecords(malmacen, ["ALMCOD", "ALMDES", "ALMTIPO"] as const)) {
    places.set(text(r.ALMCOD), { name: text(r.ALMDES), type: text(r.ALMTIPO).toUpperCase() });
  }
  return places;
};

/** Meses que se pueden revisar: los que están en los dos SISMED, del más reciente al más antiguo. */
export const reviewMonths = (warehouse: WarehouseData, ici: IciData) => {
  const inIci = new Set(ici.months);
  return warehouse.months.filter((m) => inIci.has(m));
};

/** El estado de un producto (o de un lote) según lo que salió y lo que ingresó. */
export const guideStateOf = (sent: number, received: number): GuideState => {
  if (sent && !received) return "notReceived";
  if (received && !sent) return "notSent";
  if (sent === received) return "complete";
  return received > sent ? "extra" : "short";
};

const emptyCounts = (): Record<GuideState, number> => ({ short: 0, notReceived: 0, extra: 0, notSent: 0, complete: 0 });

/**
 * Compara lo enviado y lo ingresado en el mes, por establecimiento y producto (sumando sus
 * lotes). Solo entran los destinos de las guías del mes que no son almacenes (`isWarehouse`).
 */
export const reviewGuides = (
  warehouse: WarehouseData,
  ici: IciData,
  month: string,
  isWarehouse: (code: string) => boolean = looksLikeWarehouse,
): ReviewSite[] => {
  type Sent = { lots: Map<string, number>; guides: Set<string> };
  const sent = new Map<string, Map<string, Sent>>();
  const previous = new Map<string, { date: string; guide: string }>();
  const guidesOf = new Map<string, Set<string>>();
  for (const line of warehouse.lines) {
    if (isWarehouse(line.destination)) continue;
    if (line.month < month) {
      const id = `${line.destination}#${line.product}`;
      const last = previous.get(id);
      if (!last || last.date < line.date || (last.date === line.date && last.guide < line.guide)) previous.set(id, { date: line.date, guide: line.guide });
      continue;
    }
    if (line.month !== month) continue;
    if (!sent.has(line.destination)) sent.set(line.destination, new Map());
    const site = sent.get(line.destination)!;
    const entry = site.get(line.product) ?? { lots: new Map<string, number>(), guides: new Set<string>() };
    entry.lots.set(line.lot, (entry.lots.get(line.lot) ?? 0) + line.quantity);
    entry.guides.add(line.guide);
    site.set(line.product, entry);
    if (!guidesOf.has(line.destination)) guidesOf.set(line.destination, new Set());
    guidesOf.get(line.destination)!.add(line.guide);
  }

  const codes = ici.codes.get(month) ?? new Set<string>();
  const receivedByCode = ici.received.get(month) ?? new Map<string, Map<string, number>>();
  return [...sent.entries()].map(([destination, items]) => {
    const iciCode = codes.has(destination) ? destination : codes.has(`${destination}F01`) ? `${destination}F01` : null;
    // Lo ingresado, por producto y lote.
    const received = new Map<string, Map<string, number>>();
    if (iciCode) {
      (receivedByCode.get(iciCode) ?? new Map<string, number>()).forEach((quantity, key) => {
        const { product, lot } = splitKey(key);
        if (!received.has(product)) received.set(product, new Map());
        received.get(product)!.set(lot, quantity);
      });
    }
    const products = [...new Set([...items.keys(), ...received.keys()])].sort();
    const counts = emptyCounts();
    let sentProducts = 0;
    let receivedProducts = 0;
    const rows = products.map((product): ReviewRow => {
      const out = items.get(product)?.lots ?? new Map<string, number>();
      const got = received.get(product) ?? new Map<string, number>();
      const lots = [...new Set([...out.keys(), ...got.keys()])].sort().map((lot) => ({ lot, sent: qty(out.get(lot) ?? 0), received: qty(got.get(lot) ?? 0) }));
      const s = qty(lots.reduce((sum, l) => sum + l.sent, 0));
      const r = qty(lots.reduce((sum, l) => sum + l.received, 0));
      if (s) sentProducts++;
      if (r) receivedProducts++;
      const state = guideStateOf(s, r);
      counts[state]++;
      return { product, sent: s, received: r, state, lots, guides: [...(items.get(product)?.guides ?? [])].sort(), previous: previous.get(`${destination}#${product}`) ?? null };
    });
    return {
      destination,
      iciCode,
      guides: [...(guidesOf.get(destination) ?? [])].sort(),
      rows,
      counts,
      differences: rows.length - counts.complete,
      sentProducts,
      receivedProducts,
    };
  });
};

const list = (items: string[]) => items.join(", ").replace(/, ([^,]*)$/, " y $1");
const amount = (value: number) => formatNumber(value, 3);
const dayText = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Qué pasó con un producto, en palabras (el detalle del producto; 2026-10-29, el usuario no
 * entendía el detalle solo con las cifras). `month` va en minúsculas: «setiembre 2026».
 */
export const explainRow = (row: ReviewRow, month: string): string => {
  const guides = row.guides.length === 1 ? `la guía ${row.guides[0]}` : `las guías ${list(row.guides)}`;
  const sent = `${row.sent === 1 ? "Salió" : "Salieron"} ${amount(row.sent)} del almacén por ${guides}`;
  const lots = (items: ReviewLot[]) => {
    const names = items.map((l) => l.lot || "sin lote");
    return names.length === 1 ? `el lote ${names[0]}` : `los lotes ${list(names)}`;
  };
  const missing = qty(row.sent - row.received);
  const extra = qty(row.received - row.sent);
  switch (row.state) {
    case "complete": {
      const mismatched = row.lots.filter((l) => qty(l.sent - l.received) !== 0);
      return `${sent} y el establecimiento ingresó lo mismo.${mismatched.length ? ` Pero no con los mismos lotes: revise ${lots(mismatched)}.` : ""}`;
    }
    case "short":
      return `${sent} y el establecimiento solo ingresó ${amount(row.received)}: ${missing === 1 ? "falta" : "faltan"} ${amount(missing)} por ingresar.`;
    case "notReceived":
      return `${sent} y el establecimiento no lo ingresó en su ICI de ${month}.`;
    case "extra": {
      const manual = row.lots.filter((l) => !l.sent && l.received);
      return `${sent} y el establecimiento ingresó ${amount(row.received)}: ${amount(extra)} de más, que no vienen en las guías de ${month} (ingreso manual).${manual.length ? ` Sin guía: ${lots(manual)}.` : ""}`;
    }
    case "notSent": {
      const before = row.previous ? ` La última guía con este producto fue la ${row.previous.guide} del ${dayText(row.previous.date)}.` : " No hay guías anteriores del almacén con este producto.";
      return `El almacén no le dio salida en ${month}, pero el establecimiento ingresó ${amount(row.received)} (ingreso manual).${before}`;
    }
  }
};
