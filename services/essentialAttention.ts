import { StockStatus } from "../types";
import type { AvailabilityItem } from "./availabilityReport";
import { ipressCodeOf } from "./availabilityReport";

/**
 * Atención de medicamentos esenciales (2026-12-04, pedido del usuario; reemplaza su libro
 * «MEDICAMENTOS ESENCIALES A NIVEL REGIONAL.xlsm»). Para cada establecimiento, los esenciales que
 * le faltan y el almacén todavía no le atendió, con lo que conviene enviarle y lo que alcanza el
 * stock del almacén. Reglas tomadas de su hoja «LISTA MED ESENCIALES» y de su macro «filtrar»:
 *
 * - Atender = CPA × 6 − stock (si da negativo, nada).
 * - Solo sale lo desabastecido, en substock o en normostock, con 3 meses de provisión o menos.
 * - Si el almacén ya le envió el producto desde el corte, no sale: el digitador ya decidió
 *   cuánto atender con el stock que había (decisión del usuario del 2026-12-04, aunque haya
 *   enviado menos de 6 meses).
 * - El stock del almacén tiene que alcanzar para todos: si no alcanza, primero los
 *   desabastecidos y luego el resto, cada grupo en proporción a lo que le falta. Lo propuesto se
 *   puede cambiar a mano.
 */

export interface AttentionOptions {
  /** Meses de consumo que se quieren cubrir (6 en el libro). */
  coverMonths: number;
  /** Solo con esta provisión o menos (3 en la macro). */
  maxMonths: number;
}

export const DEFAULT_ATTENTION: AttentionOptions = { coverMonths: 6, maxMonths: 3 };

const ATTENDED_STATUS = new Set<StockStatus>([StockStatus.DESABASTECIDO, StockStatus.SUBSTOCK, StockStatus.NORMOSTOCK]);

/** Los códigos con que puede salir un producto de la DME: el suyo y los de su grupo de fusionados. */
export const codesOf = (item: Pick<AvailabilityItem, "medCode" | "fusedFrom">): string[] => [...new Set([item.medCode, ...(item.fusedFrom ?? [])])];

/** Una salida del almacén, como las lee Revisión de guías (`GuideLine`). */
export interface AttentionLine {
  /** `AAAA-MM-DD`. */
  date: string;
  destination: string;
  product: string;
  quantity: number;
  guide: string;
}

/** Lo enviado a cada establecimiento (IPRESS, sin la farmacia) y producto desde una fecha. */
export const attendedSince = (lines: AttentionLine[], from: string): Map<string, Map<string, { quantity: number; guides: Set<string> }>> => {
  const out = new Map<string, Map<string, { quantity: number; guides: Set<string> }>>();
  for (const l of lines) {
    if (l.date < from || l.quantity <= 0) continue;
    const site = ipressCodeOf(l.destination);
    const bySite = out.get(site) ?? new Map();
    const e = bySite.get(l.product) ?? { quantity: 0, guides: new Set<string>() };
    e.quantity += l.quantity;
    if (l.guide) e.guides.add(l.guide);
    bySite.set(l.product, e);
    out.set(site, bySite);
  }
  return out;
};

/** El día siguiente al cierre del mes de corte (`202611` → `2026-12-01`). */
export const dayAfterCut = (cut: string): string => {
  const y = Number(cut.slice(0, 4)), m = Number(cut.slice(4, 6));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

export interface AttentionRow {
  item: AvailabilityItem;
  /** Lo que le falta para `coverMonths` meses de consumo, en unidades enteras. */
  need: number;
  /** Stock del almacén de ese producto (con su grupo de fusionados). */
  warehouseStock: number;
  /** Lo que propone el reparto. */
  proposed: number;
}

export interface AttentionProduct {
  medCode: string;
  description: string;
  need: number;
  warehouseStock: number;
  proposed: number;
  establishments: number;
}

/** Lo que el almacén ya envió de un producto a un establecimiento (con su grupo). */
export const attendedOf = (attended: ReturnType<typeof attendedSince>, item: AvailabilityItem) => {
  const bySite = attended.get(item.ipressCode);
  let quantity = 0;
  const guides = new Set<string>();
  for (const code of codesOf(item)) {
    const e = bySite?.get(code);
    if (!e) continue;
    quantity += e.quantity;
    e.guides.forEach((g) => guides.add(g));
  }
  return { quantity, guides: [...guides] };
};

/** ¿Este producto de este establecimiento entra en la atención, antes de mirar lo ya enviado? */
export const needsAttention = (item: AvailabilityItem, opts: AttentionOptions = DEFAULT_ATTENTION): number => {
  if (!ATTENDED_STATUS.has(item.status)) return 0;
  const months = item.status === StockStatus.DESABASTECIDO ? 0 : item.months;
  if (!(months <= opts.maxMonths)) return 0;
  return Math.max(0, Math.ceil(item.cpa * opts.coverMonths - item.stock));
};

/**
 * Reparte `stock` entre lo que piden las filas, sin pasar lo que pide cada una: primero los
 * desabastecidos, luego el resto, cada grupo en proporción a lo que le falta; las unidades que
 * quedan del redondeo van a los de mayor resto.
 */
export const share = (requests: Array<{ need: number; first: boolean }>, stock: number): number[] => {
  const out = requests.map(() => 0);
  let left = Math.max(0, Math.floor(stock));
  for (const first of [true, false]) {
    const idx = requests.map((r, i) => i).filter((i) => requests[i].first === first && requests[i].need > 0);
    const total = idx.reduce((a, i) => a + requests[i].need, 0);
    if (!total || left <= 0) continue;
    if (total <= left) {
      idx.forEach((i) => (out[i] = requests[i].need));
      left -= total;
      continue;
    }
    const exact = idx.map((i) => (requests[i].need * left) / total);
    idx.forEach((i, k) => (out[i] = Math.floor(exact[k])));
    let rest = left - idx.reduce((a, i) => a + out[i], 0);
    const order = idx.map((i, k) => ({ i, frac: exact[k] - Math.floor(exact[k]) })).sort((a, b) => b.frac - a.frac || requests[b.i].need - requests[a.i].need);
    for (const { i } of order) {
      if (rest <= 0) break;
      if (out[i] < requests[i].need) { out[i]++; rest--; }
    }
    left = 0;
  }
  return out;
};

/**
 * La atención de todos los establecimientos: filas por establecimiento con lo propuesto y el
 * resumen por producto. `items` son los esenciales por IPRESS (la vista DME de Disponibilidad).
 */
export const attentionPlan = (
  items: AvailabilityItem[],
  attended: ReturnType<typeof attendedSince>,
  warehouseStock: Map<string, number>,
  opts: AttentionOptions = DEFAULT_ATTENTION,
) => {
  const rows: AttentionRow[] = [];
  let skipped = 0;
  for (const item of items) {
    const need = needsAttention(item, opts);
    if (!need) continue;
    if (attendedOf(attended, item).quantity > 0) { skipped++; continue; }
    const stock = codesOf(item).reduce((a, c) => a + (warehouseStock.get(c) ?? 0), 0);
    rows.push({ item, need, warehouseStock: stock, proposed: 0 });
  }
  const byProduct = new Map<string, AttentionRow[]>();
  for (const r of rows) byProduct.set(r.item.medCode, [...(byProduct.get(r.item.medCode) ?? []), r]);
  const products: AttentionProduct[] = [];
  for (const [medCode, list] of byProduct) {
    const stock = list[0].warehouseStock;
    const shares = share(list.map((r) => ({ need: r.need, first: r.item.status === StockStatus.DESABASTECIDO })), stock);
    list.forEach((r, i) => (r.proposed = shares[i]));
    products.push({
      medCode,
      description: list[0].item.description,
      need: list.reduce((a, r) => a + r.need, 0),
      warehouseStock: stock,
      proposed: shares.reduce((a, b) => a + b, 0),
      establishments: list.length,
    });
  }
  return { rows, products: products.sort((a, b) => a.description.localeCompare(b.description, "es")), skipped };
};

/** Cómo está un esencial de un establecimiento en la atención. */
export type SiteState = "pending" | "attended" | "ok";

export const SITE_STATE_LABEL: Record<SiteState, string> = {
  pending: "Por atender",
  attended: "Ya atendido",
  ok: "No necesita",
};

export interface SiteRow {
  item: AvailabilityItem;
  state: SiteState;
  /** Lo que el almacén le envió desde el corte (con su grupo de fusionados) y en qué guías. */
  attended: number;
  guides: string[];
  /** Lo que le falta para 6 meses (0 si no entra en la atención). */
  need: number;
  warehouseStock: number;
  /** La sugerencia del reparto; la cantidad la decide el digitador. */
  suggested: number;
}

/**
 * El reporte de un establecimiento (2026-12-04, pedido del usuario: «todos los medicamentos
 * esenciales que tiene ese establecimiento y los que ya atendió…, y los que falta atender con su
 * sugerencia»): cada esencial con lo ya atendido y, si falta, lo sugerido del reparto de
 * `attentionPlan` (que mira a todos los establecimientos para que el stock alcance).
 */
export const siteReport = (
  items: AvailabilityItem[],
  site: string,
  attended: ReturnType<typeof attendedSince>,
  warehouseStock: Map<string, number>,
  plan: ReturnType<typeof attentionPlan>,
  opts: AttentionOptions = DEFAULT_ATTENTION,
): SiteRow[] => {
  const suggested = new Map(plan.rows.filter((r) => r.item.ipressCode === site).map((r) => [r.item.medCode, r.proposed]));
  return items
    .filter((it) => it.ipressCode === site)
    .map((item) => {
      const sent = attendedOf(attended, item);
      const need = needsAttention(item, opts);
      const state: SiteState = sent.quantity > 0 ? "attended" : need > 0 ? "pending" : "ok";
      return {
        item,
        state,
        attended: sent.quantity,
        guides: sent.guides,
        need,
        warehouseStock: codesOf(item).reduce((a, c) => a + (warehouseStock.get(c) ?? 0), 0),
        suggested: state === "pending" ? suggested.get(item.medCode) ?? 0 : 0,
      };
    })
    .sort((a, b) => a.item.description.localeCompare(b.item.description, "es"));
};
