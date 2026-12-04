import { DbfError, dbfField, openDbf } from "./dbfFile";
import { detailSummary, movementSummary, readCatalog, readConcepts, readIci, readPlaces, readProducts, readStock, readWarehouse, readWarehouseStock, type IciData, type IciProduct, type Place, type StockLot, type WarehouseData } from "./guidesReview";
import { formatNumber } from "./numberFormat";
import type { SourceFiles, SourceKind } from "./guidesReviewSources";

/** Lo leído de la carpeta del almacén: sus guías y, si están, los catálogos de nombres. */
export interface WarehouseSource {
  kind: "warehouse";
  warehouse: WarehouseData;
  places: Map<string, Place>;
  products: Map<string, string>;
  /** Descripción y unidad de cada producto, para el ICI en PDF (falta en lo leído antes del 2026-12-01). */
  catalog?: Map<string, IciProduct>;
  /** Nombre de cada concepto de movimiento (`MTIPOCONP`), para el Excel (falta en lo leído antes del 2026-12-01). */
  concepts?: Map<string, string>;
  /**
   * Stock actual del almacén por producto (`MSTKALMDE`), para la atención de esenciales de
   * Disponibilidad. Falta si la carpeta no lo trae o en lo leído antes del 2026-12-04.
   */
  stock?: Map<string, number>;
}

export interface IciSource {
  kind: "ici";
  ici: IciData;
  /**
   * Nombres de productos del SISMED del ICI, para los que no están en el catálogo del almacén.
   * Opcional: una copia guardada antes del 2026-11-05 no lo trae.
   */
  products?: Map<string, string>;
  /** Descripción y unidad de cada producto, para el ICI en PDF (falta en lo leído antes del 2026-12-01). */
  catalog?: Map<string, IciProduct>;
  /**
   * Farmacias y establecimientos del SISMED del ICI (`MALMACEN`): el nombre de cada farmacia
   * (`06524F01`), que el del almacén no trae. Falta en lo leído antes del 2026-12-01.
   */
  places?: Map<string, Place>;
}

export type SourceData = WarehouseSource | IciSource;
export type SourceRequest = { kind: SourceKind; files: SourceFiles };
/** El ICI de un solo mes, lote por lote, para el Excel de stock (`loadIciStock`). */
export type StockRequest = { stockMonth: string; files: SourceFiles };

const table = async (files: SourceFiles, name: string) => {
  const file = files[name];
  if (!file) return null;
  try {
    return openDbf(await file.arrayBuffer());
  } catch (err) {
    if (err instanceof DbfError) throw new DbfError(`${name}: ${err.message}`);
    throw new Error(`No se pudo leer ${name}. Si el SISMED está abierto, ciérrelo y vuelva a intentarlo.`);
  }
};

const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const count = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;

const stamp = (ms: number | undefined) => {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Cuándo se guardó por última vez cada archivo, para notar uno viejo o de otra copia. */
export type FileDates = { tmovim?: number; tmovimdet?: number };

/** Por qué un TMOVIM no da guías de salida, con lo que sí tiene. */
export const noGuidesMessage = (summary: ReturnType<typeof movementSummary>, detail?: ReturnType<typeof detailSummary>, dates: FileDates = {}) => {
  if (!summary.total) return "El TMOVIM.DBF de esta carpeta está vacío: no es la carpeta DATOS del SISMED del almacén.";
  if (!summary.activeExits) {
    const range = summary.first ? ` (movimientos del ${day(summary.first)} al ${day(summary.last)})` : "";
    return `Esta carpeta no es la del SISMED del almacén: su TMOVIM.DBF tiene ${count(summary.entries, "entrada", "entradas")} y ninguna salida vigente${range}. Elija la carpeta DATOS del SISMED desde donde el almacén emite las guías a los establecimientos.`;
  }
  const parts = [`Las ${formatNumber(summary.activeExits)} salidas de TMOVIM.DBF no tienen su detalle en TMOVIMDET.DBF.`];
  if (summary.undated) {
    const all = summary.undated === summary.activeExits;
    parts[0] = `${all ? `Las ${formatNumber(summary.activeExits)}` : `${formatNumber(summary.undated)} de las ${formatNumber(summary.activeExits)}`} salidas de TMOVIM.DBF no tienen una fecha de registro que se pueda leer (MOVFECHREG es de tipo ${summary.dateType || "desconocido"}).`;
  }
  if (detail) {
    const deleted = detail.records - detail.live;
    parts.push(`TMOVIMDET tiene ${count(detail.live, "registro", "registros")}${deleted ? ` (y ${formatNumber(deleted)} borrados)` : ""}, ${formatNumber(detail.exits)} de salidas y ${formatNumber(detail.matched)} con el número de una salida vigente.`);
    if (detail.sampleDetail && detail.sampleHeader) parts.push(`Número de salida en TMOVIM: ${detail.sampleHeader}; en TMOVIMDET: ${detail.sampleDetail}.`);
  }
  if (dates.tmovim && dates.tmovimdet) parts.push(`Guardados el ${stamp(dates.tmovim)} (TMOVIM) y el ${stamp(dates.tmovimdet)} (TMOVIMDET).`);
  parts.push("Use los dos archivos de la misma carpeta DATOS.");
  return parts.join(" ");
};

/** Lee los archivos de una de las dos carpetas (en el worker o, si no hay, en la página). */
export const loadSourceData = async ({ kind, files }: SourceRequest): Promise<SourceData> => {
  if (kind === "warehouse") {
    const [tmovim, tmovimdet, malmacen, mproducto] = await Promise.all(["TMOVIM.DBF", "TMOVIMDET.DBF", "MALMACEN.DBF", "MPRODUCTO.DBF"].map((n) => table(files, n)));
    // MTIPOCONP es opcional: sin él, el concepto de cada guía va con el nombre que se conoce o solo con su código.
    const mtipoconp = await table(files, "MTIPOCONP.DBF").catch(() => null);
    // MSTKALMDE (el stock por lote) es opcional: solo lo usa la atención de esenciales.
    const mstkalmde = await table(files, "MSTKALMDE.DBF").catch(() => null);
    if (!tmovim || !tmovimdet) throw new Error("Faltan TMOVIM.DBF y TMOVIMDET.DBF del SISMED del almacén.");
    const warehouse = readWarehouse(tmovim, tmovimdet);
    if (!warehouse.lines.length) {
      const summary = movementSummary(tmovim);
      const detail = summary.activeExits ? detailSummary(tmovim, tmovimdet) : undefined;
      throw new Error(noGuidesMessage(summary, detail, { tmovim: files["TMOVIM.DBF"]?.lastModified, tmovimdet: files["TMOVIMDET.DBF"]?.lastModified }));
    }
    return {
      kind,
      warehouse,
      places: malmacen ? readPlaces(malmacen) : new Map(),
      products: mproducto ? readProducts(mproducto) : new Map(),
      catalog: mproducto ? readCatalog(mproducto) : new Map(),
      concepts: mtipoconp ? readConcepts(mtipoconp) : new Map(),
      ...(mstkalmde ? { stock: readWarehouseStock(mstkalmde) } : {}),
    };
  }
  const [tformdet, mproducto] = await Promise.all(["TFORMDET.DBF", "MPRODUCTO.DBF"].map((n) => table(files, n)));
  if (!tformdet) throw new Error("Falta TFORMDET.DBF del SISMED donde se importa el ICI.");
  // TFORMATO (las recetas del ICI) y MALMACEN (el nombre de cada farmacia) son opcionales: si no
  // se pueden leer, el ICI en PDF sale sin recetas y la farmacia con el nombre del establecimiento.
  const [tformato, malmacen] = await Promise.all(["TFORMATO.DBF", "MALMACEN.DBF"].map((n) => table(files, n).catch(() => null)));
  const ici = readIci(tformdet, tformato);
  if (!ici.months.length) throw new Error("El TFORMDET no tiene el ICI de ningún mes.");
  return {
    kind,
    ici,
    products: mproducto ? readProducts(mproducto) : new Map(),
    catalog: mproducto ? readCatalog(mproducto) : new Map(),
    places: malmacen ? readPlaces(malmacen) : new Map(),
  };
};

/**
 * El ICI de un mes, lote por lote, leído del TFORMDET al descargar el Excel de stock de un mes
 * que no está en lo guardado (solo se guarda el último). `null` si el TFORMDET no trae el saldo
 * final (`STOCK_FIN`); vacío si no tiene ese mes.
 */
export const loadIciStock = async ({ stockMonth, files }: StockRequest): Promise<StockLot[] | null> => {
  const tformdet = await table(files, "TFORMDET.DBF");
  if (!tformdet) throw new Error("Falta TFORMDET.DBF del SISMED donde se importa el ICI.");
  if (!dbfField(tformdet, "STOCK_FIN")) return null;
  return readStock(tformdet, new Set([stockMonth])).get(stockMonth) ?? [];
};
