import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Download, Loader2, Package, PackageCheck, PackageMinus, PackagePlus, PackageX, PenLine, RefreshCw } from "lucide-react";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { EmptyState, KpiCard, KpiStrip, StatusChip, TableSearch, UnderlineTabs, toneDotClass, useTableSort, type Tone } from "./ui/kit";
import { CustomSelect } from "./ui/CustomSelect";
import { SortableTableHead, useFloatingTableHead, type SortableHeadColumn } from "./ui/FloatingTableHead";
import { TablePagination, usePageSize } from "./ui/TablePagination";
import { LoadMoreSentinel, useIncrementalCount } from "./ui/IncrementalList";
import { formatNumber } from "../services/numberFormat";
import { GUIDE_STATES, GUIDE_STATE_HINT, GUIDE_STATE_LABEL, GUIDE_STATE_ORDER, explainRow, guideStateOf, guideSummaries, type GuideLine, type GuideState, type GuideSummary, type ReviewRow } from "../services/guidesReview";
import { siteCode } from "../services/guidesReviewExport";
import { noteKey, type ReviewNotes } from "../services/guidesReviewNotes";
import type { ReviewItem } from "./GuidesReviewModule";

/**
 * Un establecimiento de Revisión de guías, en una ventana, con dos pestañas: sus productos (lo
 * que el almacén envió y lo que ingresó en su ICI, sumando lotes) y las guías del almacén. ‹ ›
 * (o las flechas del teclado) pasan al establecimiento anterior o siguiente.
 *
 * Rehecho el 2026-10-28 con las prácticas de Carbon y PatternFly, tras un primer diseño que el
 * usuario rechazó por ineficiente (filas de botones siempre visibles, lotes apilados en la fila):
 * - **Acciones en lote**: al marcar productos, la barra del buscador se reemplaza en su lugar
 *   por la de acciones («N marcados», la observación y Cancelar), sin agregar paneles.
 * - La observación se escribe en un **campo con autocompletar** que sugiere las ya usadas y deja
 *   escribir una nueva.
 * - «Mostrar» es un filtro: va en una lista desplegable junto al buscador.
 * - **Revelación progresiva**: la fila muestra un resumen de los lotes y, al tocar el producto,
 *   la misma ventana pasa a su detalle (lotes, guías y observación) con ← y ‹ ›; nada de
 *   ventana sobre ventana (AGENTS.md §8).
 */

/**
 * Un color por estado y solo «Completo» en verde (pedido del usuario del 2026-10-29: «No salida»
 * iba en verde azulado y se confundía con lo completo). Lo que falta ingresar va en naranja (una
 * parte) y rojo (nada); lo que entró sin estar en las guías, en ámbar (sobra) y violeta (sin guía).
 */
export const GUIDE_STATE_TONE: Record<GuideState, Tone> = { complete: "success", short: "serious", notReceived: "danger", extra: "warning", notSent: "notice" };

export const GUIDE_STATE_ICON: Record<GuideState, React.ReactNode> = {
  complete: <PackageCheck />,
  short: <PackageMinus />,
  notReceived: <PackageX />,
  extra: <PackagePlus />,
  notSent: <PenLine />,
};

/** Pista corta de cada indicador (la larga, `GUIDE_STATE_HINT`, va en las explicaciones). */
const KPI_HINT: Record<GuideState, string> = {
  complete: "ingresó lo mismo que salió",
  short: "ingresó menos de lo que salió",
  notReceived: "salió y no lo ingresó",
  extra: "ingresó más: ingreso manual",
  notSent: "ingreso manual, sin guía",
};

/** «85 completos», «1 sobra», «2 no ingresaron»: la cifra con su palabra, para leerla sin la cabecera. */
export const stateCountText = (state: GuideState, count: number) => {
  const one = count === 1;
  const word = {
    complete: one ? "completo" : "completos",
    short: one ? "incompleto" : "incompletos",
    notReceived: one ? "no ingresó" : "no ingresaron",
    extra: one ? "sobra" : "sobran",
    notSent: "sin guía",
  }[state];
  return `${formatNumber(count)} ${word}`;
};

/**
 * Cómo ingresó cada producto de un establecimiento, de un vistazo (2026-10-30, el usuario no
 * entendía «Salida 96 · Ingreso 99 · Completo 85» en columnas sueltas): una barra que se reparte
 * entre los estados (parte de un todo) y debajo cada estado con su cifra y su palabra, el texto en
 * gris y el color solo en el punto, para que se lea sin mirar la cabecera.
 */
export const GuideResultBar: React.FC<{ counts: Record<GuideState, number> }> = ({ counts }) => {
  const present = GUIDE_STATE_ORDER.filter((state) => counts[state] > 0);
  const summary = present.map((state) => stateCountText(state, counts[state])).join(", ");
  return (
    <div className="min-w-0">
      <div role="img" aria-label={summary} className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {present.map((state) => (
          <span
            key={state}
            title={`${GUIDE_STATE_LABEL[state]}: ${formatNumber(counts[state])}`}
            className={`h-full ${toneDotClass[GUIDE_STATE_TONE[state]]}`}
            style={{ flexGrow: counts[state], flexBasis: 0, minWidth: 4 }}
          />
        ))}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-slate-600">
        {present.map((state) => (
          <span key={state} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${toneDotClass[GUIDE_STATE_TONE[state]]}`} />
            {stateCountText(state, counts[state])}
          </span>
        ))}
      </p>
    </div>
  );
};

/** Color de la diferencia, el mismo de su estado. */
const STATE_TEXT: Record<GuideState, string> = {
  complete: "text-slate-400",
  short: "text-orange-600",
  notReceived: "text-red-600",
  extra: "text-amber-700",
  notSent: "text-violet-700",
};

/** Recuadro con la explicación del producto, del color de su estado. */
const STATE_BOX: Record<GuideState, string> = {
  complete: "border-emerald-200 bg-emerald-50 text-emerald-900 [&>svg]:text-emerald-600",
  short: "border-orange-200 bg-orange-50 text-orange-900 [&>svg]:text-orange-600",
  notReceived: "border-red-200 bg-red-50 text-red-900 [&>svg]:text-red-600",
  extra: "border-amber-200 bg-amber-50 text-amber-900 [&>svg]:text-amber-600",
  notSent: "border-violet-200 bg-violet-50 text-violet-900 [&>svg]:text-violet-600",
};

/**
 * Los cinco estados como indicadores, que filtran al tocarlos: los mismos en el resumen y en
 * cada establecimiento, y hacen de leyenda (nombre, color y qué quiere decir).
 */
export const GuideStateKpis: React.FC<{
  counts: Record<GuideState, number>;
  active: GuideState | null;
  onToggle: (state: GuideState) => void;
}> = ({ counts, active, onToggle }) => (
  <KpiStrip cols="md:grid-cols-5">
    {GUIDE_STATE_ORDER.map((state) => (
      <KpiCard
        key={state}
        watermark
        tone={GUIDE_STATE_TONE[state]}
        icon={GUIDE_STATE_ICON[state]}
        label={GUIDE_STATE_LABEL[state]}
        value={formatNumber(counts[state])}
        hint={KPI_HINT[state]}
        onClick={() => onToggle(state)}
        active={active === state}
      />
    ))}
  </KpiStrip>
);

const n = (value: number) => formatNumber(value, 3);
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const round = (value: number) => Math.round(value * 1000) / 1000;

const CodeChip: React.FC<{ code: string }> = ({ code }) => <span className="inline-block rounded bg-slate-100 px-1.5 font-mono text-[11px] text-slate-600">{code}</span>;

/** Dónde salió: las guías del mes, o la última anterior si este mes no hubo. */
export const guideText = (row: ReviewRow) =>
  row.guides.length ? `Guía ${row.guides.join(", ")}` : row.previous ? `Antes: guía ${row.previous.guide} del ${day(row.previous.date)}` : "Nunca lo envió el almacén";

const Diff: React.FC<{ value: number; state: GuideState; muted?: boolean }> = ({ value, state, muted }) => (
  <span className={`font-bold ${muted || !value ? "text-slate-300" : STATE_TEXT[state]}`}>{muted ? "—" : `${value > 0 ? "+" : ""}${n(value)}`}</span>
);

const Checkbox: React.FC<{ checked: boolean; indeterminate?: boolean; onChange: () => void; label: string }> = ({ checked, indeterminate = false, onChange, label }) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-teal-600"
    />
  );
};

/**
 * Campo de la observación con autocompletar (combobox editable): sugiere las ya usadas, filtra
 * mientras se escribe y ofrece al final «Usar "…"» para una nueva. Enter pone la resaltada (la
 * primera que coincide); Escape cierra la lista.
 */
const NoteCombobox: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  suggestions: string[];
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onCancel?: () => void;
  placeholder?: string;
}> = ({ value, onChange, onSubmit, suggestions, inputRef, onCancel, placeholder = "Escriba o elija una observación" }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = value.trim();
  const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const matches = suggestions.filter((s) => !typed || plain(s).includes(plain(typed)));
  const exact = matches.some((s) => plain(s) === plain(typed));
  // Como el «crear opción» de PatternFly: primero las que coinciden y, al final, la escrita.
  const options = typed && !exact ? [...matches, typed] : matches;
  const createAt = typed && !exact ? options.length - 1 : -1;
  useEffect(() => setActive(0), [value]);

  const choose = (text: string) => {
    setOpen(false);
    onSubmit(text);
  };
  return (
    <div className="relative min-w-0 flex-1">
      <input
        ref={inputRef}
        value={value}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, options.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); const pick = open && options[active] ? options[active] : typed; if (pick) choose(pick); }
          else if (e.key === "Escape") { e.stopPropagation(); if (open) setOpen(false); else onCancel?.(); }
        }}
        placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
      />
      {open && options.length > 0 && (
        <ul role="listbox" className="absolute left-0 right-0 top-11 z-40 max-h-60 overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {options.map((option, i) => (
            <li
              key={`${option}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); choose(option); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 text-[13px] ${i === active ? "bg-teal-50 text-teal-800" : "text-slate-700"}`}
            >
              {i === createAt ? <>Usar «<b>{option}</b>»</> : option}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Qué productos se ven: con diferencia, sin observación, todos o los de un estado. */
type Show = "differences" | "pending" | "all" | GuideState;
const isState = (show: Show): show is GuideState => (GUIDE_STATE_ORDER as string[]).includes(show);
type SortKey = "product" | "sent" | "received" | "diff" | "state" | "lots" | "note";

const COLUMNS: SortableHeadColumn<SortKey>[] = [
  { key: "product", label: "Producto" },
  { key: "sent", label: "Salió", align: "center", fit: true, title: "Lo que salió del almacén en las guías del mes" },
  { key: "received", label: "Ingresó", align: "center", fit: true, title: "Lo que el establecimiento ingresó en su ICI del mes" },
  { key: "diff", label: "Diferencia", align: "center", fit: true, title: "Ingresó menos lo que salió" },
  { key: "state", label: "Estado", align: "center", fit: true },
  { key: "lots", label: "Lotes", align: "center", fit: true, title: "Toque el producto para ver cada lote" },
  { key: "note", label: "Observación" },
];

type GuideSortKey = "date" | "guide" | "code" | "product" | "lot" | "quantity" | "total" | "reference" | "state";

/** Detallado por lotes: las columnas del «Reporte de Guías» del Toolkit (sin el establecimiento, que es el de la ventana). */
const GUIDE_COLUMNS: SortableHeadColumn<GuideSortKey>[] = [
  { key: "date", label: "Fecha registro", align: "center", fit: true },
  { key: "guide", label: "Guía", align: "center", fit: true },
  { key: "code", label: "Código", align: "center", fit: true },
  { key: "product", label: "Medicamento" },
  { key: "lot", label: "Lote", align: "center", fit: true },
  { key: "quantity", label: "Cantidad", align: "center", fit: true },
  { key: "reference", label: "Referencia" },
  { key: "state", label: "Estado del producto", align: "center", fit: true },
];

/** Una guía abierta: sus productos y lotes, con el valor de cada línea. */
const OPEN_COLUMNS: SortableHeadColumn<GuideSortKey>[] = [
  { key: "code", label: "Código", align: "center", fit: true },
  { key: "product", label: "Medicamento" },
  { key: "lot", label: "Lote", align: "center", fit: true },
  { key: "quantity", label: "Cantidad", align: "center", fit: true },
  { key: "total", label: "Valor (S/)", align: "center", fit: true },
  { key: "state", label: "Estado del producto", align: "center", fit: true },
];

type SummarySortKey = "date" | "guide" | "reference" | "products" | "total";

/** Por guía: el «Reporte de Guías» del Toolkit sin detallar, más cuántos productos lleva. */
const SUMMARY_COLUMNS: SortableHeadColumn<SummarySortKey>[] = [
  { key: "date", label: "Fecha registro", align: "center", fit: true },
  { key: "guide", label: "Guía", align: "center", fit: true },
  { key: "reference", label: "Referencia" },
  { key: "products", label: "Productos", align: "center", fit: true, title: "Productos distintos de la guía" },
  { key: "total", label: "Total (S/)", align: "center", fit: true, title: "Valor de la guía en soles" },
];

type GuideView = "lots" | "guides";

/** Soles con sus dos decimales: «27,50», «1 462,14». */
const soles = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "—";
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");
  return `${value < 0 ? "-" : ""}${formatNumber(Number(whole))},${cents}`;
};

/** Resumen de los lotes en la fila: el número si es uno, «N lotes» si son varios. */
const lotSummary = (row: ReviewRow) => (row.lots.length === 1 ? row.lots[0].lot || "Sin lote" : `${row.lots.length} lotes`);

export const GuidesReviewDetail: React.FC<{
  items: ReviewItem[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  productName: (code: string) => string;
  monthLabel: string;
  isDesktop: boolean;
  /** Guías de salida del mes a este establecimiento. */
  lines: GuideLine[];
  notes: ReviewNotes;
  onNote: (keys: string[], text: string) => void;
  suggestions: string[];
  onExport?: (item: ReviewItem) => Promise<void>;
  /** Excel de stock del establecimiento: el saldo de su ICI del mes, consolidado y por lote. */
  onExportStock?: (item: ReviewItem) => Promise<void>;
  /**
   * Reporte de guías de salida detallado por lote (las columnas del «Reporte de Guías» del Toolkit
   * de escritorio), con las líneas que muestra la pestaña: su búsqueda y su orden.
   */
  onExportGuides?: (item: ReviewItem, lines: GuideLine[], guides?: GuideSummary[]) => Promise<void>;
  /**
   * Lo leído del almacén es de antes del 2026-11-06 y no trae la referencia ni el valor de las
   * guías: «folder» se arregla volviendo a leer la carpeta, «files» subiendo otra vez los archivos.
   */
  guideDetailsOutdated?: "folder" | "files" | null;
  onRereadWarehouse?: () => Promise<void>;
  onChangeSources?: () => void;
}> = ({ items, index, onIndex, onClose, productName, monthLabel, isDesktop, lines, notes, onNote, suggestions, onExport, onExportStock, onExportGuides, guideDetailsOutdated, onRereadWarehouse, onChangeSources }) => {
  const item = items[index];
  const site = item.site;
  const noIci = !site.iciCode;
  const [tab, setTab] = useState<"products" | "guides">("products");
  const [show, setShow] = useState<Show>(site.differences ? "differences" : "all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("revision-guias-detalle", 10);
  const [exporting, setExporting] = useState(false);
  const [exportingStock, setExportingStock] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");
  /** Producto abierto (su posición en la lista de la tabla), o null para ver la lista. */
  const [productAt, setProductAt] = useState<number | null>(null);
  const [productNote, setProductNote] = useState("");
  const batchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setShow(site.differences ? "differences" : "all");
    setQuery("");
    setSelected(new Set());
    setDraft("");
    setProductAt(null);
  }, [site]);

  const noteOf = (product: string) => notes[noteKey(site.destination, product)] ?? "";
  const differenceRows = site.rows.filter((r) => r.state !== "complete");
  const pendingCount = differenceRows.filter((r) => !noteOf(r.product)).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return site.rows.filter((row) => {
      const note = notes[noteKey(site.destination, row.product)] ?? "";
      if (isState(show)) {
        if (row.state !== show) return false;
      } else if (show !== "all" && row.state === "complete") return false;
      if (show === "pending" && note) return false;
      return !q || row.product.includes(q) || row.lots.some((l) => l.lot.toLowerCase().includes(q)) || productName(row.product).toLowerCase().includes(q) || note.toLowerCase().includes(q);
    });
  }, [site, show, query, productName, notes]);

  const { sorted, headSort } = useTableSort<ReviewRow, SortKey>(
    filtered,
    {
      product: (r) => productName(r.product),
      lots: (r) => r.lots.length,
      sent: (r) => r.sent,
      received: (r) => r.received,
      diff: (r) => r.received - r.sent,
      state: (r) => GUIDE_STATES.indexOf(r.state),
      note: (r) => notes[noteKey(site.destination, r.product)] ?? "",
    },
    { initial: { key: "state", dir: "asc" }, firstDir: { sent: "desc", received: "desc", lots: "desc" } },
  );
  const signature = `${site.destination}|${show}|${query}|${sorted.length}|${tab}`;
  useEffect(() => setPage(1), [signature]);
  const mobile = useIncrementalCount(sorted.length, signature, 20);
  const rows = isDesktop ? sorted.slice((page - 1) * pageSize, page * pageSize) : sorted.slice(0, mobile.count);
  const { tableRef, floating } = useFloatingTableHead([signature, page, pageSize, isDesktop, sorted, productAt]);

  const toggle = (product: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(product)) next.delete(product);
    else next.add(product);
    return next;
  });
  const allShown = sorted.length > 0 && sorted.every((r) => selected.has(r.product));
  const someShown = sorted.some((r) => selected.has(r.product));
  const toggleAll = () => setSelected((current) => {
    const next = new Set(current);
    if (allShown) sorted.forEach((r) => next.delete(r.product));
    else sorted.forEach((r) => next.add(r.product));
    return next;
  });
  const selectedKeys = [...selected].map((product) => noteKey(site.destination, product));
  const selectedHaveNote = selectedKeys.some((key) => notes[key]);
  const cancelBatch = () => { setSelected(new Set()); setDraft(""); };
  const applyBatch = (text: string) => {
    if (!selected.size) return;
    onNote(selectedKeys, text);
    cancelBatch();
  };

  // Detalle de un producto, en la misma ventana.
  const product = productAt !== null ? sorted[productAt] : undefined;
  useEffect(() => {
    if (productAt !== null && !sorted[productAt]) setProductAt(null);
  }, [productAt, sorted]);
  const productCode = product?.product;
  const savedNote = productCode ? noteOf(productCode) : "";
  useEffect(() => setProductNote(savedNote), [productCode, savedNote]);
  /** Las guías del mes con este producto, por lote: de dónde vino cada lote. */
  const lotGuides = useMemo(() => {
    const map = new Map<string, GuideLine[]>();
    if (!productCode) return map;
    lines.filter((l) => l.product === productCode).sort((a, b) => a.date.localeCompare(b.date) || a.guide.localeCompare(b.guide)).forEach((l) => {
      if (!map.has(l.lot)) map.set(l.lot, []);
      map.get(l.lot)!.push(l);
    });
    return map;
  }, [productCode, lines]);
  const openProduct = (row: ReviewRow) => setProductAt(sorted.indexOf(row));
  const saveProductNote = (text: string) => {
    if (!productCode) return;
    setProductNote(text);
    onNote([noteKey(site.destination, productCode)], text);
  };

  // Guías del almacén a este establecimiento: detallado por lotes o una fila por guía, como el
  // «Reporte de Guías» del Toolkit de escritorio. Tocar una guía la muestra detallada.
  const [guideView, setGuideView] = useState<GuideView>("lots");
  const [guideQuery, setGuideQuery] = useState("");
  const stateOf = useMemo(() => new Map(site.rows.map((r) => [r.product, r.state])), [site]);
  const guideRows = useMemo(() => {
    const q = guideQuery.trim().toLowerCase();
    return lines.filter((l) => !q || l.guide.includes(q) || l.product.includes(q) || l.lot.toLowerCase().includes(q) || (l.reference ?? "").toLowerCase().includes(q) || productName(l.product).toLowerCase().includes(q));
  }, [lines, guideQuery, productName]);
  const lineKeys: Record<GuideSortKey, (l: GuideLine) => string | number> = {
    date: (l) => l.date,
    guide: (l) => l.guide,
    code: (l) => l.product,
    product: (l) => productName(l.product),
    lot: (l) => l.lot,
    quantity: (l) => l.quantity,
    total: (l) => l.total ?? 0,
    reference: (l) => l.reference ?? "",
    state: (l) => GUIDE_STATES.indexOf(stateOf.get(l.product) ?? "complete"),
  };
  const guideSort = useTableSort<GuideLine, GuideSortKey>(guideRows, lineKeys, { initial: { key: "date", dir: "desc" }, firstDir: { date: "desc", quantity: "desc", total: "desc" } });
  const allGuides = useMemo(() => guideSummaries(lines), [lines]);
  // Por guía: las guías con alguna línea que coincide con la búsqueda, con todas sus líneas sumadas.
  const summaryRows = useMemo(() => {
    const matching = new Set(guideRows.map((l) => `${l.guide}|${l.date}`));
    return allGuides.filter((g) => matching.has(`${g.guide}|${g.date}`));
  }, [allGuides, guideRows]);
  const summarySort = useTableSort<GuideSummary, SummarySortKey>(
    summaryRows,
    { date: (g) => g.date, guide: (g) => g.guide, reference: (g) => g.reference, products: (g) => g.products, total: (g) => g.total },
    { initial: { key: "date", dir: "desc" }, firstDir: { date: "desc", products: "desc", total: "desc" } },
  );
  const byGuide = guideView === "guides";
  const guideTotal = byGuide ? summarySort.sorted.length : guideSort.sorted.length;
  const guideSignature = `${site.destination}|${guideQuery}|${guideView}|${guideTotal}|${tab}`;
  const [guidePage, setGuidePage] = useState(1);
  const [guidePageSize, setGuidePageSize] = usePageSize("revision-guias-detalle-guias", 10);
  const [summaryPageSize, setSummaryPageSize] = usePageSize("revision-guias-detalle-por-guia", 10);
  useEffect(() => setGuidePage(1), [guideSignature]);
  const guideMobile = useIncrementalCount(guideTotal, guideSignature, 20);
  const pageSizeNow = byGuide ? summaryPageSize : guidePageSize;
  const slice = <T,>(rows: T[]) => (isDesktop ? rows.slice((guidePage - 1) * pageSizeNow, guidePage * pageSizeNow) : rows.slice(0, guideMobile.count));
  const guideVisible = slice(guideSort.sorted);
  const summaryVisible = slice(summarySort.sorted);
  /** Guía abierta (su posición en la lista «Por guía»), o null: se ve en la misma ventana, con ← y ‹ ›. */
  const [guideAt, setGuideAt] = useState<number | null>(null);
  useEffect(() => setGuideAt(null), [site]);
  const openedGuide = guideAt !== null ? summarySort.sorted[guideAt] : undefined;
  useEffect(() => {
    if (guideAt !== null && !summarySort.sorted[guideAt]) setGuideAt(null);
  }, [guideAt, summarySort.sorted]);
  const openLines = useMemo(() => (openedGuide ? lines.filter((l) => l.guide === openedGuide.guide && l.date === openedGuide.date) : []), [openedGuide, lines]);
  const openSort = useTableSort<GuideLine, GuideSortKey>(openLines, lineKeys, { initial: { key: "product", dir: "asc" }, firstDir: { quantity: "desc", total: "desc" } });
  const openSignature = openedGuide ? `${openedGuide.guide}|${openedGuide.date}` : "";
  const [openPage, setOpenPage] = useState(1);
  useEffect(() => setOpenPage(1), [openSignature]);
  const openMobile = useIncrementalCount(openSort.sorted.length, openSignature, 20);
  const openVisible = isDesktop ? openSort.sorted.slice((openPage - 1) * guidePageSize, openPage * guidePageSize) : openSort.sorted.slice(0, openMobile.count);
  const openGuide = (guide: GuideSummary) => setGuideAt(summarySort.sorted.indexOf(guide));
  // Al abrir (o pasar a) un producto o una guía, la ventana muestra su inicio.
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (productAt !== null || guideAt !== null) topRef.current?.scrollIntoView({ block: "start" });
  }, [productAt, guideAt]);
  const guideHead = useFloatingTableHead([guideSignature, guidePage, pageSizeNow, isDesktop, guideSort.sorted, summarySort.sorted, productAt, openSignature, openPage]);

  // ‹ › y las flechas: entre productos o guías si hay una abierta, si no entre establecimientos.
  const go = (offset: number) => {
    if (guideAt !== null) {
      const next = guideAt + offset;
      if (next >= 0 && next < summarySort.sorted.length) setGuideAt(next);
      return;
    }
    if (productAt !== null) {
      const next = productAt + offset;
      if (next >= 0 && next < sorted.length) setProductAt(next);
      return;
    }
    const next = index + offset;
    if (next >= 0 && next < items.length) onIndex(next);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const [rereading, setRereading] = useState(false);
  const rereadWarehouse = async () => {
    if (!onRereadWarehouse || rereading) return;
    setRereading(true);
    try {
      await onRereadWarehouse();
    } finally {
      setRereading(false);
    }
  };
  // Aviso de la pestaña de guías y de una guía abierta: sin la referencia y el valor, con el clic
  // para traerlos (el aviso de arriba del módulo queda detrás de esta ventana).
  const outdatedNotice = guideDetailsOutdated ? (
    <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] font-medium text-amber-800 sm:flex-row sm:items-center">
      <p className="flex min-w-0 flex-1 gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          La referencia y el total de cada guía se leen desde el 06/11/2026 y lo que se revisa es de una lectura anterior.{" "}
          {guideDetailsOutdated === "folder" ? "Lea otra vez el SISMED del almacén para verlos." : "Suba otra vez los archivos del almacén (TMOVIM y TMOVIMDET) para verlos."}
        </span>
      </p>
      {guideDetailsOutdated === "folder" && onRereadWarehouse ? (
        <button type="button" onClick={() => void rereadWarehouse()} disabled={rereading} className="flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-600 px-3 text-[13px] font-bold text-white hover:bg-teal-700 disabled:opacity-60">
          <RefreshCw className={`h-4 w-4 ${rereading ? "animate-spin" : ""}`} /> Leer el SISMED
        </button>
      ) : guideDetailsOutdated === "files" && onChangeSources ? (
        <button type="button" onClick={onChangeSources} className="flex h-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 px-3 text-[13px] font-bold text-white hover:bg-teal-700">
          Subir archivos
        </button>
      ) : null}
    </div>
  ) : null;

  const [exportingGuides, setExportingGuides] = useState(false);
  const exportGuides = async () => {
    if (!onExportGuides || exportingGuides) return;
    setExportingGuides(true);
    try {
      if (byGuide) await onExportGuides(item, lines, summarySort.sorted);
      else await onExportGuides(item, guideSort.sorted);
    } finally {
      setExportingGuides(false);
    }
  };
  const exportStock = async () => {
    if (!onExportStock) return;
    setExportingStock(true);
    try {
      await onExportStock(item);
    } finally {
      setExportingStock(false);
    }
  };
  const exportExcel = async () => {
    if (!onExport) return;
    setExporting(true);
    try {
      await onExport(item);
    } finally {
      setExporting(false);
    }
  };

  const arrow = "grid h-9 w-9 place-items-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent";
  const counts = site.counts;
  const stateChip = (state: GuideState | undefined) =>
    noIci || !state ? <StatusChip tone="neutral" label="Sin ICI" /> : <StatusChip tone={GUIDE_STATE_TONE[state]} label={GUIDE_STATE_LABEL[state]} />;
  const position = product ? productAt! : openedGuide ? guideAt! : index;
  const total = product ? sorted.length : openedGuide ? summarySort.sorted.length : items.length;
  const unit = product ? "Producto" : openedGuide ? "Guía" : "Establecimiento";

  const showOptions: Array<{ value: Show; label: string; count: number }> = [
    { value: "differences", label: "Con diferencia", count: site.differences },
    { value: "pending", label: "Sin observación", count: pendingCount },
    { value: "all", label: "Todos", count: site.rows.length },
    ...GUIDE_STATE_ORDER.filter((state) => counts[state] > 0 || show === state).map((state) => ({ value: state as Show, label: GUIDE_STATE_LABEL[state], count: counts[state] })),
  ];
  const stat = "rounded-xl border border-slate-200 bg-white px-3 py-2.5";
  const statLabel = "text-[10px] font-black uppercase tracking-wider text-slate-400";
  const sectionTitle = "mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500";
  const smallHead = "bg-slate-50 text-[10px] font-black uppercase tracking-wide text-slate-500";

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="2xl"
      title={product ? productName(product.product) : openedGuide ? `Guía ${openedGuide.guide}` : item.name}
      subtitle={product
        ? `${product.product} · ${item.name}`
        : openedGuide
        ? [day(openedGuide.date), openedGuide.reference, item.name].filter(Boolean).join(" · ")
        : `${siteCode(site)} · ${item.microred || "Sin microred"} · ${site.guides.length} ${site.guides.length === 1 ? "guía" : "guías"} del almacén en ${monthLabel.toLowerCase()}`}
      onBack={product ? () => setProductAt(null) : openedGuide ? () => setGuideAt(null) : undefined}
      backLabel={product ? "Volver a los productos" : "Volver a las guías"}
      headerAside={
        <>
          <button type="button" onClick={() => go(-1)} disabled={position <= 0} aria-label={`${unit} anterior`} className={arrow}><ChevronLeft className="h-5 w-5" /></button>
          <span className="hidden whitespace-nowrap text-xs font-semibold text-slate-500 sm:inline">{formatNumber(position + 1)} de {formatNumber(total)}</span>
          <button type="button" onClick={() => go(1)} disabled={position >= total - 1} aria-label={`${unit} siguiente`} className={arrow}><ChevronRight className="h-5 w-5" /></button>
        </>
      }
      footer={product ? (
        <button type="button" onClick={() => setProductAt(null)} className={dialogSecondaryButton}>Volver a los productos</button>
      ) : openedGuide ? (
        <button type="button" onClick={() => setGuideAt(null)} className={dialogSecondaryButton}>Volver a las guías</button>
      ) : (
        <>
          {/* En el teléfono la ventana se cierra con la X de arriba: tres botones no entraban. */}
          <button type="button" onClick={onClose} className={`${dialogSecondaryButton} ${onExportStock ? "hidden md:block" : ""}`}>Cerrar</button>
          {(onExportStock || onExport) && (
            <div className="flex min-w-0 flex-1 items-center gap-2 md:ml-auto md:flex-none">
              {onExportStock && (
                <button
                  type="button"
                  onClick={() => void exportStock()}
                  disabled={exportingStock || noIci}
                  title={noIci ? `Falta importar su ICI de ${monthLabel.toLowerCase()}: sin él no se sabe su stock` : "Saldo de su ICI del mes: consolidado por producto y detallado por lote"}
                  className={`${dialogSecondaryButton} flex items-center gap-2`}
                >
                  {exportingStock ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4 text-teal-600" />}
                  <span className="md:hidden">Stock</span><span className="hidden md:inline">Excel de stock</span>
                </button>
              )}
              {onExport && (
                <button type="button" onClick={() => void exportExcel()} disabled={exporting} className={dialogPrimaryButton}>
                  <Download className="h-4 w-4" />
                  {exporting ? "Preparando..." : "Excel del establecimiento"}
                </button>
              )}
            </div>
          )}
        </>
      )}
    >
      <div ref={topRef} aria-hidden className="h-0 scroll-mt-6" />
      {product ? (
        <div className="space-y-5">
          {!noIci && (
            <div className={`flex gap-3 rounded-2xl border px-4 py-3 text-[13.5px] leading-relaxed [&>svg]:mt-0.5 [&>svg]:h-5 [&>svg]:w-5 [&>svg]:shrink-0 ${STATE_BOX[product.state]}`}>
              {GUIDE_STATE_ICON[product.state]}
              <div className="min-w-0">
                <p className="font-black">{GUIDE_STATE_LABEL[product.state]}. <span className="font-semibold">{GUIDE_STATE_HINT[product.state]}.</span></p>
                <p className="mt-0.5">{explainRow(product, monthLabel.toLowerCase())}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div className={stat}><p className={statLabel}>Salió del almacén</p><p className="mt-0.5 text-lg font-black text-slate-900">{product.sent ? n(product.sent) : "—"}</p></div>
            <div className={stat}><p className={statLabel}>Ingresó en el ICI</p><p className="mt-0.5 text-lg font-black text-slate-900">{noIci ? "—" : product.received ? n(product.received) : "—"}</p></div>
            <div className={stat}><p className={statLabel}>Diferencia</p><p className="mt-0.5 text-lg"><Diff value={round(product.received - product.sent)} state={product.state} muted={noIci} /></p></div>
          </div>

          <section>
            <p className={sectionTitle}>Observación</p>
            <div className="flex flex-col gap-2 md:flex-row">
              <NoteCombobox value={productNote} onChange={setProductNote} onSubmit={saveProductNote} suggestions={suggestions} />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => saveProductNote(productNote)}
                  disabled={!productNote.trim() || productNote.trim() === savedNote}
                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-40 md:flex-none"
                >
                  <Check className="h-4 w-4" /> Guardar
                </button>
                {savedNote && (
                  <button type="button" onClick={() => saveProductNote("")} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-600 hover:bg-slate-50">Quitar</button>
                )}
              </div>
            </div>
          </section>

          <section>
            <p className={sectionTitle}>{product.lots.length === 1 ? "Lote" : `Lotes (${product.lots.length})`}: de qué guía vino cada uno</p>
            {isDesktop ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className={smallHead}>
                    <tr>
                      <th className="px-4 py-2.5">Lote</th>
                      <th className="px-3 py-2.5">Guía del almacén</th>
                      <th className="px-3 py-2.5 text-center">Salió</th>
                      <th className="px-3 py-2.5 text-center">Ingresó</th>
                      <th className="px-3 py-2.5 text-center">Diferencia</th>
                      <th className="px-3 py-2.5 text-center">Estado del lote</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.lots.map((lot) => {
                      const state = guideStateOf(lot.sent, lot.received);
                      const from = lotGuides.get(lot.lot) ?? [];
                      return (
                        <tr key={lot.lot} className="h-12 border-t border-slate-100">
                          <td className="px-4 py-2 font-mono text-[12.5px] text-slate-800">{lot.lot || "Sin lote"}</td>
                          <td className="px-3 py-2 text-[12.5px] text-slate-700">
                            {from.length ? from.map((l, i) => <p key={i}><span className="font-mono">{l.guide}</span> <span className="text-slate-400">del {day(l.date)}</span></p>) : <span className="font-semibold text-violet-700">Sin guía (ingreso manual)</span>}
                          </td>
                          <td className="px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{lot.sent ? n(lot.sent) : "—"}</td>
                          <td className="px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{noIci ? "—" : lot.received ? n(lot.received) : "—"}</td>
                          <td className="px-3 py-2 text-center text-[13px]"><Diff value={round(lot.received - lot.sent)} state={state} muted={noIci} /></td>
                          <td className="px-3 py-2 text-center">{stateChip(state)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-2">
                {product.lots.map((lot) => {
                  const state = guideStateOf(lot.sent, lot.received);
                  const from = lotGuides.get(lot.lot) ?? [];
                  return (
                    <div key={lot.lot} className="rounded-2xl border border-slate-200 bg-white p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-mono text-[13px] font-semibold text-slate-900">Lote {lot.lot || "sin número"}</p>
                        {stateChip(state)}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {from.length ? <>Guía {from.map((l) => `${l.guide} del ${day(l.date)}`).join(", ")}</> : <span className="font-semibold text-violet-700">Sin guía (ingreso manual)</span>}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Salió <b className="text-slate-700">{lot.sent ? n(lot.sent) : "—"}</b> · Ingresó <b className="text-slate-700">{noIci || !lot.received ? "—" : n(lot.received)}</b> · Diferencia <Diff value={round(lot.received - lot.sent)} state={state} muted={noIci} />
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : openedGuide ? (
        <div className="space-y-4">
          {outdatedNotice}
          <div className="grid grid-cols-3 gap-3">
            <div className={stat}><p className={statLabel}>Productos</p><p className="mt-0.5 text-lg font-black text-slate-900">{n(openedGuide.products)}</p></div>
            <div className={stat}><p className={statLabel}>Lotes</p><p className="mt-0.5 text-lg font-black text-slate-900">{n(openedGuide.lines)}</p></div>
            <div className={stat}><p className={statLabel}>Total (S/)</p><p className="mt-0.5 text-lg font-black text-slate-900">{soles(openedGuide.total)}</p></div>
          </div>
          {isDesktop ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <table ref={guideHead.tableRef} className="w-full text-left text-sm">
                <SortableTableHead columns={OPEN_COLUMNS} headSort={openSort.headSort} floating={guideHead.floating} />
                <tbody>
                  {openVisible.map((l, i) => (
                    <tr key={`${l.product}|${l.lot}|${i}`} className="h-14 border-t border-slate-100">
                      <td className="px-3 py-2 text-center"><CodeChip code={l.product} /></td>
                      <td className="px-4 py-2 text-[13.5px] font-semibold text-slate-900">{productName(l.product)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-center font-mono text-xs text-slate-700">{l.lot || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{n(l.quantity)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] text-slate-700">{soles(l.total)}</td>
                      <td className="px-3 py-2 text-center">{stateChip(stateOf.get(l.product))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TablePagination page={openPage} pageSize={guidePageSize} total={openSort.sorted.length} onPageChange={setOpenPage} onPageSizeChange={setGuidePageSize} itemLabel="lotes" />
            </div>
          ) : (
            <div className="space-y-2">
              {openVisible.map((l, i) => (
                <div key={`${l.product}|${l.lot}|${i}`} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-[14px] font-semibold text-slate-900">{productName(l.product)}</p>
                    {stateChip(stateOf.get(l.product))}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    <span className="font-mono">{l.product}</span> · Lote <b className="font-mono text-slate-700">{l.lot || "—"}</b> · Cantidad <b className="text-slate-700">{n(l.quantity)}</b>{l.total !== undefined && <> · S/ <b className="text-slate-700">{soles(l.total)}</b></>}
                  </p>
                </div>
              ))}
              <LoadMoreSentinel hasMore={openMobile.hasMore} onLoadMore={openMobile.loadMore} shown={openMobile.count} total={openSort.sorted.length} itemLabel="lotes" />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {noIci ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-800">
              Falta importar el ICI de {monthLabel.toLowerCase()} de este establecimiento en el SISMED: no se puede comparar. Al importarlo y volver a esta ventana, se revisa solo.
            </p>
          ) : (
            <GuideStateKpis
              counts={counts}
              active={isState(show) ? show : null}
              onToggle={(state) => { setTab("products"); setShow((current) => (current === state ? (site.differences ? "differences" : "all") : state)); }}
            />
          )}

          <UnderlineTabs
            label="Ver"
            value={tab}
            onChange={setTab}
            tabs={[{ id: "products", label: "Productos", count: site.rows.length }, { id: "guides", label: "Guías del almacén", count: lines.length }]}
          />

          {tab === "products" ? (
            <>
              {selected.size > 0 ? (
                // Barra de acciones en lote: reemplaza a la del buscador mientras haya productos marcados,
                // con su mismo aspecto (sin recuadro de color: el usuario lo rechazó).
                <div className="flex flex-col gap-2 md:flex-row md:items-center">
                  <div className="flex items-center justify-between gap-2 md:contents">
                    <p className="shrink-0 whitespace-nowrap text-[13px] font-bold text-slate-700 md:pr-1">{selected.size === 1 ? "1 marcado" : `${formatNumber(selected.size)} marcados`}</p>
                    <button type="button" onClick={cancelBatch} className="h-10 shrink-0 rounded-xl px-3 text-sm font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800 md:order-last">
                      Cancelar
                    </button>
                  </div>
                  <div className="flex min-w-0 flex-1 gap-2">
                    <NoteCombobox value={draft} onChange={setDraft} onSubmit={applyBatch} suggestions={suggestions} inputRef={batchInput} onCancel={cancelBatch} placeholder="Observación para los marcados" />
                    <button type="button" onClick={() => applyBatch(draft)} disabled={!draft.trim()} className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-40">
                      <Check className="h-4 w-4" /> Poner
                    </button>
                    {selectedHaveNote && (
                      <button type="button" onClick={() => applyBatch("")} className="h-10 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-600 hover:bg-slate-50">Quitar</button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <TableSearch value={query} onChange={setQuery} placeholder="Buscar producto, código, lote u observación" />
                  {!noIci && (
                    <CustomSelect
                      size="md"
                      prefix={isDesktop ? "Mostrar" : undefined}
                      value={show}
                      onChange={(v) => setShow((v as Show) || "all")}
                      options={showOptions.map((o) => ({ value: o.value, label: o.label, count: o.count }))}
                      containerClassName={isDesktop ? "w-64 shrink-0" : "w-40 shrink-0"}
                      menuMinWidth={220}
                    />
                  )}
                </div>
              )}

              {sorted.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white">
                  <EmptyState
                    icon={<PackageCheck className="h-6 w-6" />}
                    title={query.trim() ? `Sin resultados para «${query.trim()}»` : show === "pending" ? "Todas las diferencias tienen observación" : isState(show) ? `Ningún producto en «${GUIDE_STATE_LABEL[show]}»` : "Todo lo que envió el almacén ingresó completo"}
                    description={query.trim() ? "Prueba con otro producto, código o lote." : show === "pending" ? "Puede revisarlas en «Con diferencia»." : isState(show) ? "Elija otro estado o «Todos»." : "Cada producto coincide con el ICI del establecimiento."}
                  />
                </div>
              ) : isDesktop ? (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <table ref={tableRef} className="w-full text-left text-sm">
                    <SortableTableHead
                      columns={COLUMNS}
                      headSort={headSort}
                      floating={floating}
                      trailing="Abrir"
                      leading={<Checkbox checked={allShown} indeterminate={!allShown && someShown} onChange={toggleAll} label="Marcar todos los de la lista" />}
                    />
                    <tbody>
                      {rows.map((row) => {
                        const note = noteOf(row.product);
                        const isSelected = selected.has(row.product);
                        return (
                          <tr key={row.product} onClick={() => openProduct(row)} className={`h-14 cursor-pointer border-t border-slate-100 ${isSelected ? "bg-teal-50/70" : "hover:bg-slate-50"}`}>
                            <td className="px-3 py-2 text-center"><Checkbox checked={isSelected} onChange={() => toggle(row.product)} label={`Marcar ${productName(row.product)}`} /></td>
                            <td className="px-4 py-2">
                              <p className="text-[13.5px] font-semibold text-slate-900">{productName(row.product)}</p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-slate-500"><CodeChip code={row.product} /> {guideText(row)}</p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{row.sent ? n(row.sent) : "—"}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{noIci ? "—" : row.received ? n(row.received) : "—"}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-center text-[13px]"><Diff value={round(row.received - row.sent)} state={row.state} muted={noIci} /></td>
                            <td className="px-3 py-2 text-center">{stateChip(row.state)}</td>
                            <td className={`whitespace-nowrap px-3 py-2 text-center text-[12.5px] ${row.lots.length === 1 ? "font-mono text-slate-700" : "font-semibold text-teal-700"}`}>{lotSummary(row)}</td>
                            <td className="px-4 py-2">
                              <p className={`line-clamp-2 max-w-[240px] text-[12.5px] ${note ? "font-semibold text-slate-800" : "text-slate-300"}`}>{note || "—"}</p>
                            </td>
                            <td className="px-2 text-slate-400"><ChevronRight className="h-4 w-4" /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <TablePagination page={page} pageSize={pageSize} total={sorted.length} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="productos" />
                </div>
              ) : (
                <div className="space-y-2">
                  {sorted.length > 1 && (
                    <label className="flex items-center gap-2 px-1 text-[12.5px] font-semibold text-slate-600">
                      <Checkbox checked={allShown} indeterminate={!allShown && someShown} onChange={toggleAll} label="Marcar todos los de la lista" />
                      Marcar los {formatNumber(sorted.length)} de la lista
                    </label>
                  )}
                  {rows.map((row) => {
                    const note = noteOf(row.product);
                    const isSelected = selected.has(row.product);
                    return (
                      <div key={row.product} onClick={() => openProduct(row)} className={`flex cursor-pointer gap-3 rounded-2xl border p-3 shadow-sm ${isSelected ? "border-teal-300 bg-teal-50/70" : "border-slate-200 bg-white"}`}>
                        <span className="pt-0.5"><Checkbox checked={isSelected} onChange={() => toggle(row.product)} label={`Marcar ${productName(row.product)}`} /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 text-[14px] font-semibold text-slate-900">{productName(row.product)}</p>
                            {stateChip(row.state)}
                          </div>
                          <p className="mt-1.5 text-xs text-slate-500">
                            Salió <b className="text-slate-700">{row.sent ? n(row.sent) : "—"}</b> · Ingresó <b className="text-slate-700">{noIci || !row.received ? "—" : n(row.received)}</b> · {lotSummary(row)}
                          </p>
                          {note && <p className="mt-1 text-[12.5px] font-semibold text-slate-800">{note}</p>}
                        </div>
                        <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
                      </div>
                    );
                  })}
                  <LoadMoreSentinel hasMore={mobile.hasMore} onLoadMore={mobile.loadMore} shown={mobile.count} total={sorted.length} itemLabel="productos" />
                </div>
              )}
            </>
          ) : (
            <>
              {outdatedNotice}
              <div className="flex items-center gap-2">
                <TableSearch value={guideQuery} onChange={setGuideQuery} placeholder={isDesktop ? "Buscar guía, producto, código, lote o referencia" : "Buscar"} className="min-w-0 flex-1" />
                <CustomSelect
                  size="md"
                  prefix={isDesktop ? "Ver" : undefined}
                  value={guideView}
                  onChange={(v) => setGuideView((v as GuideView) || "lots")}
                  options={[
                    { value: "lots", label: isDesktop ? "Detallado por lotes" : "Por lote", count: isDesktop ? lines.length : undefined },
                    { value: "guides", label: "Por guía", count: isDesktop ? allGuides.length : undefined },
                  ]}
                  containerClassName={isDesktop ? "w-64 shrink-0" : "w-[124px] shrink-0"}
                  menuMinWidth={220}
                />
                {onExportGuides && guideTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => void exportGuides()}
                    disabled={exportingGuides}
                    aria-label="Descargar en Excel lo que se ve"
                    title="Descargar en Excel lo que se ve"
                    className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                  >
                    {exportingGuides ? <Loader2 className="h-4 w-4 animate-spin text-teal-600" /> : <Download className="h-4 w-4 text-teal-600" />}
                    <span className="hidden sm:inline">Excel</span>
                  </button>
                )}
              </div>
              {guideTotal === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white">
                  <EmptyState icon={<PackageCheck className="h-6 w-6" />} title={guideQuery.trim() ? `Sin resultados para «${guideQuery.trim()}»` : "El almacén no le envió guías este mes"} />
                </div>
              ) : byGuide ? (
                isDesktop ? (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <table ref={guideHead.tableRef} className="w-full text-left text-sm">
                      <SortableTableHead columns={SUMMARY_COLUMNS} headSort={summarySort.headSort} floating={guideHead.floating} trailing="Ver sus lotes" />
                      <tbody>
                        {summaryVisible.map((g) => (
                          <tr key={`${g.guide}|${g.date}`} onClick={() => openGuide(g)} title="Ver la guía" className="h-14 cursor-pointer border-t border-slate-100 transition-colors hover:bg-slate-50">
                            <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] text-slate-700">{day(g.date)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-center font-mono text-[12.5px] font-semibold text-slate-800">{g.guide}</td>
                            <td className="px-4 py-2 text-[13px] text-slate-700">{g.reference || <span className="text-slate-400">—</span>}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{n(g.products)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{soles(g.total)}</td>
                            <td className="w-10 pr-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <TablePagination page={guidePage} pageSize={summaryPageSize} total={summarySort.sorted.length} onPageChange={setGuidePage} onPageSizeChange={setSummaryPageSize} itemLabel="guías" />
                  </div>
                ) : (
                  <div className="space-y-2">
                    {summaryVisible.map((g) => (
                      <button key={`${g.guide}|${g.date}`} type="button" onClick={() => openGuide(g)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm">
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-semibold text-slate-900">Guía <span className="font-mono">{g.guide}</span> <span className="font-normal text-slate-500">· {day(g.date)}</span></p>
                          {g.reference && <p className="mt-0.5 text-[12.5px] text-slate-600">{g.reference}</p>}
                          <p className="mt-1 text-xs text-slate-500">
                            <b className="text-slate-700">{n(g.products)}</b> {g.products === 1 ? "producto" : "productos"} · Total <b className="text-slate-700">{g.total === null ? "—" : `S/ ${soles(g.total)}`}</b>
                          </p>
                        </div>
                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
                      </button>
                    ))}
                    <LoadMoreSentinel hasMore={guideMobile.hasMore} onLoadMore={guideMobile.loadMore} shown={guideMobile.count} total={summarySort.sorted.length} itemLabel="guías" />
                  </div>
                )
              ) : isDesktop ? (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <table ref={guideHead.tableRef} className="w-full text-left text-sm">
                    <SortableTableHead columns={GUIDE_COLUMNS} headSort={guideSort.headSort} floating={guideHead.floating} />
                    <tbody>
                      {guideVisible.map((l, i) => (
                        <tr key={`${l.guide}|${l.product}|${l.lot}|${i}`} className="h-14 border-t border-slate-100">
                          <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] text-slate-700">{day(l.date)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-center font-mono text-[12.5px] text-slate-700">{l.guide}</td>
                          <td className="px-3 py-2 text-center"><CodeChip code={l.product} /></td>
                          <td className="px-4 py-2 text-[13.5px] font-semibold text-slate-900">{productName(l.product)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-center font-mono text-xs text-slate-700">{l.lot || "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-center text-[13px] font-semibold text-slate-800">{n(l.quantity)}</td>
                          <td className="max-w-[210px] px-3 py-2 text-[12.5px] text-slate-600">{l.reference || <span className="text-slate-400">—</span>}</td>
                          <td className="px-3 py-2 text-center">{stateChip(stateOf.get(l.product))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination page={guidePage} pageSize={guidePageSize} total={guideSort.sorted.length} onPageChange={setGuidePage} onPageSizeChange={setGuidePageSize} itemLabel="líneas" />
                </div>
              ) : (
                <div className="space-y-2">
                  {guideVisible.map((l, i) => (
                    <div key={`${l.guide}|${l.product}|${l.lot}|${i}`} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 text-[14px] font-semibold text-slate-900">{productName(l.product)}</p>
                        {stateChip(stateOf.get(l.product))}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500">
                        {day(l.date)} · Guía <b className="font-mono text-slate-700">{l.guide}</b> · Cantidad <b className="text-slate-700">{n(l.quantity)}</b> · Lote <b className="font-mono text-slate-700">{l.lot || "—"}</b>
                      </p>
                      {l.reference && <p className="mt-0.5 text-xs text-slate-500">Referencia: <span className="font-semibold text-slate-700">{l.reference}</span></p>}
                    </div>
                  ))}
                  <LoadMoreSentinel hasMore={guideMobile.hasMore} onLoadMore={guideMobile.loadMore} shown={guideMobile.count} total={guideSort.sorted.length} itemLabel="líneas" />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </ResponsiveDialog>
  );
};
