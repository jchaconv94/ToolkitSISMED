/**
 * Lo que el IME lee del SISMED del establecimiento, de un mes (docs/IME_FARMACIA.md):
 *
 * - **Venta y consumos valorizados** del TFORMDET: VENTA × PRECIO, SIS × PRECIO e INTERSAN × PRECIO
 *   de todas sus farmacias y puestos (`CODIGO_PRE` que empieza con el código de 5 cifras), porque
 *   el IME es uno solo por establecimiento: los puestos no venden, su venta pasa a la F01.
 * - **Recetas** de TFORMATO (`REC_VTAS`, `REC_SIS`, `REC_INTS`, `REC_EXO`), sumadas de todos los
 *   tipos de suministro. Son dispensaciones (docs/ICI_SISMED.md §3.1): las de venta son las
 *   «ventas por demanda» con que se comparan las boletas.
 * - **Guías de ingreso** del mes de TMOVIM / TMOVIMDET: entradas vigentes que vienen del almacén
 *   (de un código que no es del establecimiento), con su número de guía (`MOVNUMEDCO`), su
 *   referencia (`MOVREFE`) y su valor (suma de `MOVTOTAL`). Solo cuentan las de referencia SISMED
 *   (`countsForIme`); las demás se cuentan aparte para decirlo.
 */
import { dbfField, dbfRecords, type DbfTable } from "./dbfFile";
import { countsForIme, monthName, round2, type ImeGuide, type ImePeriod } from "./imeCalc";
import type { ImeSismedData } from "./imeStore";

export class ImeSismedError extends Error {}

export interface ImeSismedTables {
  tformdet: DbfTable;
  tformato?: DbfTable | null;
  tmovim?: DbfTable | null;
  tmovimdet?: DbfTable | null;
}

export interface ImeSismedRead extends ImeSismedData {
  /** Guías del almacén del mes que no son de referencia SISMED (no entran al IME). */
  otrasGuias: number;
  /** Lo que faltó leer, para decirlo. */
  avisos: string[];
}

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value).trim());
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : Number(text(value)) || 0);
const has = (table: DbfTable, ...names: string[]) => names.every((n) => Boolean(dbfField(table, n)));

/** ¿Es una farmacia o puesto del establecimiento? (`06515`, `06515F01`, `06515F0201`…) */
const ownCode = (code: string, site: string) => code.slice(0, 5) === site;

/** «2027-01» → «202701» (ANNOMES). */
const annomes = (period: ImePeriod) => period.replace("-", "");

/** Los meses que trae el TFORMDET para el establecimiento, del más reciente al más antiguo («2027-01»). */
export const sismedPeriods = (tformdet: DbfTable, site: string): ImePeriod[] => {
  const months = new Set<string>();
  for (const r of dbfRecords(tformdet, ["CODIGO_PRE", "ANNOMES"] as const)) {
    const month = text(r.ANNOMES);
    if (/^\d{6}$/.test(month) && ownCode(text(r.CODIGO_PRE), site)) months.add(`${month.slice(0, 4)}-${month.slice(4)}`);
  }
  return [...months].sort().reverse();
};

/** Lee un mes del SISMED del establecimiento. Lanza `ImeSismedError` si el mes no está. */
export const readImeSismed = (tables: ImeSismedTables, site: string, period: ImePeriod, now: Date = new Date()): ImeSismedRead => {
  const { tformdet, tformato, tmovim, tmovimdet } = tables;
  const month = annomes(period);
  const avisos: string[] = [];
  if (!has(tformdet, "CODIGO_PRE", "ANNOMES", "VENTA", "SIS", "INTERSAN", "PRECIO")) {
    throw new ImeSismedError("El TFORMDET.DBF no trae las columnas del ICI (VENTA, SIS, INTERSAN, PRECIO).");
  }

  let rows = 0;
  let venta = 0;
  let sis = 0;
  let interv = 0;
  for (const r of dbfRecords(tformdet, ["CODIGO_PRE", "VENTA", "SIS", "INTERSAN", "PRECIO"] as const, (t) => t("ANNOMES") === month && ownCode(t("CODIGO_PRE"), site))) {
    rows += 1;
    const precio = num(r.PRECIO);
    venta += num(r.VENTA) * precio;
    sis += num(r.SIS) * precio;
    interv += num(r.INTERSAN) * precio;
  }
  if (!rows) {
    throw new ImeSismedError(`El SISMED todavía no tiene el ICI de ${monthName(period)} de este establecimiento. Genere el ICI del mes en el SISMED y vuelva a leer.`);
  }

  const recetas = { demanda: 0, sis: 0, interv: 0, exoneraciones: 0, donaciones: 0 };
  if (tformato && has(tformato, "CODIGO_PRE", "ANNOMES", "REC_VTAS", "REC_SIS", "REC_INTS")) {
    const withExo = has(tformato, "REC_EXO");
    const names = ["REC_VTAS", "REC_SIS", "REC_INTS", ...(withExo ? ["REC_EXO"] : [])] as const;
    for (const r of dbfRecords(tformato, names as readonly string[], (t) => t("ANNOMES") === month && ownCode(t("CODIGO_PRE"), site))) {
      recetas.demanda += num(r.REC_VTAS);
      recetas.sis += num(r.REC_SIS);
      recetas.interv += num(r.REC_INTS);
      if (withExo) recetas.exoneraciones += num(r.REC_EXO);
    }
  } else {
    avisos.push("No se encontró TFORMATO.DBF: las recetas del mes salen en 0.");
  }

  const guias: ImeGuide[] = [];
  let otrasGuias = 0;
  if (tmovim && tmovimdet && has(tmovim, "MOVNUMERO", "MOVCODITIP", "MOVSITUA", "ALMCODIORG", "ALMCODIDST", "MOVNUMEDCO", "MOVFECHREG") && has(tmovimdet, "MOVNUMERO", "MOVCODITIP")) {
    const extra = ["ALMDSTVIR", "MOVREFE", "MOVFECHEMI"].filter((n) => dbfField(tmovim, n));
    const heads = new Map<string, { numero: string; fecha: string; referencia: string }>();
    const names = ["MOVNUMERO", "ALMCODIORG", "ALMCODIDST", "MOVNUMEDCO", "MOVFECHREG", ...extra];
    for (const r of dbfRecords(tmovim, names, (t) => t("MOVCODITIP") === "E" && t("MOVSITUA") === "1")) {
      const fecha = text(r.MOVFECHREG) || text(r.MOVFECHEMI);
      if (fecha.slice(0, 7) !== period) continue;
      const destino = text(r.ALMCODIDST) || text(r.ALMDSTVIR);
      const origen = text(r.ALMCODIORG);
      if (!ownCode(destino, site) && !ownCode(text(r.ALMDSTVIR), site)) continue;
      // Lo que pasa entre sus propias farmacias no es abastecimiento del almacén.
      if (!origen || ownCode(origen, site)) continue;
      heads.set(text(r.MOVNUMERO), { numero: text(r.MOVNUMEDCO) || text(r.MOVNUMERO), fecha, referencia: text(r.MOVREFE) });
    }
    const totals = new Map<string, number>();
    if (heads.size && has(tmovimdet, "MOVTOTAL")) {
      for (const r of dbfRecords(tmovimdet, ["MOVNUMERO", "MOVTOTAL"] as const, (t) => t("MOVCODITIP") === "E")) {
        const key = text(r.MOVNUMERO);
        if (heads.has(key)) totals.set(key, (totals.get(key) ?? 0) + num(r.MOVTOTAL));
      }
    } else if (heads.size) {
      avisos.push("El TMOVIMDET.DBF no trae el valor de las líneas (MOVTOTAL): las guías salen sin importe.");
    }
    // Una guía puede llegar en varios movimientos: se juntan por su número.
    const byGuide = new Map<string, ImeGuide>();
    for (const [key, head] of heads) {
      const guide = byGuide.get(head.numero) ?? { fecha: head.fecha, numero: head.numero, importe: 0, referencia: head.referencia };
      guide.importe = round2(guide.importe + (totals.get(key) ?? 0));
      if (head.fecha < guide.fecha) guide.fecha = head.fecha;
      byGuide.set(head.numero, guide);
    }
    for (const guide of [...byGuide.values()].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero))) {
      if (countsForIme(guide)) guias.push(guide);
      else otrasGuias += 1;
    }
  } else {
    avisos.push("No se encontraron TMOVIM.DBF y TMOVIMDET.DBF: las guías del mes no se pudieron leer.");
  }

  return {
    venta: round2(venta), ventas: recetas.demanda, sis: round2(sis), interv: round2(interv), recetas, guias, otrasGuias,
    leidoEl: now.toISOString(), avisos,
  };
};
