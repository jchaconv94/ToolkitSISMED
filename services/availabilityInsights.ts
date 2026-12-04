import { StockStatus } from "../types";
import { averageConsumption, sumSeries, type AvailabilityItem, type Lot, type WarehouseItem } from "./availabilityReport";

/**
 * Reportes de análisis del módulo Disponibilidad (2026-10-07), calculados en el navegador a
 * partir de los mismos ítems del cálculo de disponibilidad (una fila por establecimiento y
 * producto). Nada se guarda.
 *
 * - Riesgo de vencimiento por lote (FEFO): los lotes se consumen del que vence primero al
 *   último, al ritmo del CPA; lo que no alcanza a usarse antes de su fecha está en riesgo.
 * - Consumos irregulares: picos (un mes con 3 veces o más el promedio de los demás) y
 *   variabilidad XYZ por el coeficiente de variación.
 * - Clasificación ABC (valor consumido) cruzada con XYZ.
 * - Sobrestock inmovilizado: unidades por encima de lo que se usa en el límite de sobrestock
 *   (6 meses), valorizadas a su precio.
 * - Redistribución sugerida: de quien tiene excedente a quien está desabastecido o en substock.
 * - Dónde falta: por producto, en cuántos establecimientos falta y quién podría cubrirlo.
 * - Almacén: cuánto de la necesidad de los establecimientos cubre el stock del almacén.
 */

const DAY_MS = 86400000;
const MONTH_DAYS = 30.4375;

/** Meses (con decimales) que faltan para una fecha. Negativo si ya pasó. */
export const monthsUntil = (date: Date, today: Date): number => (date.getTime() - today.getTime()) / (MONTH_DAYS * DAY_MS);

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/* ------------------------------------------------------------ Riesgo de vencimiento */

export type ExpiryBucket = "EXPIRED" | "M3" | "M6" | "M12" | "LATER";
export const EXPIRY_BUCKETS: ExpiryBucket[] = ["EXPIRED", "M3", "M6", "M12", "LATER"];
export const EXPIRY_BUCKET_LABEL: Record<ExpiryBucket, string> = {
  EXPIRED: "Vencido",
  M3: "0 a 3 meses",
  M6: "3 a 6 meses",
  M12: "6 a 12 meses",
  LATER: "Más de 12 meses",
};

export const expiryBucketOf = (months: number): ExpiryBucket =>
  months <= 0 ? "EXPIRED" : months <= 3 ? "M3" : months <= 6 ? "M6" : months <= 12 ? "M12" : "LATER";

export interface LotRiskRow {
  item: AvailabilityItem;
  lot: Lot;
  /** Meses hasta el vencimiento del lote (0 si ya venció). */
  monthsToExpiry: number;
  /** Unidades del lote que se alcanzan a usar antes de que venza. */
  usable: number;
  /** Unidades que vencerían sin usarse. */
  atRisk: number;
  value: number;
  bucket: ExpiryBucket;
}

/**
 * Lotes de un ítem en riesgo, consumiéndolos del que vence primero al último (FEFO). Cada lote
 * solo puede usarse hasta su fecha: CPA × meses hasta vencer, menos lo que ya se usó de los
 * lotes anteriores en ese tiempo.
 */
export const lotRiskOf = (item: AvailabilityItem, today: Date): LotRiskRow[] => lotExpiryOf(item, today).filter((r) => r.atRisk > 0);

/**
 * Todos los lotes con saldo y fecha de un ítem, con la misma cuenta FEFO; los que se alcanzan a
 * usar quedan con `atRisk` 0. Para «Vence hasta» de Vencimientos, que lista todo lo que vence
 * hasta un mes y no solo lo que está en riesgo (pedido del usuario del 2026-12-04).
 */
export const lotExpiryOf = (item: AvailabilityItem, today: Date): LotRiskRow[] => {
  const lots = item.lots.filter((l) => l.expiry && l.balance > 0).slice().sort((a, b) => a.expiry!.getTime() - b.expiry!.getTime());
  const out: LotRiskRow[] = [];
  let consumed = 0;
  for (const lot of lots) {
    const m = monthsUntil(lot.expiry!, today);
    const capacity = Math.max(0, item.cpa * Math.max(0, m) - consumed);
    const usable = Math.min(lot.balance, capacity);
    consumed += usable;
    const atRisk = Math.max(0, Math.round(lot.balance - usable));
    out.push({ item, lot, monthsToExpiry: Math.max(0, m), usable: Math.round(usable), atRisk, value: atRisk * (item.price || 0), bucket: expiryBucketOf(m) });
  }
  return out;
};

const monthKeyOf = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;

/** ¿El lote vence hasta el último día de ese mes (`YYYYMM`)? Los ya vencidos también. */
export const expiresBy = (row: Pick<LotRiskRow, "lot">, month: string): boolean => expiresByDate(row.lot.expiry, month);

/** ¿Esa fecha cae hasta el último día de ese mes (`YYYYMM`)? Sin fecha, no. */
export const expiresByDate = (date: Date | null | undefined, month: string): boolean => !!date && monthKeyOf(date) <= month;

/**
 * Dónde está un lote, para las listas por lote de Vencimientos y Sobrestock (pedido del usuario del
 * 2026-12-04: «debe salir por farmacia… especificar en el nombre qué farmacia es… en los puestos
 * comunales pon directo el nombre del puesto comunal»). Un puesto comunal (o una farmacia
 * evaluada aparte) va con su nombre directo; una farmacia del hospital, con el suyo; la F01 de un
 * hospital, con «· farmacia principal» si su nombre es el del establecimiento. Si todos los lotes
 * son de una sola farmacia, basta el nombre del establecimiento.
 */
export const lotPlace = (args: {
  /** Código de la unidad: la IPRESS, o la farmacia si se evalúa aparte. */
  code: string;
  ipressCode: string;
  /** Nombre de la unidad (el del puesto, si es un puesto). */
  unitName: string;
  establishmentName: string;
  lots: Array<Pick<Lot, "site">>;
  site?: string;
  nameOf: (code: string) => string | undefined;
  isSeparate: (code: string) => boolean;
}): string => {
  const { code, ipressCode, unitName, establishmentName: est, lots, site, nameOf, isSeparate } = args;
  if (code !== ipressCode) return unitName;
  const sites = new Set(lots.map((l) => l.site ?? code));
  if (!site || sites.size <= 1) return est;
  const name = nameOf(site);
  if (isSeparate(site)) return name ?? `${est} · ${site.slice(5)}`;
  if (/F01$/i.test(site)) {
    const hospital = [...sites].some((x) => x !== site && !isSeparate(x));
    return name && name !== est ? name : hospital ? `${est} · farmacia principal` : est;
  }
  return name ?? `${est} · ${site.slice(5)}`;
};

export interface LotRiskReport {
  rows: LotRiskRow[];
  value: number;
  units: number;
  byBucket: Record<ExpiryBucket, { value: number; lots: number }>;
  /** Valor en riesgo dentro de 12 meses (lo que todavía se puede mover). */
  urgentValue: number;
  urgentLots: number;
  /** Lotes de productos que no se consumen en el periodo (CPA 0): todo su saldo está en riesgo. */
  noUseLots: number;
  noUseValue: number;
  /** De esos, los que tampoco tuvieron otras salidas (devoluciones, distribución…): no se mueven nada (punto F). */
  stillLots: number;
  stillValue: number;
}

/** ¿Tuvo alguna salida que no es consumo en el periodo? (punto F) */
export const hasOutflows = (item: Pick<AvailabilityItem, "outflows">): boolean =>
  Object.values(item.outflows ?? {}).some((series) => series.some((v) => v > 0));

/** Sin consumo y sin ninguna otra salida: el stock no se mueve (punto F). */
export const isStill = (item: AvailabilityItem): boolean => item.cpa <= 0 && !hasOutflows(item);

export const lotRiskReport = (items: AvailabilityItem[], today: Date): LotRiskReport => {
  const rows = items.flatMap((it) => lotRiskOf(it, today)).sort((a, b) => b.value - a.value || a.monthsToExpiry - b.monthsToExpiry);
  const byBucket = Object.fromEntries(EXPIRY_BUCKETS.map((b) => [b, { value: 0, lots: 0 }])) as LotRiskReport["byBucket"];
  let urgentValue = 0, urgentLots = 0, noUseLots = 0, noUseValue = 0, stillLots = 0, stillValue = 0;
  for (const r of rows) {
    byBucket[r.bucket].value += r.value;
    byBucket[r.bucket].lots++;
    if (r.bucket !== "LATER") { urgentValue += r.value; urgentLots++; }
    if (r.item.cpa <= 0) { noUseLots++; noUseValue += r.value; }
    if (isStill(r.item)) { stillLots++; stillValue += r.value; }
  }
  return { rows, value: sum(rows.map((r) => r.value)), units: sum(rows.map((r) => r.atRisk)), byBucket, urgentValue, urgentLots, noUseLots, noUseValue, stillLots, stillValue };
};

/* ------------------------------------------------------------ Consumo: picos y XYZ */

export type Xyz = "X" | "Y" | "Z";

/** Coeficiente de variación del consumo mensual (desviación ÷ promedio). */
export const variationOf = (consumption: number[]): number => {
  const n = consumption.length;
  if (!n) return 0;
  const mean = sum(consumption) / n;
  if (mean <= 0) return 0;
  const sd = Math.sqrt(sum(consumption.map((v) => (v - mean) ** 2)) / n);
  return sd / mean;
};

/**
 * Consumo desde el primer mes con consumo: un producto que se empezó a usar hace tres meses
 * no es «irregular» por los meses previos en cero, cuando aún no se usaba.
 */
export const fromFirstUse = (consumption: number[]): number[] => {
  const first = consumption.findIndex((v) => v > 0);
  return first < 0 ? [] : consumption.slice(first);
};

export const xyzOf = (cv: number, hasUse = true): Xyz => (!hasUse ? "Z" : cv < 0.5 ? "X" : cv <= 1 ? "Y" : "Z");

export const XYZ_LABEL: Record<Xyz, string> = { X: "Estable", Y: "Variable", Z: "Irregular" };

export interface PeakRow {
  item: AvailabilityItem;
  /** Índice del mes del pico. */
  peakIndex: number;
  peak: number;
  /** Promedio de los demás meses. */
  othersAverage: number;
  /** Cuántas veces el pico supera el promedio de los demás meses. */
  ratio: number;
  cv: number;
  xyz: Xyz;
  /** Valor del consumo del mes del pico. */
  value: number;
}

export const PEAK_MIN_UNITS = 20;
export const PEAK_MIN_RATIO = 3;
export const PEAK_MIN_MONTHS = 3;

/**
 * Pico de consumo: un mes con 3 veces o más el promedio de los **otros meses con consumo**,
 * 20 unidades o más y al menos 3 meses con consumo. Los meses en cero no bajan el promedio
 * (así un producto que se usa 30, 30, 30 desde junio no es un pico), y si el máximo se repite
 * no hay pico: es el consumo habitual.
 */
export const peakOf = (item: AvailabilityItem): PeakRow | null => {
  const c = item.consumption;
  if (c.length < 2) return null;
  const withUse = c.filter((v) => v > 0).length;
  if (withUse < PEAK_MIN_MONTHS) return null;
  let peakIndex = 0;
  c.forEach((v, i) => { if (v > c[peakIndex]) peakIndex = i; });
  const peak = c[peakIndex];
  const others = c.filter((v, i) => i !== peakIndex && v > 0);
  if (!others.length) return null;
  const othersAverage = sum(others) / others.length;
  const ratio = peak / othersAverage;
  if (peak < PEAK_MIN_UNITS || ratio < PEAK_MIN_RATIO) return null;
  const cv = variationOf(fromFirstUse(c));
  return { item, peakIndex, peak, othersAverage, ratio, cv, xyz: xyzOf(cv), value: peak * (item.price || 0) };
};

export interface ClassifiedItem {
  item: AvailabilityItem;
  cv: number;
  xyz: Xyz;
  /** Meses con consumo en el periodo. */
  monthsWithUse: number;
}

export interface ConsumptionReport {
  peaks: PeakRow[];
  /** Cada ítem con consumo y su tipo X/Y/Z. */
  classified: ClassifiedItem[];
  xyz: Record<Xyz, number>;
  /** Picos por mes, para ver si se concentran en un mes. */
  peaksByMonth: number[];
}

export const consumptionReport = (items: AvailabilityItem[]): ConsumptionReport => {
  const xyz: Record<Xyz, number> = { X: 0, Y: 0, Z: 0 };
  const peaks: PeakRow[] = [];
  const classified: ClassifiedItem[] = [];
  const months = items[0]?.consumption.length ?? 0;
  const peaksByMonth = Array(months).fill(0);
  for (const it of items) {
    if (!it.consumption.some((v) => v > 0)) continue;
    const cv = variationOf(fromFirstUse(it.consumption));
    const cls = xyzOf(cv);
    xyz[cls]++;
    classified.push({ item: it, cv, xyz: cls, monthsWithUse: it.consumption.filter((v) => v > 0).length });
    const p = peakOf(it);
    if (p) { peaks.push(p); peaksByMonth[p.peakIndex]++; }
  }
  peaks.sort((a, b) => b.value - a.value || b.ratio - a.ratio);
  classified.sort((a, b) => b.cv - a.cv);
  return { peaks, classified, xyz, peaksByMonth };
};

/* ------------------------------------------------------------ ABC × XYZ */

export type Abc = "A" | "B" | "C";

export interface AbcProduct {
  medCode: string;
  description: string;
  /** Valor consumido en el periodo, en soles. */
  value: number;
  units: number;
  /** Consumo mensual sumado de todos los establecimientos. */
  consumption: number[];
  share: number;
  cumulative: number;
  abc: Abc;
  cv: number;
  xyz: Xyz;
  establishments: number;
}

/** ABC por valor consumido (A hasta el 80 % acumulado, B hasta el 95 %), sumando todos los establecimientos. */
export const abcXyzReport = (items: AvailabilityItem[]) => {
  const byMed = new Map<string, AbcProduct>();
  for (const it of items) {
    const units = sum(it.consumption);
    let p = byMed.get(it.medCode);
    if (!p) {
      p = { medCode: it.medCode, description: it.description, value: 0, units: 0, consumption: Array(it.consumption.length).fill(0), share: 0, cumulative: 0, abc: "C", cv: 0, xyz: "Z", establishments: 0 };
      byMed.set(it.medCode, p);
    }
    p.value += units * (it.price || 0);
    p.units += units;
    p.establishments++;
    it.consumption.forEach((v, i) => { p!.consumption[i] = (p!.consumption[i] || 0) + v; });
  }
  const products = [...byMed.values()].filter((p) => p.units > 0).sort((a, b) => b.value - a.value);
  const total = sum(products.map((p) => p.value));
  let acc = 0;
  const counts: Record<Abc, { products: number; value: number }> = { A: { products: 0, value: 0 }, B: { products: 0, value: 0 }, C: { products: 0, value: 0 } };
  const matrix: Record<string, number> = {};
  for (const p of products) {
    p.share = total ? p.value / total : 0;
    // La clase se decide por el acumulado antes de sumar el producto: el que cruza el 80 % sigue siendo A.
    p.abc = acc < 0.8 ? "A" : acc < 0.95 ? "B" : "C";
    acc += p.share;
    p.cumulative = acc;
    p.cv = variationOf(fromFirstUse(p.consumption));
    p.xyz = xyzOf(p.cv, p.units > 0);
    counts[p.abc].products++;
    counts[p.abc].value += p.value;
    matrix[`${p.abc}${p.xyz}`] = (matrix[`${p.abc}${p.xyz}`] || 0) + 1;
  }
  return { products, total, counts, matrix };
};

/* ------------------------------------------------------------ Sobrestock inmovilizado */

export interface OverstockRow {
  item: AvailabilityItem;
  /** Unidades que necesita para el límite de sobrestock (CPA × meses). */
  needed: number;
  /** Unidades de más. */
  excess: number;
  value: number;
}

/** Sobrestock: lo que supera CPA × límite (6 meses) es excedente; su valor es dinero inmovilizado. */
export const overstockReport = (items: AvailabilityItem[], sobreMin: number) => {
  const rows: OverstockRow[] = [];
  for (const it of items) {
    if (it.status !== StockStatus.SOBRESTOCK) continue;
    const needed = it.cpa * sobreMin;
    const excess = Math.floor(it.stock - needed);
    if (excess <= 0) continue;
    rows.push({ item: it, needed: Math.ceil(needed), excess, value: excess * (it.price || 0) });
  }
  rows.sort((a, b) => b.value - a.value);
  const byEstablishment = new Map<string, { code: string; name: string; microred: string; value: number; items: number }>();
  for (const r of rows) {
    const e = byEstablishment.get(r.item.code) || { code: r.item.code, name: r.item.name, microred: r.item.microred, value: 0, items: 0 };
    e.value += r.value;
    e.items++;
    byEstablishment.set(r.item.code, e);
  }
  return {
    rows,
    value: sum(rows.map((r) => r.value)),
    units: sum(rows.map((r) => r.excess)),
    establishments: [...byEstablishment.values()].sort((a, b) => b.value - a.value),
  };
};

/**
 * Parte del sobrestock que ya cuenta como «vence sin usarse en 12 meses» (punto D de la
 * auditoría): las mismas unidades son excedente y se van a vencer. Por producto y
 * establecimiento, lo menor entre el excedente y lo que vence en 12 meses, a su precio. Así el
 * Resumen no suma dos veces el mismo dinero.
 */
export const overstockAtRisk = (overRows: OverstockRow[], riskRows: LotRiskRow[]) => {
  const risky = new Map<string, number>();
  for (const r of riskRows) {
    if (r.bucket === "LATER") continue;
    const key = `${r.item.ipressCode}|${r.item.medCode}`;
    risky.set(key, (risky.get(key) || 0) + r.atRisk);
  }
  let units = 0, value = 0;
  for (const o of overRows) {
    const both = Math.min(o.excess, risky.get(`${o.item.ipressCode}|${o.item.medCode}`) || 0);
    units += both;
    value += both * (o.item.price || 0);
  }
  return { units, value };
};

/* ------------------------------------------------------------ Redistribución */

/* ------------------------------------------------------------ Plan de redistribución */

/** Un producto del almacén con la forma de un ítem, para que entregue en el plan. */
const warehouseAsItem = (w: WarehouseItem): AvailabilityItem => ({
  red: "", microred: "", code: w.code, ipressCode: w.code, name: w.name || w.code, category: "",
  medCode: w.medCode, description: w.description, form: "", price: w.price, medtip: "", medpet: "", medest: "",
  consumption: [], stock: w.stock, cpa: 0, months: Infinity, status: StockStatus.SIN_ROTACION,
  nearestExpiry: w.lots.find((l) => l.expiry)?.expiry ?? null, lots: w.lots, monthsToExpiry: null, expiryRisk: false,
});

export type PlanSourceKind = "internal" | "donor" | "warehouse";

/** Quien puede entregar un producto y cuánto tiene para dar (su «saldo» en el plan). */
export interface PlanPool {
  key: string;
  kind: PlanSourceKind;
  item: AvailabilityItem;
  medCode: string;
  capacity: number;
}

export interface PlanSource {
  pool: string;
  qty: number;
}

/** Una necesidad (establecimiento o puesto × producto) y de dónde sale cada parte. */
export interface PlanRow {
  key: string;
  to: AvailabilityItem;
  /** Lo que le falta para llegar al límite de substock (CPA × meses). */
  need: number;
  /** ¿Es un puesto comunal? Solo recibe de su F01. */
  site: boolean;
  sources: PlanSource[];
}

export interface RedistributionPlan {
  rows: PlanRow[];
  pools: Record<string, PlanPool>;
}

/**
 * Plan de redistribución (punto C de la auditoría, aprobado el 2026-10-07): una fila por cada
 * necesidad, con todas sus fuentes, para que nada se abastezca dos veces. Sugerencia inicial,
 * en este orden (opción A del usuario):
 * 1. Puesto comunal: de su F01, que se queda con el límite de substock de lo que dispensa.
 * 2. Establecimiento: del excedente de otros en sobrestock (lo que pasa del límite de
 *    sobrestock), primero de la misma microred.
 * 3. Lo que falte, del almacén.
 * Cada fuente tiene un saldo que no se puede pasar; el usuario corrige las cantidades después.
 */
export const redistributionPlan = (opts: {
  items: AvailabilityItem[];
  pharmacyItems?: AvailabilityItem[];
  warehouse?: WarehouseItem[];
  subMax: number;
  sobreMin: number;
  isSeparate?: (code: string) => boolean;
}): RedistributionPlan => {
  const { items, pharmacyItems = [], warehouse = [], subMax, sobreMin, isSeparate = () => false } = opts;
  const pools: Record<string, PlanPool> = {};
  const left: Record<string, number> = {};
  const addPool = (pool: PlanPool) => { pools[pool.key] = pool; left[pool.key] = pool.capacity; };
  const donorsByMed = new Map<string, PlanPool[]>();
  for (const it of items) {
    if (it.status !== StockStatus.SOBRESTOCK) continue;
    const capacity = Math.floor(it.stock - it.cpa * sobreMin);
    if (capacity <= 0) continue;
    const pool: PlanPool = { key: `d|${it.code}|${it.medCode}`, kind: "donor", item: it, medCode: it.medCode, capacity };
    addPool(pool);
    donorsByMed.set(it.medCode, [...(donorsByMed.get(it.medCode) || []), pool]);
  }
  const storeByMed = new Map<string, PlanPool>();
  for (const w of warehouse) {
    if (w.stock <= 0) continue;
    const prev = storeByMed.get(w.medCode);
    if (prev && prev.capacity >= w.stock) continue; // un almacén por producto: el que más tiene
    const pool: PlanPool = { key: `w|${w.code}|${w.medCode}`, kind: "warehouse", item: warehouseAsItem(w), medCode: w.medCode, capacity: Math.floor(w.stock) };
    if (prev) delete pools[prev.key];
    addPool(pool);
    storeByMed.set(w.medCode, pool);
  }
  const mains = new Map<string, PlanPool>();
  for (const it of pharmacyItems) {
    if (!/F01$/i.test(it.code)) continue;
    const capacity = Math.floor(it.stock - it.cpa * subMax);
    if (capacity <= 0) continue;
    const pool: PlanPool = { key: `i|${it.code}|${it.medCode}`, kind: "internal", item: it, medCode: it.medCode, capacity };
    addPool(pool);
    mains.set(`${it.ipressCode}|${it.medCode}`, pool);
  }

  const inNeed = (i: AvailabilityItem) => (i.status === StockStatus.DESABASTECIDO || i.status === StockStatus.SUBSTOCK) && i.cpa > 0;
  const needs = [
    ...items.filter(inNeed).map((to) => ({ to, site: false })),
    ...pharmacyItems.filter((i) => isSeparate(i.code) && inNeed(i)).map((to) => ({ to, site: true })),
  ].sort((a, b) => Number(b.to.status === StockStatus.DESABASTECIDO) - Number(a.to.status === StockStatus.DESABASTECIDO) || a.to.months - b.to.months || b.to.cpa - a.to.cpa);

  const rows: PlanRow[] = [];
  const take = (pool: PlanPool, want: number, sources: PlanSource[]) => {
    const qty = Math.min(left[pool.key], want);
    if (qty <= 0) return 0;
    left[pool.key] -= qty;
    sources.push({ pool: pool.key, qty });
    return qty;
  };
  for (const { to, site } of needs) {
    const need = Math.ceil(to.cpa * subMax - to.stock);
    if (need <= 0) continue;
    let want = need;
    const sources: PlanSource[] = [];
    if (site) {
      const main = mains.get(`${to.ipressCode}|${to.medCode}`);
      if (main) want -= take(main, want, sources);
    } else {
      const donors = (donorsByMed.get(to.medCode) || [])
        .filter((d) => d.item.code !== to.code && left[d.key] > 0)
        .sort((a, b) => Number(b.item.microred === to.microred) - Number(a.item.microred === to.microred) || left[b.key] - left[a.key]);
      for (const d of donors) {
        if (want <= 0) break;
        want -= take(d, want, sources);
      }
      const store = storeByMed.get(to.medCode);
      if (store && want > 0) want -= take(store, want, sources);
      // El almacén se muestra aunque no haya hecho falta: así se le puede pasar una parte.
      if (store && !sources.some((x) => x.pool === store.key)) sources.push({ pool: store.key, qty: 0 });
    }
    rows.push({ key: `${to.code}|${to.medCode}`, to, need, site, sources });
  }
  return { rows, pools };
};

/** Lo que ya está asignado de cada fuente en el plan (sin las filas que no se distribuyen). */
export const planUsage = (rows: Array<{ sources: PlanSource[]; excluded?: boolean }>): Record<string, number> => {
  const used: Record<string, number> = {};
  for (const r of rows) {
    if (r.excluded) continue;
    for (const s of r.sources) used[s.pool] = (used[s.pool] || 0) + s.qty;
  }
  return used;
};

/* ------------------------------------------------------------ Faltan en un puesto */

export interface SiteGapRow {
  /** El puesto comunal desabastecido. */
  item: AvailabilityItem;
  /** El establecimiento con todas sus farmacias sumadas, que no figura como faltante. */
  establishment: AvailabilityItem;
  /** La F01 del establecimiento, si tiene el producto. */
  main: AvailabilityItem | null;
}

/**
 * Puestos comunales desabastecidos (con consumo) de un producto que su establecimiento, sumando
 * todas sus farmacias, no tiene desabastecido ni en substock: la cifra sumada esconde el
 * faltante del puesto (punto B de la auditoría). La disponibilidad oficial no cambia.
 */
export const siteGapReport = (items: AvailabilityItem[], pharmacyItems: AvailabilityItem[], isSeparate: (code: string) => boolean): SiteGapRow[] => {
  const byKey = new Map(items.map((i) => [`${i.code}|${i.medCode}`, i]));
  const mains = new Map(pharmacyItems.filter((i) => /F01$/i.test(i.code)).map((i) => [`${i.ipressCode}|${i.medCode}`, i]));
  const rows: SiteGapRow[] = [];
  for (const it of pharmacyItems) {
    if (!isSeparate(it.code) || it.status !== StockStatus.DESABASTECIDO || it.cpa <= 0) continue;
    const key = `${it.ipressCode}|${it.medCode}`;
    const establishment = byKey.get(key);
    if (!establishment || establishment.status === StockStatus.DESABASTECIDO || establishment.status === StockStatus.SUBSTOCK) continue;
    rows.push({ item: it, establishment, main: mains.get(key) ?? null });
  }
  rows.sort((a, b) => b.item.cpa * (b.item.price || 0) - a.item.cpa * (a.item.price || 0) || a.item.description.localeCompare(b.item.description, "es"));
  return rows;
};

/* ------------------------------------------------------------ Dónde falta (por producto) */

export interface ProductGap {
  medCode: string;
  description: string;
  establishments: number;
  desabastecido: number;
  substock: number;
  normostock: number;
  sobrestock: number;
  sinRotacion: number;
  /** Porcentaje de establecimientos donde está desabastecido o en substock. */
  gapPct: number;
  /** Establecimientos con excedente que podrían cubrir. */
  donors: number;
  warehouseStock: number;
  items: AvailabilityItem[];
}

export const productGapReport = (items: AvailabilityItem[], warehouse: WarehouseItem[] = []) => {
  const wh = new Map<string, number>();
  for (const w of warehouse) wh.set(w.medCode, (wh.get(w.medCode) || 0) + w.stock);
  const byMed = new Map<string, ProductGap>();
  for (const it of items) {
    let g = byMed.get(it.medCode);
    if (!g) {
      g = { medCode: it.medCode, description: it.description, establishments: 0, desabastecido: 0, substock: 0, normostock: 0, sobrestock: 0, sinRotacion: 0, gapPct: 0, donors: 0, warehouseStock: wh.get(it.medCode) || 0, items: [] };
      byMed.set(it.medCode, g);
    }
    g.establishments++;
    g.items.push(it);
    if (it.status === StockStatus.DESABASTECIDO) g.desabastecido++;
    else if (it.status === StockStatus.SUBSTOCK) g.substock++;
    else if (it.status === StockStatus.NORMOSTOCK) g.normostock++;
    else if (it.status === StockStatus.SOBRESTOCK) { g.sobrestock++; g.donors++; }
    else g.sinRotacion++;
  }
  const products = [...byMed.values()];
  for (const g of products) g.gapPct = g.establishments ? ((g.desabastecido + g.substock) / g.establishments) * 100 : 0;
  products.sort((a, b) => b.desabastecido - a.desabastecido || b.substock - a.substock || a.description.localeCompare(b.description, "es"));
  return products;
};

/* ------------------------------------------------------------ Almacén */

export interface WarehouseRow {
  item: WarehouseItem;
  value: number;
  nearestExpiry: Date | null;
  /** Establecimientos desabastecidos o en substock (con consumo) de ese producto. */
  inNeed: number;
  desabastecido: number;
  /** Unidades que necesitan para llegar al mínimo (CPA × límite de substock). */
  needUnits: number;
  /** Porcentaje de esa necesidad que cubre el almacén (tope 100). */
  coverage: number;
  /** Meses que alcanza el stock del almacén para el consumo de toda la red. */
  networkMonths: number;
}

export const warehouseReport = (warehouse: WarehouseItem[], items: AvailabilityItem[], subMax: number) => {
  const byMed = new Map<string, AvailabilityItem[]>();
  for (const it of items) {
    const list = byMed.get(it.medCode) || [];
    list.push(it);
    byMed.set(it.medCode, list);
  }
  const rows: WarehouseRow[] = warehouse.map((w) => {
    const list = byMed.get(w.medCode) || [];
    const needing = list.filter((i) => (i.status === StockStatus.DESABASTECIDO || i.status === StockStatus.SUBSTOCK) && i.cpa > 0);
    const needUnits = Math.ceil(sum(needing.map((i) => Math.max(0, i.cpa * subMax - i.stock))));
    const networkCpa = sum(list.map((i) => i.cpa));
    return {
      item: w,
      value: w.stock * (w.price || 0),
      nearestExpiry: w.lots.find((l) => l.expiry)?.expiry ?? null,
      inNeed: needing.length,
      desabastecido: needing.filter((i) => i.status === StockStatus.DESABASTECIDO).length,
      needUnits,
      coverage: needUnits > 0 ? Math.min(100, (w.stock / needUnits) * 100) : 0,
      networkMonths: networkCpa > 0 ? w.stock / networkCpa : Infinity,
    };
  });
  rows.sort((a, b) => b.inNeed - a.inNeed || b.value - a.value);
  return {
    rows,
    value: sum(rows.map((r) => r.value)),
    products: rows.length,
    canCover: rows.filter((r) => r.inNeed > 0).length,
    withoutDemand: rows.filter((r) => !byMed.has(r.item.medCode)).length,
  };
};

/* ------------------------------------------------------------ Farmacias y puestos comunales */

/** Qué es una farmacia de un establecimiento: F01 es la principal; las demás, según el registro. */
export const pharmacyKind = (code: string, type?: string): string | null => {
  if (!/F\d{2}$/i.test(code)) return null;
  if (/F01$/i.test(code)) return "Principal";
  if (type === "PUESTO_COMUNAL") return "Puesto comunal";
  if (type === "FARMACIA") return "Farmacia del hospital";
  return "Sin tipo";
};

/**
 * ¿Se evalúa por separado? Los puestos comunales sí (otro local, su propio stock); la F01 y
 * las farmacias del hospital no (se suman). Una F02+ sin tipo en el registro se trata como
 * puesto comunal, para no esconder un riesgo (decisión del usuario, 2026-10-07).
 */
export const isSeparateSite = (code: string, type?: string): boolean => /F\d{2}$/i.test(code) && !/F01$/i.test(code) && type !== "FARMACIA";

/**
 * La F01 que abastece a sus puestos comunales, para el riesgo de vencimiento (punto A de la
 * auditoría, 2026-10-07). Lo que entrega a sus puestos lo registra como OTRAS_SAL, que no es
 * consumo: con solo lo que dispensa, su ritmo parece mucho más lento y sus lotes salen «en
 * riesgo» aunque se vayan a los puestos. Aquí su CPA es el de todo lo que sale (consumo +
 * otras salidas); `dispensedCpa` guarda el de solo lo dispensado. La disponibilidad no cambia.
 */
export const asSupplier = (unit: AvailabilityItem): AvailabilityItem => {
  if (!unit.otherOut?.some((v) => v > 0)) return unit;
  return { ...unit, cpa: averageConsumption(sumSeries(unit.consumption, unit.otherOut)!), dispensedCpa: unit.cpa };
};
