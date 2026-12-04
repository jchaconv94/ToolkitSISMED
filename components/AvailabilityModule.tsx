import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Activity, AlertTriangle, BarChart3, Building2, CalendarClock, CheckCircle2, Download, FileSpreadsheet, History, LayoutDashboard, ListChecks, Loader2, MoreVertical, PackageX, RefreshCw, Repeat2, SearchX, Settings2, TrendingUp, Upload, Warehouse, X,
  PackageCheck,
} from "lucide-react";
import { EMPTY_SITES, availabilitySitesApi, isOutOfAnalysis, type SitesState } from "../services/availabilitySites";
import { AvailabilitySitesDialog, type SiteOption } from "./AvailabilitySitesDialog";
import { useAuth } from "../contexts/AuthContext";
import { useModuleHeaderOverride } from "../contexts/ModuleHeaderContext";
import { getUserJurisdictionScope } from "../services/jurisdictionService";
import { isOnline } from "../services/connectivity";
import { useOnline } from "./ui/useOnline";
import {
  HISTORY_WINDOW, availabilityHistoryApi, backfillMonths, historySeries, indexHistory, isShortWindow, lastMonthsOf, monthsCount, planHistorySave, rowsAtMonth, windowFor,
  type HistoryData, type HistorySavePlan,
} from "../services/availabilityHistory";
import { AvailabilityHistory, type HistoryStatus } from "./AvailabilityHistory";
import { AvailabilityHistorySaveDialog } from "./AvailabilityHistorySaveDialog";
import { userFullName } from "../services/sessionDisplay";
import { api } from "../services/api";
import {
  averageConsumption, buildItems, cutDateOf, essentialRows, groupByIpress, networkItems, summarize, tformdetWithout,
  type EstablishmentInfo, type AvailabilityItem, type AvailabilityReport, type AvailabilityScope, type Lot, type TformdetMonthSheet, type WarehouseItem, type ParsedAvailability, type ParsedTformdet,
} from "../services/availabilityReport";
import { monthFull, monthLabel } from "../services/availabilityExport";
import { exportAvailabilityExcel, exportProductsExcel } from "../services/availabilityExportClient";
import { AvailabilityExportDialog, type AvailabilityExportKind, type ExportSite } from "./AvailabilityExportDialog";
import type { DmeLevel } from "../services/stockStatus";
import { asSupplier, isSeparateSite, lotRiskOf, lotRiskReport, type ProductGap } from "../services/availabilityInsights";
import { availabilityConfigApi, classifyOptionsOf, describeFormula, dmeExcludedCodes, factoryConfig, summaryOptionsOf, vitalCodeSet, type AvailabilityConfig } from "../services/availabilityConfig";
import { AvailabilityConfigDialog } from "./AvailabilityConfigDialog";
import { formatNumber } from "../services/numberFormat";
import { tformdetFromSheet, type TformdetFileResult } from "../services/tformdetFile";
import { availabilityStore, fileSignature } from "../services/availabilityStore";
import { BottomSheet } from "./ui/BottomSheet";
import { ConfirmationDialog } from "./ui/ConfirmationDialog";
import { useIsDesktop } from "./ui/useIsDesktop";
import {
  AbcReport, ConsumptionReport, drawerNav, EstablishmentDetail, EstablishmentsReport, ExpiryReport, GapsReport, OverstockReport, ProductDrawer, ProductGapDrawer, RedistributionReport, SummaryReport, WarehouseReport,
  type PlanEdits, type ReportContext, type ReportTab,
} from "./AvailabilityReports";
import { EssentialAttentionReport } from "./EssentialAttentionReport";

/**
 * Disponibilidad de productos por establecimiento (2026-10-06; tablero rediseñado el
 * 2026-10-07). Se sube la consulta TFORMDET del Toolkit y todo se calcula en el navegador con
 * `services/availabilityReport.ts` y `services/availabilityInsights.ts`.
 *
 * Organización de tablero (Power BI / Looker): el contexto (UNGET, corte, alcance) y Exportar
 * van en la cabecera de la app; los reportes, en pestañas horizontales; los gráficos ocupan
 * todo el ancho, y el detalle se abre encima (establecimiento como página, producto en un
 * panel lateral). Las explicaciones van detrás de un ícono «i».
 */

/** Lectura con SheetJS: respaldo si el lector rápido o el Worker fallan. */
const readSheet = async (file: File): Promise<unknown[][]> => {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { dense: true, cellDates: true, cellNF: false, cellHTML: false, cellText: false, cellStyles: false });
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
};

/** Lee la consulta TFORMDET en segundo plano con el lector rápido; si no se puede, con SheetJS. */
const readTformdetFile = async (file: File): Promise<TformdetFileResult> => {
  if (typeof Worker !== "undefined") {
    const buffer = await file.arrayBuffer();
    const reply = await new Promise<{ ok: boolean; retry?: boolean; message?: string; result?: TformdetFileResult }>((resolve) => {
      let worker: Worker;
      try {
        worker = new Worker(new URL("../services/tformdetReader.worker.ts", import.meta.url), { type: "module" });
      } catch {
        resolve({ ok: false, retry: true });
        return;
      }
      worker.onmessage = (e) => { resolve(e.data); worker.terminate(); };
      worker.onerror = () => { resolve({ ok: false, retry: true }); worker.terminate(); };
      worker.postMessage({ buffer, name: file.name }, [buffer]);
    });
    if (reply.ok && reply.result) return reply.result;
    if (!reply.retry) throw new Error(reply.message || "No se pudo leer el archivo.");
    // Respaldo con SheetJS. Si tampoco puede, se muestra por qué falló el lector rápido: con un
    // archivo muy grande SheetJS devuelve una hoja vacía y el aviso «Suba la consulta TFORMDET»
    // confundía (2026-10-09, TFORMDET de 21 meses).
    try {
      return tformdetFromSheet(await readSheet(file), file.name);
    } catch {
      throw new Error(`No se pudo leer el archivo${reply.message ? ` (${reply.message})` : ""}. Si es un TFORMDET de muchos meses, descárguelo con menos meses (hasta 24).`);
    }
  }
  return tformdetFromSheet(await readSheet(file), file.name);
};

const TABS: Array<{ id: ReportTab; label: string; icon: React.ReactNode }> = [
  { id: "summary", label: "Resumen", icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: "establishments", label: "Establecimientos", icon: <Building2 className="h-4 w-4" /> },
  { id: "gaps", label: "¿Dónde falta?", icon: <SearchX className="h-4 w-4" /> },
  { id: "expiry", label: "Vencimientos", icon: <CalendarClock className="h-4 w-4" /> },
  { id: "consumption", label: "Consumos irregulares", icon: <TrendingUp className="h-4 w-4" /> },
  { id: "abc", label: "Clasificación ABC", icon: <BarChart3 className="h-4 w-4" /> },
  { id: "overstock", label: "Sobrestock", icon: <PackageX className="h-4 w-4" /> },
  { id: "redistribution", label: "Redistribución", icon: <Repeat2 className="h-4 w-4" /> },
  { id: "warehouse", label: "Almacén", icon: <Warehouse className="h-4 w-4" /> },
  { id: "attention", label: "Atención de esenciales", icon: <PackageCheck className="h-4 w-4" /> },
];

/* ---------------------------------------------------------------- Carga de archivos */

const DropZone: React.FC<{
  title: string;
  hint: string;
  optional?: boolean;
  fileName?: string;
  detail?: string;
  onFile: (file: File) => void;
  onClear?: () => void;
  busy?: boolean;
}> = ({ title, hint, optional, fileName, detail, onFile, onClear, busy }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const done = !!fileName;
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
      className={`flex flex-col items-center rounded-2xl border-2 border-dashed p-5 text-center transition-colors md:p-6 ${over ? "border-teal-400 bg-teal-50/60" : done ? "border-emerald-300 bg-emerald-50/50" : "border-slate-300 bg-white"}`}
    >
      <input ref={input} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      <span className={`mb-3 grid h-12 w-12 place-items-center rounded-2xl ${done ? "bg-emerald-100 text-emerald-700" : "bg-teal-50 text-teal-700"}`}>
        {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : done ? <CheckCircle2 className="h-6 w-6" /> : <Upload className="h-6 w-6" />}
      </span>
      <p className="text-[14.5px] font-bold text-slate-900">
        {title}{optional && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-500">Opcional</span>}
      </p>
      <p className="mt-1 max-w-xs text-[12.5px] text-slate-500">{hint}</p>
      {done ? (
        <div className="mt-3 flex max-w-full items-center gap-1.5 rounded-lg bg-white py-1 pl-3 pr-1 text-[12.5px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
          <FileSpreadsheet className="h-4 w-4 shrink-0" /><span className="truncate">{fileName}</span>
          {detail && <span className="shrink-0 text-slate-500">· {detail}</span>}
          {onClear && (
            <button type="button" onClick={onClear} aria-label="Quitar archivo" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X className="h-4 w-4" /></button>
          )}
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={busy} className="mt-4 h-10 rounded-xl border border-teal-200 bg-teal-50 px-4 text-sm font-bold text-teal-700 transition-colors hover:bg-teal-100 disabled:opacity-50">
          Elegir archivo
        </button>
      )}
    </div>
  );
};

/* ---------------------------------------------------------------- Módulo */

export const AvailabilityModule: React.FC = () => {
  const { can, user } = useAuth();
  const isAdmin = user?.role === "ADMIN";

  const [dispFile, setDispFile] = useState<{ name: string; data: ParsedAvailability } | null>(null);
  const [lotsFile, setLotsFile] = useState<{ name: string; data: Map<string, Lot[]> } | null>(null);
  /** Registros del TFORMDET del mes de corte, tal como vienen: van en una hoja del Excel. */
  const [tformdetSheet, setTformdetSheet] = useState<TformdetMonthSheet | null>(null);
  /** Stock de los almacenes (030S05…) al corte: no cuenta en la disponibilidad. */
  const [warehouse, setWarehouse] = useState<WarehouseItem[]>([]);
  const [reading, setReading] = useState<"disp" | "lots" | null>(null);
  const [calculated, setCalculated] = useState(false);
  const [registry, setRegistry] = useState<Map<string, EstablishmentInfo>>(new Map());
  /** De dónde salió el archivo principal y si trae la clasificación de productos. */
  const [source, setSource] = useState<{ kind: "disponibilidad" | "tformdet"; classified: boolean; skipped: string[] } | null>(null);

  const [scope, setScope] = useState<AvailabilityScope>("all");
  const [tab, setTab] = useState<ReportTab>("summary");
  const [eessView, setEessView] = useState<"eess" | "mr">("eess");
  const [level, setLevel] = useState<DmeLevel | "ALL">("ALL");
  const [microred, setMicrored] = useState("ALL");
  const [openCode, setOpenCode] = useState<string | null>(null);
  // Panel abierto y la lista de la tabla de donde se abrió, para pasar al anterior o al siguiente.
  const [productState, setProductState] = useState<{ item: AvailabilityItem; list: AvailabilityItem[] } | null>(null);
  const [gapState, setGapState] = useState<{ gap: ProductGap; list: ProductGap[] } | null>(null);
  const product = productState?.item ?? null;
  const gap = gapState?.gap ?? null;
  const setProduct = (item: AvailabilityItem | null, list?: AvailabilityItem[]) => setProductState((cur) => (item ? { item, list: list ?? cur?.list ?? [] } : null));
  const setGap = (g: ProductGap | null, list?: ProductGap[]) => setGapState((cur) => (g ? { gap: g, list: list ?? cur?.list ?? [] } : null));
  const [actionsOpen, setActionsOpen] = useState(false);
  const isDesktop = useIsDesktop();
  const menuRef = useRef<HTMLDivElement>(null);
  // En escritorio el menú ⋯ es un desplegable: se cierra al hacer clic fuera o con Esc.
  useEffect(() => {
    if (!actionsOpen || !isDesktop) return;
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setActionsOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setActionsOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", onKey); };
  }, [actionsOpen, isDesktop]);
  const [exporting, setExporting] = useState(false);
  const [config, setConfig] = useState<AvailabilityConfig>(() => factoryConfig());
  const [configOpen, setConfigOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  // En el celular la pestaña elegida se desliza a la vista.
  useEffect(() => {
    tabsRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab, calculated, openCode]);

  useEffect(() => {
    availabilityConfigApi.load().then(setConfig);
  }, []);

  useEffect(() => {
    // Nombre, microred y red (UNGET) de cada IPRESS, del registro de Establecimientos: el TFORMDET
    // no trae microred ni red.
    Promise.all([api.getFacilities(), api.getMicroredes().catch(() => []), api.getUngets().catch(() => [])])
      .then(([facilities, microredes, ungets]) => {
        const mr = new Map(microredes.map((m) => [m.id, m]));
        const ug = new Map(ungets.map((u) => [u.id, u.name]));
        setRegistry(new Map(facilities.map((f) => {
          const m = f.microredId ? mr.get(f.microredId) : undefined;
          const unget = f.ungetId || m?.ungetId;
          return [String(f.code).trim(), { name: f.name, type: f.type || "", microred: m?.name || "", red: (unget && ug.get(unget)) || "", ungetId: unget ? String(unget) : undefined, category: f.category || "" }];
        })));
      })
      .catch(() => undefined);
  }, []);

  // El TFORMDET se guarda en este equipo (IndexedDB, por usuario): al volver al módulo o recargar
  // la página aparece calculado, sin subirlo otra vez (pedido del usuario del 2026-10-08).
  const storeUser = user?.username || "";
  const [stored, setStored] = useState<{ name: string; savedAt: string } | null>(null);
  const [restoring, setRestoring] = useState(true);
  /** El archivo completo: si trae más de 12 meses, los anteriores llenan el historial hacia atrás. */
  const [fullData, setFullData] = useState<ParsedTformdet | null>(null);
  const applyFile = (name: string, data: TformdetFileResult["data"], last: TformdetFileResult["last"]) => {
    setFullData(data);
    // El reporte del mes siempre con los últimos 12 meses de consumo.
    setDispFile({ name, data: lastMonthsOf(data) });
    setLotsFile({ name, data: data.lots });
    setTformdetSheet(last);
    setWarehouse(data.warehouse ?? []);
    setSource({ kind: "tformdet", classified: data.hasClassification, skipped: data.skippedCodes });
    if (!data.hasClassification) setScope("all");
  };
  useEffect(() => {
    let alive = true;
    setRestoring(true);
    availabilityStore.loadFile(storeUser).then((saved) => {
      if (!alive) return;
      if (saved) {
        applyFile(saved.name, saved.data, saved.last);
        setStored({ name: saved.name, savedAt: saved.savedAt });
        setCalculated(true);
      }
      setRestoring(false);
    });
    return () => { alive = false; };
  }, [storeUser]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearFile = () => {
    setDispFile(null); setFullData(null); setCalculated(false); setLotsFile(null); setTformdetSheet(null); setWarehouse([]); setSource(null); setStored(null);
    availabilityStore.clear(storeUser);
  };

  // Historial (2026-10-09): es la pantalla principal; el reporte del mes se abre aparte.
  const [screen, setScreen] = useState<"history" | "report">("history");
  const online = useOnline();
  const scopeInfo = useMemo(() => getUserJurisdictionScope(user), [user]);
  const [historyYear, setHistoryYear] = useState(() => new Date().getFullYear());
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>("loading");
  const [historyError, setHistoryError] = useState<string>();
  const [historyOffline, setHistoryOffline] = useState(false);
  const firstHistoryLoad = useRef(true);
  const loadHistory = useCallback(async (year: number) => {
    const offline = !isOnline();
    try {
      const data = await availabilityHistoryApi.list(storeUser, `${year - 1}01`, `${year}12`);
      setHistory(data);
      setHistoryStatus("ready");
      setHistoryOffline(offline);
      // Al entrar, el año más reciente con algo guardado.
      const latest = Math.max(0, ...data.months.map((m) => Number(m.slice(0, 4))));
      if (firstHistoryLoad.current && latest && latest < year && !data.months.some((m) => m.startsWith(String(year)))) setHistoryYear(latest);
    } catch (e: any) {
      const message = e?.message || "";
      setHistory(null);
      setHistoryError(message);
      setHistoryStatus(/Falta instalar/.test(message) ? "missing-sql" : "error");
      // Sin internet y sin copia del historial: directo al reporte del mes, que funciona sin internet.
      if (offline && firstHistoryLoad.current) setScreen("report");
    } finally {
      firstHistoryLoad.current = false;
    }
  }, [storeUser]);
  useEffect(() => { loadHistory(historyYear); }, [historyYear, loadHistory]);
  const historyYears = useMemo(() => {
    const set = new Set([new Date().getFullYear(), historyYear, ...(history?.months ?? []).map((m) => Number(m.slice(0, 4)))]);
    return [...set].sort((a, b) => b - a);
  }, [history, historyYear]);
  // Guarda en el historial quien tiene la acción y es de una UNGET o de la DIRESA (el servidor lo vuelve a comprobar).
  // Sin el SQL del historial, el botón no se ofrece: no podría guardar.
  const canSaveHistory = can("AVAILABILITY", "saveHistory") && (scopeInfo.level === "GLOBAL" || scopeInfo.level === "UNGET") && historyStatus !== "missing-sql";
  const [savePlan, setSavePlan] = useState<HistorySavePlan | null>(null);
  /** Meses anteriores que se pueden llenar con el mismo archivo, y si se van a guardar. */
  const [backfill, setBackfill] = useState<Array<{ plan: HistorySavePlan; selected: boolean }>>([]);
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);

  /**
   * Aviso al leer un TFORMDET con menos de 12 meses de consumo (2026-11-05, pedido del usuario: el
   * archivo se cargaba sin decir nada y recién el historial se quejaba). Solo avisa: una UNGET o
   * un establecimiento que recién empieza en el SISMED tiene pocos meses y debe poder ver su reporte.
   */
  const [shortNotice, setShortNotice] = useState<{ name: string; months: string[] } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const handleDispFile = async (file: File) => {
    setReading("disp");
    setShortNotice(null);
    try {
      // Solo la consulta TFORMDET del Toolkit (uno o varios meses): trae consumo, stock y lotes.
      const { data, last } = await readTformdetFile(file);
      applyFile(file.name, data, last);
      setCalculated(false);
      if (isShortWindow(data.months)) setShortNotice({ name: file.name, months: data.months });
      const savedAt = new Date().toISOString();
      const ok = await availabilityStore.saveFile(storeUser, { name: file.name, savedAt, data, last });
      setStored(ok ? { name: file.name, savedAt } : null);
      if (!ok) toast.error("No se pudo guardar el archivo en este equipo: habrá que subirlo otra vez al recargar.");
    } catch (e: any) {
      toast.error(e?.message || "No se pudo leer el archivo.");
    } finally {
      setReading(null);
    }
  };

  // Establecimientos fuera del análisis: una sola lista por jurisdicción, en Supabase (2026-10-10,
  // «igualito como se manejan los establecimientos»). Los C.S.M.C. van fuera por omisión.
  const [sites, setSites] = useState<SitesState>(EMPTY_SITES);
  const loadSites = useCallback(async () => {
    const offline = !isOnline();
    try {
      const { decisions, canEdit } = await availabilitySitesApi.list(storeUser);
      setSites({ decisions, canEdit: canEdit && !offline, status: "ready", offline });
    } catch (e: any) {
      setSites({ decisions: new Map(), canEdit: false, status: /Falta instalar/.test(e?.message || "") ? "missing-sql" : "error", offline });
    }
  }, [storeUser]);
  // Al abrir y al volver la conexión (sin internet se usa la última copia).
  useEffect(() => { if (online || sites.status === "loading") loadSites(); }, [online, loadSites]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sitesOpen, setSitesOpen] = useState(false);
  const applySites = async (changes: Array<[string, boolean | null]>): Promise<boolean> => {
    if (!changes.length) return true;
    try {
      const result = await availabilitySitesApi.save(changes);
      await loadSites();
      const rejected = result?.rejected ?? [];
      if (rejected.length) toast.warning(`${rejected.length === 1 ? "Un establecimiento no se cambió" : `${rejected.length} establecimientos no se cambiaron`}: no ${rejected.length === 1 ? "es" : "son"} de su jurisdicción (${rejected.join(", ")}).`);
      else toast.success("Listo: el cambio vale para todos los que ven estos establecimientos.");
      return true;
    } catch (e: any) {
      toast.error(e?.message || "No se pudo guardar la lista.");
      return false;
    }
  };
  const isOut = useCallback((code: string, name?: string) => isOutOfAnalysis(code, registry.get(code)?.name || name, sites.decisions), [registry, sites.decisions]);

  // Filas por IPRESS (las farmacias sumadas): no dependen de la fórmula. Las de los establecimientos
  // fuera del análisis van aparte.
  const baseRows = useMemo(() => {
    if (!dispFile || !calculated) return null;
    const rows = dispFile.data.rows.map((r) => {
      if (r.microred && r.red) return r;
      const info = registry.get(r.ipressCode);
      return info ? { ...r, microred: r.microred || info.microred || "", red: r.red || info.red || "", category: r.category || info.category || "" } : r;
    });
    const ipress = groupByIpress(rows, (code) => registry.get(code)?.name);
    const outCodes = new Set(ipress.filter((r) => isOut(r.code, r.name)).map((r) => r.code));
    // Cada farmacia o puesto comunal con su nombre del registro, si está registrado.
    const pharmacy = dispFile.data.hasPharmacies ? rows.map((r) => (r.code !== r.ipressCode && registry.get(r.code)?.name ? { ...r, name: registry.get(r.code)!.name! } : r)) : null;
    return {
      ipress: ipress.filter((r) => !outCodes.has(r.code)),
      pharmacy: pharmacy?.filter((r) => !outCodes.has(r.ipressCode)) ?? null,
      outIpress: ipress.filter((r) => outCodes.has(r.code)),
      outPharmacy: pharmacy?.filter((r) => outCodes.has(r.ipressCode)) ?? null,
      sites: [...new Map(ipress.map((r) => [r.code, r.name])).entries()].map(([code, name]) => ({ code, name })),
    };
  }, [dispFile, calculated, registry, isOut]);

  // Todos los productos y, del mismo cálculo, la DME con los códigos fusionados.
  const vitalCodes = useMemo(() => vitalCodeSet(config.vitals), [config.vitals]);
  // Los meses al vencimiento se cuentan desde el cierre del mes de corte, la fecha del stock (punto E).
  const cutKey = dispFile?.data.months?.[dispFile.data.months.length - 1];
  const asOf = useMemo(() => cutDateOf(cutKey), [cutKey]);
  const computed = useMemo(() => {
    if (!baseRows) return null;
    const lots = lotsFile?.data;
    const groups = config.fused.groups;
    // Cada vista con sus límites: la regla de gran volumen puede ir solo en la DME.
    const all = (rows: typeof baseRows.ipress | null) => (rows ? buildItems(rows, lots, asOf, classifyOptionsOf(config.formula, "all")) : null);
    const excluded = dmeExcludedCodes(config.formula);
    const ess = (rows: typeof baseRows.ipress | null) => (rows ? buildItems(essentialRows(rows, groups, excluded), lots, asOf, classifyOptionsOf(config.formula, "essential")) : null);
    return {
      all: all(baseRows.ipress)!,
      essential: ess(baseRows.ipress)!,
      pharmacyAll: all(baseRows.pharmacy),
      pharmacyEssential: ess(baseRows.pharmacy),
      outAll: all(baseRows.outIpress)!,
      outEssential: ess(baseRows.outIpress)!,
      outPharmacyAll: all(baseRows.outPharmacy),
      outPharmacyEssential: ess(baseRows.outPharmacy),
    };
  }, [baseRows, lotsFile, config.formula, config.fused, asOf]);

  const ipressItems = useMemo<AvailabilityItem[]>(() => (computed ? (scope === "all" ? computed.all : computed.essential) : []), [computed, scope]);
  const pharmacyItems = computed ? (scope === "all" ? computed.pharmacyAll : computed.pharmacyEssential) : null;
  const outItems = useMemo<AvailabilityItem[]>(() => (computed ? (scope === "all" ? computed.outAll : computed.outEssential) : []), [computed, scope]);
  const outPharmacyItems = computed ? (scope === "all" ? computed.outPharmacyAll : computed.outPharmacyEssential) : null;
  // Ítems de cada farmacia (F01, F02…) por establecimiento y producto: el riesgo de vencimiento
  // se calcula por farmacia, con sus propios lotes y su propio CPA.
  const pharmacyIndex = useMemo(() => {
    const m = new Map<string, AvailabilityItem[]>();
    for (const it of [...(pharmacyItems ?? []), ...(outPharmacyItems ?? [])]) {
      if (it.code === it.ipressCode) continue;
      const k = `${it.ipressCode}|${it.medCode}`;
      const list = m.get(k);
      if (list) list.push(it); else m.set(k, [it]);
    }
    return m;
  }, [pharmacyItems, outPharmacyItems]);
  /**
   * Unidades para el riesgo de vencimiento de un establecimiento con farmacias (2026-10-07):
   * los puestos comunales (y las F02+ sin tipo en el registro, por prudencia) van separados,
   * cada uno con sus lotes y su consumo; la F01 y las farmacias del hospital (tipo FARMACIA)
   * se suman como una sola, porque el stock se mueve entre ellas dentro del mismo local.
   * Una F01 sola (sin farmacias del hospital) con puestos los abastece: su ritmo de salida suma
   * lo que les entrega (OTRAS_SAL, `asSupplier`). En el hospital no se suma, porque ahí las
   * otras salidas de la F01 van sobre todo a sus propias farmacias, que ya están en la unidad.
   */
  const byPharmacy = useCallback((items: AvailabilityItem[]) => items.flatMap((it) => {
    if (it.code !== it.ipressCode) return [it];
    const list = pharmacyIndex.get(`${it.code}|${it.medCode}`);
    if (!list?.length) return [it];
    const separate = list.filter((p) => isSeparateSite(p.code, registry.get(p.code)?.type));
    if (!separate.length) return [it];
    const hospital = list.filter((p) => !separate.includes(p));
    if (hospital.length <= 1) return [...separate, ...hospital.map(asSupplier)];
    const consumption = it.consumption.map((_, i) => hospital.reduce((a, p) => a + (p.consumption[i] || 0), 0));
    const merged: AvailabilityItem = {
      ...hospital[0],
      code: it.ipressCode,
      name: `${it.name} · farmacias ${hospital.map((p) => p.code.slice(5)).join(", ")}`,
      consumption,
      stock: hospital.reduce((a, p) => a + p.stock, 0),
      cpa: averageConsumption(consumption),
      lots: hospital.flatMap((p) => p.lots).sort((a, b) => (a.expiry?.getTime() ?? Infinity) - (b.expiry?.getTime() ?? Infinity)),
    };
    return [...separate, merged];
  }), [pharmacyIndex, registry]);
  // Disponibilidad de cada farmacia y puesto comunal (F01, F02…), para abrir un establecimiento por farmacia.
  const pharmacyReport = useMemo(() => (pharmacyItems ? summarize(pharmacyItems, summaryOptionsOf(config.formula, scope, vitalCodes)) : null), [pharmacyItems, config.formula, scope, vitalCodes]);
  // Cambios al plan de redistribución, guardados por archivo y vista.
  const [planEdits, setPlanEdits] = useState<PlanEdits>({});
  const report = useMemo(() => summarize(ipressItems, summaryOptionsOf(config.formula, scope, vitalCodes)), [ipressItems, config.formula, scope, vitalCodes]);
  // Los de fuera del análisis, con su propio cálculo: se ven aparte y se pueden abrir.
  const outReport = useMemo(() => summarize(outItems, summaryOptionsOf(config.formula, scope, vitalCodes)), [outItems, config.formula, scope, vitalCodes]);
  const outPharmacyReport = useMemo(() => (outPharmacyItems ? summarize(outPharmacyItems, summaryOptionsOf(config.formula, scope, vitalCodes)) : null), [outPharmacyItems, config.formula, scope, vitalCodes]);
  // Los de fuera del análisis no cuentan en la disponibilidad (porcentajes, niveles, microredes y
  // UNGET), pero sí aparecen en los demás reportes y en el Excel: vencimientos, sobrestock,
  // redistribución, almacén… (pedido del usuario, 2026-10-13). Estos llevan también sus productos;
  // sus cifras de disponibilidad siguen siendo las de `report`.
  const opsReport = useMemo<AvailabilityReport>(() => (outReport.items.length ? { ...report, items: [...report.items, ...outReport.items] } : report), [report, outReport]);
  const opsPharmacy = useMemo(() => (pharmacyReport && outPharmacyReport?.items.length ? { ...pharmacyReport, items: [...pharmacyReport.items, ...outPharmacyReport.items] } : pharmacyReport), [pharmacyReport, outPharmacyReport]);
  // Los cambios al plan se guardan junto al archivo; si cambian los datos o la vista, se recuperan
  // los de esa combinación (o ninguno).
  const planSignature = stored ? `${fileSignature(stored)}|${scope}` : "";
  const [planLoaded, setPlanLoaded] = useState("");
  useEffect(() => {
    setPlanEdits({});
    setPlanLoaded("");
    if (!planSignature) return;
    let alive = true;
    availabilityStore.loadPlan(storeUser, planSignature).then((saved) => {
      if (!alive) return;
      if (saved) setPlanEdits(saved as PlanEdits);
      setPlanLoaded(planSignature);
    });
    return () => { alive = false; };
  }, [report, planSignature, storeUser]);
  useEffect(() => {
    if (!planSignature || planLoaded !== planSignature) return;
    const t = window.setTimeout(() => availabilityStore.savePlan(storeUser, planSignature, planEdits), 400);
    return () => window.clearTimeout(t);
  }, [planEdits, planSignature, planLoaded, storeUser]);
  const otherScope: AvailabilityScope = scope === "all" ? "essential" : "all";
  const otherPct = useMemo(() => {
    const items = computed && (otherScope === "all" || source?.classified !== false) ? (otherScope === "all" ? computed.all : computed.essential) : null;
    return items && items.length ? summarize(items, summaryOptionsOf(config.formula, otherScope, vitalCodes)).pct : null;
  }, [computed, otherScope, source, config.formula, vitalCodes]);

  const months = dispFile?.data.months ?? [];
  const cut = months[months.length - 1];
  /** Menos de 12 meses de consumo: se puede calcular, pero se avisa en la carga y en el reporte. */
  const short = isShortWindow(months);
  const needed = cut ? windowFor(cut) : null;

  const historyOptions = useMemo(() => ({ rules: { all: config.formula.all, essential: config.formula.essential }, aggregate: config.formula.aggregate, levels: config.formula.levels }), [config.formula]);
  const planPcts = useMemo(() => {
    if (!savePlan) return { all: null, essential: null };
    const idx = indexHistory(savePlan.records);
    return {
      // Igual que el tablero: sin los establecimientos fuera del análisis (sí se guardan).
      all: historySeries(idx, "all", [savePlan.month], (code) => !isOut(code), historyOptions)[0].pct,
      essential: historySeries(idx, "essential", [savePlan.month], (code) => !isOut(code), historyOptions)[0].pct,
    };
  }, [savePlan, historyOptions, isOut]);
  const inScope = (code: string) => scopeInfo.level === "GLOBAL" || (scopeInfo.level === "UNGET" && !!scopeInfo.ungetId && registry.get(code)?.ungetId === String(scopeInfo.ungetId));
  /** Meses anteriores al corte con sus 12 meses de consumo en el archivo, calculados igual que el corte. */
  const backfillPlans = (existing: HistoryData | null): HistorySavePlan[] => {
    if (!fullData || fullData.months.length <= HISTORY_WINDOW) return [];
    const enrich = (r: ParsedTformdet["rows"][number]) => {
      if (r.microred && r.red) return r;
      const info = registry.get(r.ipressCode);
      return info ? { ...r, microred: r.microred || info.microred || "", red: r.red || info.red || "", category: r.category || info.category || "" } : r;
    };
    const base = groupByIpress([...fullData.rows, ...(fullData.dormantRows ?? [])].map(enrich), (code) => registry.get(code)?.name);
    const optsAll = classifyOptionsOf(config.formula, "all");
    const optsEssential = classifyOptionsOf(config.formula, "essential");
    return backfillMonths(fullData.months).map((k) => {
      const month = fullData.months[k];
      const rows = rowsAtMonth(base, k);
      const asOfMonth = cutDateOf(month);
      return planHistorySave({
        month,
        window: HISTORY_WINDOW,
        items: {
          all: buildItems(rows, undefined, asOfMonth, optsAll),
          essential: fullData.hasClassification ? buildItems(essentialRows(rows, config.fused.groups, dmeExcludedCodes(config.formula)), undefined, asOfMonth, optsEssential) : null,
        },
        vitals: vitalCodes,
        nameOf: (code) => registry.get(code)?.name,
        inRegistry: (code) => registry.has(code),
        inScope,
        reported: (code) => !fullData.reportedMonths || !!fullData.reportedMonths[code]?.includes(month),
        existing,
      });
    }).reverse();
  };
  const openSave = async () => {
    if (!computed || !cut || preparing) return;
    setPreparing(true);
    try {
      // Lo ya guardado de esos meses, para avisar qué se reemplaza y de quién.
      const first = fullData && fullData.months.length > HISTORY_WINDOW ? fullData.months[HISTORY_WINDOW - 1] : cut;
      const existing = await availabilityHistoryApi.list(storeUser, first, cut).catch(() => null);
      const reported = (dispFile?.data as Partial<ParsedTformdet> | undefined)?.reportedMonths;
      setSavePlan(planHistorySave({
        month: cut,
        window: months.length,
        // Se guardan todos, también los de fuera del análisis: el historial los aparta al mostrarlos.
        items: { all: [...computed.all, ...computed.outAll], essential: source?.classified === false ? null : [...computed.essential, ...computed.outEssential] },
        vitals: vitalCodes,
        nameOf: (code) => registry.get(code)?.name,
        inRegistry: (code) => registry.has(code),
        inScope,
        reported: (code) => !reported || !!reported[code]?.includes(cut),
        existing,
      }));
      // Por omisión se llenan solo los meses vacíos: lo ya guardado se reemplaza solo si se marca.
      setBackfill(backfillPlans(existing).map((plan) => ({ plan, selected: !plan.previous.length && !plan.blocked && plan.establishments > 0 })));
    } finally {
      setPreparing(false);
    }
  };
  const saveMeta = (sourceCut: string) => ({ subMax: config.formula.subMax, sobreMin: config.formula.sobreMin, truncate: config.formula.truncate, fusedVersion: config.fused.version, sourceCut });
  const capitalMonth = (month: string) => monthFull(month).replace(/^./, (c) => c.toUpperCase());
  const doSave = async () => {
    if (!savePlan || !cut) return;
    setSaving(true);
    const done: string[] = [];
    let rejected = 0;
    try {
      for (const plan of [savePlan, ...backfill.filter((b) => b.selected).map((b) => b.plan)]) {
        const res = await availabilityHistoryApi.save(plan, saveMeta(cut));
        rejected += res?.rejected?.length ?? 0;
        done.push(plan.month);
      }
      toast.success(done.length === 1
        ? `${capitalMonth(savePlan.month)} quedó en el historial: ${formatNumber(savePlan.establishments)} establecimientos.`
        : `Quedaron en el historial ${done.length} meses, de ${monthFull(done[done.length - 1])} a ${monthFull(done[0])}.`);
      if (rejected) toast.warning(`${rejected} establecimientos no se guardaron: fuera de su jurisdicción o fuera del registro.`);
      setSavePlan(null);
      setBackfill([]);
    } catch (e: any) {
      const saved = done.length ? ` Se guardaron: ${done.map(monthFull).join(", ")}.` : "";
      toast.error(`${e?.message || "No se pudo guardar en el historial."}${saved}`);
    } finally {
      setSaving(false);
      if (done.length) loadHistory(historyYear);
    }
  };
  const removeMonth = async (month: string) => {
    try {
      await availabilityHistoryApi.remove(month);
      toast.success(`${capitalMonth(month)} se quitó del historial.`);
      loadHistory(historyYear);
    } catch (e: any) {
      toast.error(e?.message || "No se pudo quitar el mes.");
    }
  };
  const reds = useMemo(() => [...new Set(ipressItems.map((i) => i.red).filter(Boolean))], [ipressItems]);
  const title = reds.length === 1 ? `UNGET ${reds[0]}` : "Todas las redes";
  const levelCounts = useMemo(() => {
    const c: Record<DmeLevel, number> = { OPTIMO: 0, ALTO: 0, REGULAR: 0, BAJO: 0 };
    report.establishments.forEach((e) => c[e.level]++);
    return c;
  }, [report]);

  const mainScroll = useRef(0);
  const scrollMain = (top: number) => { const m = document.querySelector("main"); if (m) m.scrollTop = top; };
  const openEstablishment = (code: string) => {
    mainScroll.current = document.querySelector("main")?.scrollTop ?? 0;
    setGap(null); setProduct(null); setOpenCode(code);
    requestAnimationFrame(() => scrollMain(0));
  };
  // Al cerrar el detalle se vuelve a la misma página de la tabla y al mismo punto de la pantalla.
  const closeEstablishment = () => { setOpenCode(null); requestAnimationFrame(() => scrollMain(mainScroll.current)); };
  const goTab = (t: ReportTab) => { setOpenCode(null); setTab(t); scroller.current?.scrollIntoView({ block: "start" }); };
  const closeProduct = useCallback(() => setProductState(null), []);
  const closeGap = useCallback(() => setGapState(null), []);
  // Un establecimiento fuera del análisis se abre con su propio cálculo.
  const openIsOut = !!openCode && (outReport.establishments.some((e) => e.code === openCode) || !!outPharmacyReport?.establishments.some((e) => e.code === openCode));
  const openEstablishmentName = openCode
    ? (openIsOut
      ? outReport.establishments.find((e) => e.code === openCode) ?? outPharmacyReport?.establishments.find((e) => e.code === openCode)
      : report.establishments.find((e) => e.code === openCode) ?? pharmacyReport?.establishments.find((e) => e.code === openCode))?.name
    : undefined;
  useModuleHeaderOverride(
    screen !== "report" ? null
      : calculated && openCode ? { title: openEstablishmentName || openCode, subtitle: "Disponibilidad", onBack: closeEstablishment }
      : { title: "Reporte del mes", subtitle: "Disponibilidad", onBack: () => setScreen("history") },
  );

  /**
   * Riesgo de vencimiento como lo muestra la web (FEFO por lote, por farmacia o puesto), para el
   * Excel: por establecimiento y por farmacia, «código|producto» → unidades y valor.
   */
  const expiryRiskMap = () => {
    const map: Record<string, { units: number; value: number }> = {};
    const add = (key: string, units: number, value: number) => { const e = map[key] || (map[key] = { units: 0, value: 0 }); e.units += units; e.value += value; };
    for (const r of lotRiskReport(byPharmacy(opsReport.items), asOf).rows) {
      add(`${r.item.ipressCode}|${r.item.medCode}`, r.atRisk, r.value);
      if (r.item.code !== r.item.ipressCode) add(`${r.item.code}|${r.item.medCode}`, r.atRisk, r.value);
    }
    return map;
  };

  /** Profesión de quien genera el reporte, para la portada del Excel. */
  const professionOf = async (): Promise<string | undefined> => {
    const p = user?.personnelData;
    if (!p) return undefined;
    if (p.professionData?.name) return p.professionData.name;
    if (!p.professionId) return undefined;
    const list = await api.getProfessions().catch(() => []);
    return list.find((x) => x.id === p.professionId)?.name;
  };

  /**
   * Exportar (2026-11-06, pedido del usuario): el reporte completo o una sola hoja de productos
   * —por establecimiento, por farmacia o consolidada por red—, sin los establecimientos que se
   * quitaron en la ventana. Los quitados no salen ni cuentan: todo se recalcula sin ellos.
   */
  const [exportOpen, setExportOpen] = useState(false);
  const [exportKind, setExportKind] = useState<AvailabilityExportKind>("full");
  const [exportExcluded, setExportExcluded] = useState<Set<string>>(() => new Set());
  const exportSites = useMemo<ExportSite[]>(() => {
    const multi = new Set([...report.establishments, ...outReport.establishments].map((e) => e.red)).size > 1;
    const of = (e: { code: string; name: string; microred: string; red: string }, outside: boolean): ExportSite => ({
      code: e.code,
      name: e.name,
      group: multi ? `${e.red || "Sin UNGET"} · ${e.microred || "Sin microred"}` : e.microred || "Sin microred",
      outside,
    });
    return [...report.establishments.map((e) => of(e, false)), ...outReport.establishments.map((e) => of(e, true))].sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [report, outReport]);
  // Sin farmacias en el archivo, «por farmacia» no se puede: vuelve al reporte completo.
  const hasPharmacyRows = !!pharmacyItems?.some((i) => i.code !== i.ipressCode);
  const kindNow: AvailabilityExportKind = exportKind === "pharmacies" && !hasPharmacyRows ? "full" : exportKind;
  const runExport = async () => {
    if (kindNow === "full") await handleExport();
    else await handleProductsExport(kindNow);
  };
  const excludedNames = () => exportSites.filter((s) => exportExcluded.has(s.code)).map((s) => s.name);
  const keepSite = (i: { ipressCode: string }) => !exportExcluded.has(i.ipressCode);
  const handleProductsExport = async (kind: Exclude<AvailabilityExportKind, "full">) => {
    if (exporting) return;
    setExporting(true);
    const notice = toast.loading("Generando el Excel…");
    try {
      let items: AvailabilityItem[];
      let expiryRisk: Record<string, { units: number; value: number }>;
      if (kind === "network") {
        // La red suma a todos los que quedan marcados, también a los de fuera del análisis.
        items = networkItems([...ipressItems, ...outItems].filter(keepSite), asOf, classifyOptionsOf(config.formula, scope));
        expiryRisk = {};
        for (const it of items) {
          const rows = lotRiskOf(it, asOf);
          if (rows.length) expiryRisk[`${it.code}|${it.medCode}`] = { units: rows.reduce((a, r) => a + r.atRisk, 0), value: rows.reduce((a, r) => a + r.value, 0) };
        }
      } else {
        items = (kind === "pharmacies" ? [...(pharmacyItems ?? []), ...(outPharmacyItems ?? [])] : opsReport.items).filter(keepSite);
        expiryRisk = expiryRiskMap();
      }
      await exportProductsExcel({
        kind, items, months, scope, title, expiryRisk, excluded: excludedNames(),
        preparedBy: user ? userFullName(user) : undefined,
        preparedByRole: await professionOf(),
      });
      setExportOpen(false);
    } catch (e: any) {
      toast.error(e?.message || "No se pudo generar el Excel.");
    } finally {
      toast.dismiss(notice);
      setExporting(false);
    }
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    const notice = toast.loading("Generando el Excel…");
    try {
      // Sin los establecimientos quitados en la ventana: se recalcula todo sin ellos.
      const trimmed = exportExcluded.size > 0;
      const opts = summaryOptionsOf(config.formula, scope, vitalCodes);
      const inRep = trimmed ? summarize(ipressItems.filter(keepSite), opts) : report;
      const outRep = trimmed ? summarize(outItems.filter(keepSite), opts) : outReport;
      const opsRep = trimmed ? (outRep.items.length ? { ...inRep, items: [...inRep.items, ...outRep.items] } : inRep) : opsReport;
      const otherItems = computed && (otherScope === "all" || source?.classified !== false) ? (otherScope === "all" ? computed.all : computed.essential).filter(keepSite) : null;
      const otherScopePct = trimmed ? (otherItems?.length ? summarize(otherItems, summaryOptionsOf(config.formula, otherScope, vitalCodes)).pct : null) : otherPct;
      const pharmacies = pharmacyItems && outPharmacyItems?.length ? [...pharmacyItems, ...outPharmacyItems] : pharmacyItems;
      await exportAvailabilityExcel({
        report: opsRep, otherScopePct, pharmacyItems: trimmed && pharmacies ? pharmacies.filter(keepSite) : pharmacies, months, scope, title,
        formulaText: describeFormula(config.formula, scope),
        levels: config.formula.levels,
        fusedVersion: config.fused.version,
        source: `${dispFile?.name || ""} (${source?.kind === "tformdet" ? "TFORMDET" : "archivo de disponibilidad"})`,
        preparedBy: user ? userFullName(user) : undefined,
        preparedByRole: await professionOf(),
        rule: scope === "all" ? config.formula.all : config.formula.essential,
        limits: { subMax: config.formula.subMax, sobreMin: config.formula.sobreMin },
        largeVolumeMonths: classifyOptionsOf(config.formula, scope).largeVolumeMonths,
        // Solo los de la lista que están en este reporte (la lista entera son más de 200).
        largeVolumeList: config.formula.largeVolumeList.filter((e) => opsRep.items.some((i) => i.largeVolume && i.medCode === e.code)),
        dmeExcluded: scope === "essential" ? config.formula.dmeExcluded : undefined,
        outside: outRep.establishments,
        aggregate: config.formula.aggregate,
        tformdet: trimmed && tformdetSheet ? tformdetWithout(tformdetSheet, exportExcluded) : tformdetSheet,
        excluded: trimmed ? excludedNames() : undefined,
        warehouse,
        expiryRisk: expiryRiskMap(),
      });
      setExportOpen(false);
    } catch (e: any) {
      toast.error(e?.message || "No se pudo generar el Excel.");
    } finally {
      toast.dismiss(notice);
      setExporting(false);
    }
  };

  const startResults = () => { setTab("summary"); setOpenCode(null); setLevel("ALL"); setMicrored("ALL"); setCalculated(true); };

  // Lista de la ventana «Establecimientos del análisis»: los del TFORMDET y los del historial.
  const siteOptions = useMemo<SiteOption[]>(() => {
    const names = new Map<string, string>();
    for (const s of baseRows?.sites ?? []) names.set(s.code, s.name);
    for (const r of history?.records ?? []) if (!names.has(r.code)) names.set(r.code, r.code);
    const multi = new Set([...names.keys()].map((c) => registry.get(c)?.red || "")).size > 1;
    return [...names].map(([code, name]) => {
      const info = registry.get(code);
      const mr = info?.microred || "Sin microred";
      return { code, name: info?.name || name, group: multi ? `${info?.red || "Sin UNGET"} · ${mr}` : mr, category: info?.category || undefined };
    });
  }, [baseRows, history, registry]);
  const sitesNotice = sites.status === "missing-sql"
    ? isAdmin ? "Falta aplicar SUPABASE_DISPONIBILIDAD_ESTABLECIMIENTOS.sql en Supabase: mientras tanto solo los centros de salud mental van fuera y la lista no se puede cambiar." : "Por ahora solo los centros de salud mental van fuera."
    : sites.status === "error" ? "No se pudo leer la lista: solo los centros de salud mental van fuera."
    : sites.offline ? "Sin conexión: se muestra la última copia guardada en este equipo. Para cambiarla hace falta internet."
    : !sites.canEdit ? "La definen la DIRESA y la UNGET de cada establecimiento." : undefined;
  const sitesDialog = (
    <AvailabilitySitesDialog
      open={sitesOpen}
      onClose={() => setSitesOpen(false)}
      sites={siteOptions}
      decisions={sites.decisions}
      canEditSite={(code) => sites.canEdit && inScope(code)}
      notice={sitesNotice}
      onApply={applySites}
    />
  );

  /* ------------------------------------------------------------ Historial */
  if (screen === "history") {
    const reds = [...new Set((history?.records ?? []).map((r) => registry.get(r.code)?.red).filter(Boolean))];
    return (
      <>
        {sitesDialog}
        <AvailabilityHistory
          isOut={isOut}
          onEditSites={() => setSitesOpen(true)}
          data={history}
          status={historyStatus}
          error={historyError}
          offline={historyOffline}
          registry={registry}
          formula={config.formula}
          scopeTitle={reds.length === 1 ? `UNGET ${reds[0]}` : scopeInfo.level === "GLOBAL" ? "Todas las UNGET" : scopeInfo.label}
          year={historyYear}
          years={historyYears}
          onYear={setHistoryYear}
          onOpenReport={() => setScreen("report")}
          storedReport={dispFile && cut ? monthLabel(cut) : null}
          canRemove={canSaveHistory && online}
          onRemoveMonth={removeMonth}
          isAdmin={isAdmin}
          onConfig={() => setConfigOpen(true)}
        />
        <AvailabilityConfigDialog open={configOpen} onClose={() => setConfigOpen(false)} config={config} onSaved={setConfig} previewRows={baseRows?.ipress ?? null} lots={lotsFile?.data} />
      </>
    );
  }

  // Sin flecha propia: la «volver» de la cabecera de la app sube un nivel (detalle → reporte →
  // historial, con `useModuleHeaderOverride`). Tener las dos repetía lo mismo (pedido del usuario,
  // 2026-10-12, que también pidió quitar la X del detalle del establecimiento).

  /* ------------------------------------------------------------ Pantalla de carga */
  if (restoring && !calculated) {
    return (
      <div className="grid min-h-[40vh] place-items-center">
        <p className="flex items-center gap-2 text-[13px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin text-teal-600" />Abriendo el último TFORMDET guardado en este equipo…</p>
      </div>
    );
  }
  if (!calculated) {
    const d = dispFile?.data;
    const ipressCount = d ? new Set(d.rows.map((r) => r.ipressCode)).size : 0;
    const pharmacyCount = d ? new Set(d.rows.map((r) => r.code)).size : 0;
    return (
      <div className="mx-auto max-w-4xl px-4 pb-24 pt-2 md:px-0 md:pb-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
          <div className="flex items-center gap-3">
            <h2 className="flex-1 text-[18px] font-black text-slate-900">Reporte del mes</h2>
            {isAdmin && (
              <button type="button" onClick={() => setConfigOpen(true)} className="flex h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-slate-700 transition-colors hover:bg-slate-50">
                <Settings2 className="h-4 w-4" />Configuración
              </button>
            )}
          </div>
          <p className="mt-1 text-[13px] text-slate-500">Suba la consulta TFORMDET del Toolkit. Se calcula por producto, establecimiento, microred y UNGET; los medicamentos esenciales salen del mismo cálculo.</p>
          <div className="mt-5">
            <DropZone
              title="Consulta TFORMDET"
              hint="Descárguela del Toolkit de escritorio con 12 meses o más: el reporte usa los últimos 12, y los anteriores sirven para llenar el historial. Los lotes y vencimientos salen del último mes."
              fileName={dispFile?.name}
              detail={d ? `${formatNumber(d.rows.length)} filas` : undefined}
              onFile={handleDispFile}
              onClear={clearFile}
              busy={reading === "disp"}
            />
          </div>
          {reading === "disp" && (
            <p className="mt-3 flex items-center gap-2 text-[12.5px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin text-teal-600" />Leyendo el archivo… un TFORMDET de 12 meses puede tardar medio minuto, y uno de 24 meses, hasta un minuto.</p>
          )}
          {source?.kind === "tformdet" && !source.classified && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Este TFORMDET no trae la clasificación de los productos (MEDTIP, MEDPET, MEDEST): se calcula la disponibilidad de todos los productos, pero no la de medicamentos esenciales. Descárguelo con el <b>Toolkit 2.2.5</b> o posterior.</span>
            </div>
          )}
          {d && cut && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-[12.5px] text-slate-600">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <span>
                Mes de corte: <b className="text-slate-900">{monthLabel(cut)}</b> · consumo de {monthLabel(months[0])} a {monthLabel(cut)} ·{" "}
                {months.length} {months.length === 1 ? "mes" : "meses"} · {d.hasPharmacies ? `${pharmacyCount} farmacias en ${ipressCount} establecimientos` : `${ipressCount} establecimientos`}
                {fullData && fullData.months.length > months.length ? ` · el archivo trae ${fullData.months.length} meses: el reporte usa los últimos ${months.length} y los anteriores sirven para llenar el historial` : ""}
                {source?.skipped.length ? ` · sin contar ${source.skipped.join(", ")} (no son establecimientos)` : ""}
              </span>
            </div>
          )}
          {d && short && needed && (
            <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Este archivo solo trae <b>{monthsCount(months.length)} de consumo</b>. Lo recomendable son {HISTORY_WINDOW}: para el corte de {monthFull(needed.to)}, de {monthFull(needed.from)} a {monthFull(needed.to)}.
                {" "}Se puede calcular igual, pero el consumo promedio sale de {months.length === 1 ? "ese mes" : "esos meses"} y el corte no se puede guardar en el historial.
              </span>
            </div>
          )}
          <div className="mt-5 flex justify-end">
            <button type="button" disabled={!dispFile || !!reading} onClick={startResults} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:w-auto">
              <Activity className="h-4 w-4" />Calcular disponibilidad
            </button>
          </div>
        </div>
        <AvailabilityConfigDialog open={configOpen} onClose={() => setConfigOpen(false)} config={config} onSaved={setConfig} previewRows={null} />
        <input ref={picker} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleDispFile(f); e.target.value = ""; }} />
        {shortNotice && (() => {
          const n = shortNotice.months.length;
          const win = windowFor(shortNotice.months[n - 1]);
          return (
            <ConfirmationDialog
              isOpen
              tone="warning"
              icon={<CalendarClock />}
              title={`Este archivo solo trae ${monthsCount(n)} de consumo`}
              description={`La disponibilidad se calcula con ${HISTORY_WINDOW} meses de consumo. Con menos, el consumo promedio sale de pocos meses, la situación de cada producto puede no ser la real y el corte no se puede guardar en el historial.`}
              confirmLabel="Elegir otro archivo"
              cancelLabel="Continuar con este archivo"
              onConfirm={() => { setShortNotice(null); picker.current?.click(); }}
              onCancel={() => setShortNotice(null)}
            >
              <dl className="space-y-1.5 rounded-xl bg-slate-50 px-4 py-3 text-[13px]">
                <div className="flex items-center gap-2 font-semibold text-slate-800"><FileSpreadsheet className="h-4 w-4 shrink-0 text-teal-700" /><span className="truncate">{shortNotice.name}</span></div>
                <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Trae</dt><dd className="font-semibold text-slate-800">{n === 1 ? monthFull(win.to) : `${monthFull(shortNotice.months[0])} a ${monthFull(win.to)}`}</dd></div>
                <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Lo recomendable</dt><dd className="font-semibold text-slate-800">{monthFull(win.from)} a {monthFull(win.to)}, o más meses</dd></div>
              </dl>
              <p className="mt-3 text-[12.5px] leading-relaxed text-slate-500">Si la UNGET o el establecimiento recién empieza a registrar en el SISMED, se puede continuar con este archivo.</p>
            </ConfirmationDialog>
          );
        })()}
      </div>
    );
  }

  /* ------------------------------------------------------------ Resultados */
  const ctx: ReportContext = {
    report: opsReport,
    pharmacy: opsPharmacy,
    byPharmacy,
    facilityType: (code) => registry.get(code)?.type || undefined,
    months,
    levels: config.formula.levels,
    subMax: config.formula.subMax,
    sobreMin: config.formula.sobreMin,
    asOf,
    hasOutflows: Array.isArray((dispFile?.data as Partial<ParsedTformdet> | undefined)?.outflowColumns),
    warehouse,
    otherPct,
    scopeLabel: scope === "all" ? "todos los productos" : "medicamentos esenciales",
    otherLabel: scope === "all" ? "Medicamentos esenciales (DME)" : "Todos los productos",
    openEstablishment,
    openProduct: (item, list) => setProduct(item, list ?? [item]),
    goTab,
    planEdits,
    setPlanEdits,
    reportTitle: `${title}${cut ? ` · ${monthLabel(cut)}` : ""}`,
    outside: outReport.establishments.length ? outReport : undefined,
    editSites: () => setSitesOpen(true),
  };
  const classifiedOff = source?.classified === false;
  const scopeSwitch = (compact = false) => (
    <div className={`flex rounded-xl bg-slate-100 p-1 ${compact ? "w-full" : ""}`} role="tablist" aria-label="Productos evaluados">
      {([["all", "Todos los productos", "Todos"], ["essential", "Medicamentos esenciales", "Esenciales"]] as const).map(([id, label, short]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={scope === id}
          disabled={id === "essential" && classifiedOff}
          title={id === "essential" && classifiedOff ? "El TFORMDET no trae la clasificación de productos (Toolkit 2.2.5)" : undefined}
          onClick={() => setScope(id)}
          className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-[12.5px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${compact ? "flex-1" : ""} ${scope === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
        >
          <span className="md:hidden">{short}</span><span className="hidden md:inline">{label}</span>
        </button>
      ))}
    </div>
  );
  const actionItems = (
    <>
      {canSaveHistory && cut && (
        <button type="button" onClick={() => { setActionsOpen(false); openSave(); }} disabled={!online || preparing} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-bold text-teal-700 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent">
          {preparing ? <Loader2 className="h-5 w-5 animate-spin" /> : <History className="h-5 w-5" />}<span className="flex-1 text-left">Guardar {monthLabel(cut)} en el historial</span>
          {!online && <span className="text-[12px] font-bold text-slate-400">Necesita internet</span>}
        </button>
      )}
      {can("AVAILABILITY", "export") && (
        <button type="button" onClick={() => { setActionsOpen(false); setExportOpen(true); }} disabled={exporting} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-bold text-teal-700 hover:bg-teal-50 disabled:opacity-60">
          {exporting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}{exporting ? "Generando el Excel…" : "Exportar Excel"}
        </button>
      )}
      {((canSaveHistory && cut) || can("AVAILABILITY", "export")) && <div className="my-1 border-t border-slate-100" />}
      <button type="button" onClick={() => { setActionsOpen(false); setCalculated(false); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-bold text-slate-700 hover:bg-slate-50">
        <RefreshCw className="h-5 w-5" />Cargar otro TFORMDET
      </button>
      <button type="button" onClick={() => { setActionsOpen(false); setSitesOpen(true); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-bold text-slate-700 hover:bg-slate-50">
        <ListChecks className="h-5 w-5" /><span className="flex-1 text-left">Establecimientos del análisis</span>
        {outReport.establishments.length > 0 && <span className="text-[12px] font-bold text-slate-400">{outReport.establishments.length} fuera</span>}
      </button>
      {isAdmin && (
        <button type="button" onClick={() => { setActionsOpen(false); setConfigOpen(true); }} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-bold text-slate-700 hover:bg-slate-50">
          <Settings2 className="h-5 w-5" />Configuración de la fórmula
        </button>
      )}
      <p className="mt-2 border-t border-slate-100 px-3 pt-3 text-[12px] leading-relaxed text-slate-500">{describeFormula(config.formula, scope)}{!config.fromServer && " Configuración de fábrica."}</p>
    </>
  );

  return (
    <div className="pb-24 md:pb-8">
      {/* Título del reporte: UNGET y corte a la izquierda; alcance y ⋯ a la derecha (guardar en el historial, exportar, otro TFORMDET, configuración). */}
      <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-[18px] font-black text-slate-900 md:text-[20px]">{title}</h2>
              {outReport.establishments.length > 0 && (
                <button type="button" onClick={() => setSitesOpen(true)} title="Establecimientos del análisis" className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] font-bold text-slate-600 transition-colors hover:bg-slate-200">
                  <ListChecks className="h-3.5 w-3.5" />{outReport.establishments.length} fuera del análisis
                </button>
              )}
            </div>
            {/* En el teléfono va en dos líneas: cortada se perdía el periodo («(di…»). */}
            <p className="text-[12.5px] leading-snug text-slate-500 md:truncate">
              Datos al corte de <b className="font-bold text-slate-700">{cut ? monthLabel(cut) : "—"}</b> · {months.length} {months.length === 1 ? "mes" : "meses"} de consumo{months.length > 1 ? ` (${monthLabel(months[0])} a ${monthLabel(cut)})` : ""}
              {stored && <span title={`${stored.name} · guardado el ${new Date(stored.savedAt).toLocaleString("es-PE")}`}> · guardado en este equipo</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex-1 md:flex-none">{scopeSwitch(true)}</div>
          <div ref={menuRef} className="relative">
            <button type="button" onClick={() => setActionsOpen(!actionsOpen)} aria-label="Más acciones" title="Más acciones" aria-expanded={actionsOpen} className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border bg-white text-slate-600 transition-colors hover:bg-slate-50 ${actionsOpen ? "border-teal-300 ring-2 ring-teal-500/20" : "border-slate-200"}`}>
              {exporting || preparing ? <Loader2 className="h-4 w-4 animate-spin text-teal-600" /> : <MoreVertical className="h-4 w-4" />}
            </button>
            {isDesktop && actionsOpen && (
              <div role="menu" className="absolute right-0 top-12 z-40 w-[340px] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl animate-in fade-in zoom-in-95 duration-100">
                {actionItems}
              </div>
            )}
          </div>
        </div>
      </div>

      {short && (
        <p className="mb-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Calculado con <b>{monthsCount(months.length)} de consumo</b>; lo recomendable son {HISTORY_WINDOW}. Las situaciones pueden no ser las reales y el corte no se guarda en el historial.
            {" "}<button type="button" onClick={() => setCalculated(false)} className="font-bold text-amber-900 underline underline-offset-2 hover:text-amber-950">Cargar otro TFORMDET</button>
          </span>
        </p>
      )}
      <div ref={scroller} />
      {openCode && <EstablishmentDetail ctx={openIsOut ? { ...ctx, report: outReport, pharmacy: outPharmacyReport, outside: undefined, outsideDetail: true } : ctx} code={openCode} onSwitch={(c) => { setProduct(null); setOpenCode(c); requestAnimationFrame(() => scrollMain(0)); }} />}
      {/* Los reportes siguen montados (ocultos) mientras el detalle está abierto: así conservan página, filtros y búsqueda. */}
      <div className={openCode ? "hidden" : undefined}>
          <nav aria-label="Reportes" data-sticky-top className="sticky -top-2.5 z-20 -mx-3 mb-4 border-b border-slate-200 bg-slate-50 px-3 pt-0.5 sm:-top-3 sm:-mx-5 sm:px-5 2xl:-mx-6 2xl:px-6">
            <div ref={tabsRef} className="hide-scrollbar flex gap-1 overflow-x-auto">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => goTab(t.id)}
                  aria-current={tab === t.id ? "page" : undefined}
                  className={`relative flex h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3 text-[13.5px] font-bold transition-colors ${tab === t.id ? "text-teal-700" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {t.icon}{t.label}
                  {tab === t.id && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-teal-600" />}
                </button>
              ))}
            </div>
          </nav>
          {tab === "summary" && (
            <SummaryReport
              ctx={ctx}
              levelCounts={levelCounts}
              onLevel={(l) => { setLevel(l); setMicrored("ALL"); setEessView("eess"); goTab("establishments"); }}
              onMicrored={(m) => { setMicrored(m); setLevel("ALL"); setEessView("eess"); goTab("establishments"); }}
            />
          )}
          {tab === "establishments" && (
            <EstablishmentsReport ctx={ctx} view={eessView} onView={setEessView} level={level} onLevel={setLevel} microred={microred} onMicrored={setMicrored} levelCounts={levelCounts} />
          )}
          {tab === "gaps" && <GapsReport ctx={ctx} onProduct={(g, list) => setGap(g, list ?? [g])} />}
          {tab === "expiry" && <ExpiryReport ctx={ctx} />}
          {tab === "consumption" && <ConsumptionReport ctx={ctx} />}
          {tab === "abc" && <AbcReport ctx={ctx} onProduct={(g, list) => setGap(g, list ?? [g])} />}
          {tab === "overstock" && <OverstockReport ctx={ctx} />}
          {tab === "redistribution" && <RedistributionReport ctx={ctx} />}
          {tab === "warehouse" && <WarehouseReport ctx={ctx} onProduct={(g, list) => setGap(g, list ?? [g])} />}
          {tab === "attention" && (
            <EssentialAttentionReport
              ctx={ctx}
              items={source?.classified === false || !computed ? [] : [...computed.essential, ...computed.outEssential]}
              cut={cut}
              username={user?.username || ""}
            />
          )}
      </div>

      <ProductGapDrawer ctx={ctx} gap={product ? null : gap} onClose={closeGap} nav={gapState ? drawerNav(gapState.gap, gapState.list, (g) => setGap(g)) : undefined} />
      <ProductDrawer ctx={ctx} item={product} onClose={closeProduct} nav={productState ? drawerNav(productState.item, productState.list, (i) => setProduct(i)) : undefined} />
      <BottomSheet open={actionsOpen && !isDesktop} title="Acciones" onClose={() => setActionsOpen(false)}>
        {actionItems}
      </BottomSheet>
      <AvailabilityConfigDialog
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        config={config}
        onSaved={setConfig}
        previewRows={baseRows?.ipress ?? null}
        lots={lotsFile?.data}
      />
      {sitesDialog}
      <AvailabilityExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        sites={exportSites}
        hasPharmacies={hasPharmacyRows}
        scopeLabel={scope === "all" ? "Todos los productos" : "Medicamentos esenciales (DME)"}
        kind={kindNow}
        onKind={setExportKind}
        excluded={exportExcluded}
        onExcluded={setExportExcluded}
        busy={exporting}
        onExport={runExport}
      />
      <AvailabilityHistorySaveDialog
        open={!!savePlan}
        onClose={() => { setSavePlan(null); setBackfill([]); }}
        plan={savePlan}
        backfill={backfill}
        onToggleBackfill={(month) => setBackfill((list) => list.map((b) => (b.plan.month === month ? { ...b, selected: !b.selected } : b)))}
        pcts={planPcts}
        formula={config.formula}
        monthsInFile={months.length}
        busy={saving}
        onSave={doSave}
      />
    </div>
  );
};

export default AvailabilityModule;
