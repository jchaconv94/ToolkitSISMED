import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, Banknote, ChevronRight, ClipboardList, FileWarning, Loader2, MoreHorizontal, SearchCheck, Upload,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api } from "../services/api";
import { readImeBook, type ImeBook } from "../services/imeBook";
import { nextPeriod, periodLabel, periodOf, previousPeriod, totalDebt, type ImePeriod } from "../services/imeCalc";
import { monthLedger, monthsLabel, reviewMonth } from "../services/imeReview";
import {
  bookImportRows, depositedOf, imeApi,
  type ImeImportResult, type ImeMonthData, type ImeReport, type ImeSiteData, type ImeWebData,
} from "../services/imeStore";
import { getUserJurisdictionScope } from "../services/jurisdictionService";
import { formatSoles } from "../services/numberFormat";
import { ImeEditor } from "./ImeEditor";
import { ImeReview } from "./ImeReview";
import { CustomSelect } from "./ui/CustomSelect";
import { LoadMoreSentinel, useIncrementalCount } from "./ui/IncrementalList";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { TablePagination, usePageSize } from "./ui/TablePagination";
import {
  EmptyState, KpiCard, KpiStrip, MobileFilterButton, SheetGroupTitle, SheetOption, StatusChip, TableHeaderCell, TableSearch, UnderlineTabs, useTableSort, type Tone,
} from "./ui/kit";
import { BottomSheet } from "./ui/BottomSheet";

/**
 * IME de farmacia (docs/IME_FARMACIA.md). El responsable de farmacia entra directo a su IME del
 * mes; sus IME anteriores van en «Registrados». La UNGET ve sus establecimientos de un mes, abre
 * cada IME y lo corrige (queda corregido, no vuelve a la farmacia), e importa el historial del libro
 * INFOSISMED. La DIRESA, la OGESS y la microred no lo ven.
 */

type Status = "falta" | "web" | "libro";
const STATUS_LABEL: Record<Status, { label: string; tone: Tone }> = {
  falta: { label: "Falta registrar", tone: "warning" },
  web: { label: "Registrado", tone: "success" },
  libro: { label: "Del libro", tone: "neutral" },
};

/** El último mes cerrado: el IME de un mes se registra cuando el mes termina. */
const lastClosedPeriod = (now = new Date()) => previousPeriod(periodOf(now.getFullYear(), now.getMonth() + 1));

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type Registry = Map<string, { name: string; microred: string }>;

/** Nombre y microred de cada establecimiento, del registro de Establecimientos. */
const useRegistry = (): Registry => {
  const [registry, setRegistry] = useState<Registry>(new Map());
  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getFacilities(), api.getMicroredes().catch(() => [])])
      .then(([facilities, microredes]) => {
        if (cancelled) return;
        const mr = new Map(microredes.map((m) => [m.id, (m.name || "").trim()]));
        setRegistry(new Map(facilities.map((f) => [String(f.code).trim(), { name: f.name, microred: (f.microredId && mr.get(f.microredId)) || "" }])));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  return registry;
};

const Money: React.FC<{ value: number | null; tone?: "danger" }> = ({ value, tone }) =>
  value === null ? <span className="text-slate-300">—</span> : <span className={`tabular-nums ${tone === "danger" && value > 0.004 ? "font-bold text-red-600" : ""}`}>{formatSoles(value)}</span>;

const MonthsOwed: React.FC<{ count: number }> = ({ count }) =>
  count === 0 ? <span className="text-slate-300">—</span> : (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-bold ${count >= 3 ? "bg-red-100 text-red-700" : count === 2 ? "bg-orange-100 text-orange-700" : "bg-amber-100 text-amber-800"}`}>
      {count === 1 ? "1 mes" : `${count} meses`}
    </span>
  );

/** Importar el historial del libro INFOSISMED: lee el archivo, muestra qué trae y lo carga. */
const ImportDialog: React.FC<{ book: ImeBook; fileName: string; onClose: () => void; onDone: () => void }> = ({ book, fileName, onClose, onDone }) => {
  const rows = useMemo(() => bookImportRows(book), [book]);
  const [done, setDone] = useState<number | null>(null);
  const [step, setStep] = useState<{ done: number; total: number; kind: "import" | "rebalance" } | null>(null);
  const [result, setResult] = useState<ImeImportResult | null>(null);
  const [error, setError] = useState("");
  const sites = new Set(rows.map((r) => r.code)).size;
  const periods = rows.map((r) => r.period).sort();
  const busy = done !== null && !result && !error;

  const run = async () => {
    setDone(0);
    setError("");
    try {
      const res = await imeApi.importBook(rows, (n, total, kind) => { setDone(n); setStep({ done: n, total, kind }); });
      setResult(res);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo importar el libro.");
    }
  };

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      busy={busy}
      title="Importar del libro INFOSISMED"
      subtitle={fileName}
      footer={result ? (
        <button type="button" onClick={onClose} className={`${dialogPrimaryButton} md:ml-auto md:flex-none`}>Listo</button>
      ) : (
        <>
          <button type="button" onClick={onClose} disabled={busy} className={dialogSecondaryButton}>Cancelar</button>
          <button type="button" onClick={run} disabled={busy} className={`${dialogPrimaryButton} md:ml-auto md:flex-none`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{busy ? (step?.kind === "rebalance" ? `Recalculando saldos ${step.done} de ${step.total}…` : `Importando ${done} de ${rows.length}…`) : "Importar"}
          </button>
        </>
      )}
    >
      <div className="space-y-3 p-4 text-[14.5px] text-slate-700 md:p-6">
        {result ? (
          <>
            <p className="text-[16px] font-bold text-emerald-700">Se importaron {result.imported} meses.</p>
            {result.skippedWeb > 0 && <p>{result.skippedWeb} {result.skippedWeb === 1 ? "mes ya estaba registrado" : "meses ya estaban registrados"} en la web y no se tocaron.</p>}
            {result.skippedCorrected > 0 && <p>{result.skippedCorrected} {result.skippedCorrected === 1 ? "mes regularizado" : "meses regularizados"} por la UNGET no se tocaron.</p>}
            {result.outside.length > 0 && <p className="text-amber-800">No son de su jurisdicción y no se importaron: {result.outside.join(", ")}.</p>}
          </>
        ) : (
          <>
            <p>El libro trae <b>{rows.length} meses</b> de <b>{sites} establecimientos</b>, de {periods.length ? periodLabel(periods[0]) : "—"} a {periods.length ? periodLabel(periods[periods.length - 1]) : "—"}.</p>
            <p>Se cargan tal cual. Si ya estaban, se actualizan; <b>un mes registrado en la web o regularizado por la UNGET no se toca</b>. Se puede volver a importar cuando el libro tenga más meses.</p>
            {book.orphans > 0 && <p className="text-[13px] text-slate-500">{book.orphans} filas de T6 o guías no tienen su mes en el libro y no se cargan.</p>}
          </>
        )}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 font-semibold text-red-700">{error}</p>}
      </div>
    </ResponsiveDialog>
  );
};

/**
 * La revisión de la UNGET, establecimiento por establecimiento: la página de `ImeReview` con ‹ ›
 * para pasar al siguiente de la lista (en el orden y con los filtros con que se abrió). Mientras
 * llega el siguiente se queda a la vista el que estaba.
 */
const SupervisorReview: React.FC<{
  username: string;
  registry: Registry;
  codes: string[];
  initialCode: string;
  initialPeriod: ImePeriod;
  onBack: () => void;
  onChanged: () => void;
}> = ({ username, registry, codes, initialCode, initialPeriod, onBack, onChanged }) => {
  const [code, setCode] = useState(initialCode);
  const [period, setPeriod] = useState(initialPeriod);
  const [loaded, setLoaded] = useState<{ code: string; site: ImeSiteData } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (target: string) => {
    setError("");
    try {
      const site = await imeApi.site(target);
      setLoaded({ code: target, site });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el IME.");
    }
  }, []);
  useEffect(() => { void load(code); }, [code, load]);

  if (error && !loaded) {
    return <EmptyState icon={<FileWarning className="h-6 w-6" />} title="No se pudo cargar el IME" description={error} action={<button type="button" onClick={() => void load(code)} className="h-10 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white">Reintentar</button>} />;
  }
  if (!loaded) return <div className="flex h-48 items-center justify-center gap-2 text-sm font-semibold text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-teal-600" />Cargando el IME…</div>;

  const shownCode = loaded.code;
  const index = codes.indexOf(code);
  const info = registry.get(shownCode);
  return (
    <div className={`transition-opacity ${loaded.code !== code ? "pointer-events-none opacity-60" : ""}`}>
      <ImeReview
        key={`${shownCode}-${period}`}
        username={username}
        site={{ code: shownCode, name: info?.name || shownCode, microred: info?.microred }}
        period={period}
        reports={loaded.site.reports}
        supervisor
        canEdit={loaded.site.canEdit}
        onPeriod={setPeriod}
        nav={index >= 0 ? {
          label: `${index + 1} de ${codes.length}`,
          prev: index > 0 ? () => setCode(codes[index - 1]) : undefined,
          next: index < codes.length - 1 ? () => setCode(codes[index + 1]) : undefined,
        } : undefined}
        onBack={onBack}
        onSaved={async () => { await load(shownCode); onChanged(); }}
      />
    </div>
  );
};

const REVIEW_FLAG_MAX = 2;

/** La UNGET (y el ADMIN): sus establecimientos de un mes. */
const SupervisorView: React.FC<{ username: string; registry: Registry }> = ({ username, registry }) => {
  const [period, setPeriod] = useState<ImePeriod>(lastClosedPeriod);
  const [data, setData] = useState<ImeMonthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [menuOpen, setMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reviewing, setReviewing] = useState<{ code: string; codes: string[] } | null>(null);
  const [importing, setImporting] = useState<{ book: ImeBook; fileName: string } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("ime-mes", 20);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await imeApi.month(period));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el IME.");
    } finally {
      setLoading(false);
    }
  }, [period]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const byCode = new Map(data.reports.map((r) => [r.code, r]));
    const prevBy = new Map(data.previous.map((r) => [r.code, r]));
    const today = todayIso();
    return data.codes.map((code) => {
      const report = byCode.get(code) ?? null;
      const prev = prevBy.get(code) ?? null;
      const info = registry.get(code);
      const review = report ? reviewMonth(report, prev, { today }) : null;
      const deudas = review ? review.ledger.deudas : [];
      const web = report?.data.kind === "web" ? (report.data as ImeWebData) : null;
      return {
        code,
        name: info?.name || code,
        microred: info?.microred || "",
        report,
        status: (report ? report.source : "falta") as Status,
        corrected: Boolean(report?.correctedBy),
        venta: web ? web.sismed.venta : null,
        depositado: report ? depositedOf(report.data) : null,
        t6: report ? report.data.depositos.length : 0,
        debe: report ? totalDebt(deudas) : null,
        meses: deudas.length,
        debeDe: monthsLabel(deudas.map((d) => d.period)),
        flags: review?.flags ?? [],
        explicaciones: web ? web.explicaciones.length : 0,
      };
    });
  }, [data, registry]);

  const matches = (r: (typeof rows)[number], value: string) =>
    value === "all" || (value === "deuda" ? (r.debe ?? 0) > 0.004 : value === "revisar" ? r.flags.length > 0 || r.explicaciones > 0 : r.status === value);
  const filteredRows = rows.filter((r) => matches(r, status) && `${r.name} ${r.code} ${r.microred}`.toLowerCase().includes(search.toLowerCase()));
  const { sorted: filtered, headSort } = useTableSort(filteredRows, {
    name: (r) => r.name, status: (r) => r.status, venta: (r) => r.venta, depositado: (r) => r.depositado, debe: (r) => r.debe, revisar: (r) => r.flags.length + r.explicaciones,
  });
  useEffect(() => setPage(1), [search, status, period]);
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const mobile = useIncrementalCount(filtered.length, `${search}|${status}|${period}`, 20);

  const registered = rows.filter((r) => r.report).length;
  const deposited = rows.reduce((s, r) => s + (r.depositado ?? 0), 0);
  const withDebt = rows.filter((r) => (r.debe ?? 0) > 0.004);
  const debtTotal = withDebt.reduce((s, r) => s + (r.debe ?? 0), 0);
  const longDebt = withDebt.filter((r) => r.meses >= 3).length;
  const toReview = rows.filter((r) => matches(r, "revisar")).length;
  const count = (s: string) => rows.filter((r) => matches(r, s)).length;

  const statusOptions = [
    { value: "all", label: "Todos", count: rows.length },
    { value: "revisar", label: "Con algo que revisar", count: toReview },
    { value: "falta", label: STATUS_LABEL.falta.label, count: count("falta") },
    { value: "web", label: STATUS_LABEL.web.label, count: count("web") },
    { value: "libro", label: STATUS_LABEL.libro.label, count: count("libro") },
    { value: "deuda", label: "Con deuda", count: withDebt.length },
  ];

  const periodOptions = useMemo(() => {
    const set = new Set([...(data?.periods ?? []), lastClosedPeriod(), period]);
    return [...set].sort().reverse().map((p) => ({ value: p, label: periodLabel(p) }));
  }, [data, period]);

  const open = (code: string) => setReviewing({ code, codes: filtered.map((r) => r.code) });

  const onBookFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const book = readImeBook(await file.arrayBuffer());
      if (!book.months.length) throw new Error("El libro no trae meses del IME guardados.");
      setImporting({ book, fileName: file.name });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo leer el libro.");
    }
  };

  if (reviewing) {
    return (
      <SupervisorReview
        username={username}
        registry={registry}
        codes={reviewing.codes}
        initialCode={reviewing.code}
        initialPeriod={period}
        onBack={() => setReviewing(null)}
        onChanged={() => void load()}
      />
    );
  }

  const flagsOf = (r: (typeof rows)[number]) => {
    const all = [...r.flags, ...(r.explicaciones ? [r.explicaciones === 1 ? "1 explicación" : `${r.explicaciones} explicaciones`] : [])];
    if (!all.length) {
      if (!r.report) return <span className="text-slate-300">—</span>;
      // Con deuda no es «todo bien»: la deuda ya está en su columna.
      return (r.debe ?? 0) > 0.004 ? <span className="text-[12px] font-semibold text-slate-500">Sin observaciones</span> : <span className="text-[12px] font-bold text-emerald-700">Todo bien</span>;
    }
    return (
      <span className="flex flex-wrap gap-1">
        {all.slice(0, REVIEW_FLAG_MAX).map((f) => <span key={f} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11.5px] font-bold text-amber-800">{f}</span>)}
        {all.length > REVIEW_FLAG_MAX && <span title={all.slice(REVIEW_FLAG_MAX).join(" · ")} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-bold text-slate-600">+{all.length - REVIEW_FLAG_MAX}</span>}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <CustomSelect size="md" prefix="Mes" ariaLabel="Mes" containerClassName="w-60" value={period} onChange={setPeriod} options={periodOptions} searchable />
        {data && <span className="text-[13px] text-slate-500">{data.codes.length} establecimientos</span>}
        {data?.canImport && (
          <div className="relative ml-auto">
            <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-label="Más acciones" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-11 z-20 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                <button type="button" onClick={() => { setMenuOpen(false); fileInput.current?.click(); }} className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50">
                  <Upload className="mt-0.5 h-4 w-4 text-teal-600" />
                  <span><span className="block text-[13px] font-bold text-slate-800">Importar del libro INFOSISMED</span><span className="text-[12px] text-slate-500">Agrega o actualiza los meses del libro</span></span>
                </button>
              </div>
            )}
            <input ref={fileInput} type="file" accept=".xlsm,.xlsx" className="sr-only" onChange={(e) => { void onBookFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        )}
      </div>

      {error ? (
        <EmptyState icon={<FileWarning className="h-6 w-6" />} title="No se pudo cargar el IME" description={error}
          action={<button type="button" onClick={() => void load()} className="h-10 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white">Reintentar</button>} />
      ) : (
        <>
          <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
            <KpiCard watermark tone="info" icon={<ClipboardList />} label="Registrados" value={`${registered} de ${rows.length}`} progress={rows.length ? registered / rows.length : 0} hint={`${rows.length - registered} faltan`} onClick={() => setStatus(status === "falta" ? "all" : "falta")} active={status === "falta"} />
            <KpiCard watermark tone="warning" icon={<SearchCheck />} label="Por revisar" value={toReview} hint="depósitos, boletas o T6 que no cuadran" onClick={() => setStatus(status === "revisar" ? "all" : "revisar")} active={status === "revisar"} />
            <KpiCard watermark tone="success" icon={<Banknote />} label="Depositado en el mes" value={formatSoles(deposited)} hint="suma de los T6" />
            <KpiCard watermark tone="danger" icon={<AlertTriangle />} label="Deuda acumulada" value={formatSoles(debtTotal)} hint={`${withDebt.length === 1 ? "1 establecimiento" : `${withDebt.length} establecimientos`}${longDebt ? ` · ${longDebt} con 3 meses o más` : ""}`} onClick={() => setStatus(status === "deuda" ? "all" : "deuda")} active={status === "deuda"} />
          </KpiStrip>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
            <div className="flex items-center gap-2 border-b border-slate-100 p-3 sm:px-4">
              <TableSearch value={search} onChange={setSearch} placeholder="Buscar establecimiento, código o microred" className="md:min-w-[16rem]" />
              <MobileFilterButton onClick={() => setFiltersOpen(true)} active={status !== "all"} />
              <div className="ml-auto hidden md:block">
                <CustomSelect size="md" prefix="Mostrar" ariaLabel="Mostrar" containerClassName="w-72" value={status} onChange={setStatus} options={statusOptions} />
              </div>
            </div>
            {loading && !data ? (
              <div className="flex h-48 items-center justify-center gap-2 text-sm font-semibold text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-teal-600" />Cargando el IME…</div>
            ) : filtered.length === 0 ? (
              <EmptyState icon={<ClipboardList className="h-6 w-6" />} title={rows.length ? "Ningún establecimiento coincide" : "Sin establecimientos"} description={rows.length ? "Pruebe con otra búsqueda o filtro." : "No hay establecimientos en su jurisdicción."} />
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="w-full text-[13px]">
                    <thead className="bg-slate-50">
                      <tr>
                        <TableHeaderCell sort={headSort("name")}>Establecimiento</TableHeaderCell>
                        <TableHeaderCell sort={headSort("status")}>Estado</TableHeaderCell>
                        <TableHeaderCell align="right" sort={headSort("venta")}>Venta SISMED</TableHeaderCell>
                        <TableHeaderCell align="right" sort={headSort("depositado")}>Depositado</TableHeaderCell>
                        <TableHeaderCell align="right" sort={headSort("debe")}>Debe al cierre</TableHeaderCell>
                        <TableHeaderCell sort={headSort("revisar")}>Revisar</TableHeaderCell>
                        <TableHeaderCell align="right"><span className="sr-only">Abrir</span></TableHeaderCell>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pageRows.map((r) => (
                        <tr key={r.code} onClick={() => open(r.code)} className="h-[58px] cursor-pointer hover:bg-slate-50/80">
                          <td className="px-4 py-2">
                            <p className="font-bold text-slate-800">{r.name}</p>
                            <p className="text-[12px] text-slate-500"><span className="font-mono">{r.code}</span>{r.microred ? ` · ${r.microred}` : ""}</p>
                          </td>
                          <td className="px-4">
                            <div className="flex flex-col items-start gap-1">
                              <StatusChip label={STATUS_LABEL[r.status].label} tone={STATUS_LABEL[r.status].tone} />
                              {r.corrected && <span className="text-[11.5px] font-bold text-teal-700">{r.status === "libro" ? "Regularizado" : "Corregido"} por la UNGET</span>}
                            </div>
                          </td>
                          <td className="px-4 text-right"><Money value={r.venta} /></td>
                          <td className="px-4 py-2 text-right">
                            <Money value={r.depositado} />
                            {r.t6 > 0 && <span className="block text-[11.5px] text-slate-400">{r.t6 === 1 ? "1 T6" : `${r.t6} T6`}</span>}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <Money value={r.debe} tone="danger" />
                            {r.meses > 0 && <span className="block max-w-[14rem] text-[11.5px] text-slate-500">de {r.debeDe}</span>}
                          </td>
                          <td className="px-4 py-2">{flagsOf(r)}</td>
                          <td className="px-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="establecimientos" />
                </div>
                <div className="divide-y divide-slate-100 md:hidden">
                  {filtered.slice(0, mobile.count).map((r) => (
                    <button key={r.code} type="button" onClick={() => open(r.code)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-bold text-slate-800">{r.name}</p>
                        <p className="text-[12px] text-slate-500"><span className="font-mono">{r.code}</span>{r.microred ? ` · ${r.microred}` : ""}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                          <StatusChip label={STATUS_LABEL[r.status].label} tone={STATUS_LABEL[r.status].tone} />
                          {r.depositado !== null && <span className="text-slate-600">depositó <b className="tabular-nums">{formatSoles(r.depositado)}</b></span>}
                          {(r.debe ?? 0) > 0.004 && <span className="font-bold text-red-600">debe {formatSoles(r.debe ?? 0)}</span>}
                        </div>
                        {(r.flags.length > 0 || r.explicaciones > 0) && <div className="mt-1.5">{flagsOf(r)}</div>}
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  ))}
                  <LoadMoreSentinel hasMore={mobile.hasMore} onLoadMore={mobile.loadMore} shown={mobile.count} total={filtered.length} itemLabel="establecimientos" />
                </div>
              </>
            )}
          </div>
        </>
      )}

      <BottomSheet open={filtersOpen} title="Filtros" onClose={() => setFiltersOpen(false)}>
        <SheetGroupTitle first>Mostrar</SheetGroupTitle>
        <div className="space-y-1">
          {statusOptions.map((o) => <SheetOption key={o.value} active={status === o.value} label={o.label} count={o.count} onClick={() => { setStatus(o.value); setFiltersOpen(false); }} />)}
        </div>
      </BottomSheet>
      {importing && <ImportDialog book={importing.book} fileName={importing.fileName} onClose={() => setImporting(null)} onDone={() => void load()} />}
    </div>
  );
};

const HISTORY_SHOW = [
  { value: "all", label: "Todos los meses" },
  { value: "deuda", label: "Con deuda" },
  { value: "libro", label: "Del libro" },
  { value: "web", label: "Registrados en la web" },
] as const;

/** Los IME guardados de un establecimiento: tabla con filtros, orden y páginas; tarjetas en el celular. */
const SiteHistory: React.FC<{ reports: ImeReport[]; onOpen: (report: ImeReport) => void }> = ({ reports, onOpen }) => {
  const [year, setYear] = useState("all");
  const [show, setShow] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("ime-registrados", 12);

  const rows = useMemo(() => {
    const ascending = [...reports].sort((a, b) => a.period.localeCompare(b.period));
    return ascending
      .map((r, i) => {
        // Lo que ese mes pagó de deudas anteriores, desde lo que se debía al cerrar el mes anterior.
        const ledger = monthLedger(i > 0 ? ascending[i - 1].balances.deudas : [], r);
        const paid = ledger.rows.filter((x) => !x.current && x.pago > 0.004);
        return {
          report: r, period: r.period, year: r.period.slice(0, 4), source: r.source, depositado: depositedOf(r.data),
          pagado: paid.reduce((sum, p) => sum + p.pago, 0), pagadoDe: monthsLabel(paid.map((p) => p.period)),
          debe: totalDebt(r.balances.deudas), meses: r.balances.deudas.length, debeDe: monthsLabel(r.balances.deudas.map((d) => d.period)),
        };
      })
      .reverse();
  }, [reports]);
  const matchesShow = (r: (typeof rows)[number], value: string) => value === "all" || (value === "deuda" ? r.debe > 0.004 : r.source === value);
  const years = [...new Set(rows.map((r) => r.year))];
  const byYear = rows.filter((r) => year === "all" || r.year === year);
  const filteredRows = byYear.filter((r) => matchesShow(r, show));
  const { sorted: filtered, headSort } = useTableSort(filteredRows, {
    period: (r) => r.period, source: (r) => r.source, depositado: (r) => r.depositado, pagado: (r) => r.pagado, debe: (r) => r.debe,
  }, { firstDir: { period: "desc" } });
  useEffect(() => setPage(1), [year, show]);
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const mobile = useIncrementalCount(filtered.length, `${year}|${show}`, 12);

  const yearOptions = [{ value: "all", label: "Todos", count: rows.length }, ...years.map((y) => ({ value: y, label: y, count: rows.filter((r) => r.year === y).length }))];
  const showOptions = HISTORY_SHOW.map((o) => ({ value: o.value, label: o.label, count: byYear.filter((r) => matchesShow(r, o.value)).length }));
  const status = (r: (typeof rows)[number]) => STATUS_LABEL[r.source];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
      <div className="flex items-center gap-2 border-b border-slate-100 p-3 sm:px-4">
        <p className="text-[13px] font-semibold text-slate-500">{filtered.length === 1 ? "1 mes" : `${filtered.length} meses`}</p>
        <MobileFilterButton className="ml-auto md:hidden" onClick={() => setFiltersOpen(true)} active={year !== "all" || show !== "all"} />
        <div className="ml-auto hidden gap-2 md:flex">
          <CustomSelect size="md" prefix="Año" ariaLabel="Año" containerClassName="w-40" value={year} onChange={setYear} options={yearOptions} />
          <CustomSelect size="md" prefix="Mostrar" ariaLabel="Mostrar" containerClassName="w-72" value={show} onChange={setShow} options={showOptions} />
        </div>
      </div>
      {filtered.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-6 w-6" />} title="Ningún mes coincide" description="Pruebe con otro año o filtro." />
      ) : (
        <>
          <div className="hidden md:block">
            <table className="w-full text-[13px]">
              <thead className="bg-slate-50">
                <tr>
                  <TableHeaderCell sort={headSort("period")}>Mes</TableHeaderCell>
                  <TableHeaderCell sort={headSort("source")}>Origen</TableHeaderCell>
                  <TableHeaderCell align="right" sort={headSort("depositado")}>Depositado</TableHeaderCell>
                  <TableHeaderCell align="right" sort={headSort("pagado")}>Pagó deudas</TableHeaderCell>
                  <TableHeaderCell align="right" sort={headSort("debe")}>Debe al cierre</TableHeaderCell>
                  <TableHeaderCell align="right"><span className="sr-only">Abrir</span></TableHeaderCell>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.map((r) => (
                  <tr key={r.period} onClick={() => onOpen(r.report)} className="h-[54px] cursor-pointer hover:bg-slate-50/80">
                    <td className="px-4 font-bold capitalize text-slate-800">{periodLabel(r.period)}</td>
                    <td className="px-4"><StatusChip label={status(r).label} tone={status(r).tone} /></td>
                    <td className="px-4 text-right"><Money value={r.depositado} /></td>
                    <td className="px-4 py-2 text-right">
                      {r.pagado > 0.004 ? (
                        <>
                          <span className="tabular-nums font-semibold text-emerald-700">{formatSoles(r.pagado)}</span>
                          <span className="block text-[12px] text-slate-500">de {r.pagadoDe}</span>
                        </>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Money value={r.debe} tone="danger" />
                      {r.meses > 0 && <span className="block text-[12px] text-slate-500">de {r.debeDe}</span>}
                    </td>
                    <td className="px-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="meses" />
          </div>
          <div className="divide-y divide-slate-100 md:hidden">
            {filtered.slice(0, mobile.count).map((r) => (
              <button key={r.period} type="button" onClick={() => onOpen(r.report)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold capitalize text-slate-800">{periodLabel(r.period)}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                    <StatusChip label={status(r).label} tone={status(r).tone} />
                    <span className="text-slate-600">depositó <b className="tabular-nums">{formatSoles(r.depositado)}</b></span>
                    {r.pagado > 0.004 && <span className="text-emerald-700">pagó <b className="tabular-nums">{formatSoles(r.pagado)}</b> de {r.pagadoDe}</span>}
                    {r.debe > 0.004 && <span className="font-bold text-red-600">debe {formatSoles(r.debe)} de {r.debeDe}</span>}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
              </button>
            ))}
            <LoadMoreSentinel hasMore={mobile.hasMore} onLoadMore={mobile.loadMore} shown={mobile.count} total={filtered.length} itemLabel="meses" />
          </div>
        </>
      )}
      <BottomSheet open={filtersOpen} title="Filtros" onClose={() => setFiltersOpen(false)}>
        <SheetGroupTitle first>Año</SheetGroupTitle>
        <div className="space-y-1">
          {yearOptions.map((o) => <SheetOption key={o.value} active={year === o.value} label={o.label} count={o.count} onClick={() => { setYear(o.value); setFiltersOpen(false); }} />)}
        </div>
        <SheetGroupTitle>Mostrar</SheetGroupTitle>
        <div className="space-y-1">
          {showOptions.map((o) => <SheetOption key={o.value} active={show === o.value} label={o.label} count={o.count} onClick={() => { setShow(o.value); setFiltersOpen(false); }} />)}
        </div>
      </BottomSheet>
    </div>
  );
};

/** El responsable de farmacia: su IME del mes y, en otra pestaña, los anteriores. */
const SiteView: React.FC<{ username: string; site: { code: string; name: string; microred?: string } }> = ({ username, site }) => {
  const [data, setData] = useState<ImeSiteData | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"mes" | "registrados">("mes");
  const [viewing, setViewing] = useState<ImePeriod | null>(null);
  const [editing, setEditing] = useState<ImePeriod | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await imeApi.site(site.code));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el IME.");
    }
  }, [site.code]);
  useEffect(() => { void load(); }, [load]);

  // El mes que toca: el que sigue al último guardado, sin pasar del último mes cerrado.
  const pending = useMemo(() => {
    const closed = lastClosedPeriod();
    const periods = (data?.reports ?? []).map((r) => r.period).sort();
    const last = periods[periods.length - 1];
    return !last || last >= closed ? closed : nextPeriod(last);
  }, [data]);

  if (error) return <EmptyState icon={<FileWarning className="h-6 w-6" />} title="No se pudo cargar el IME" description={error} action={<button type="button" onClick={() => void load()} className="h-10 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white">Reintentar</button>} />;
  if (!data) return <div className="flex h-48 items-center justify-center gap-2 text-sm font-semibold text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-teal-600" />Cargando su IME…</div>;

  if (editing) {
    return <ImeEditor username={username} site={site} period={editing} reports={data.reports} canEdit={data.canEdit} onSaved={() => { setEditing(null); void load(); }} onBack={() => setEditing(null)} />;
  }
  if (viewing) {
    return (
      <ImeReview
        key={viewing}
        username={username}
        site={site}
        period={viewing}
        reports={data.reports}
        supervisor={false}
        canEdit={data.canEdit}
        onPeriod={setViewing}
        onBack={() => setViewing(null)}
        onSaved={load}
        onCorrect={() => setEditing(viewing)}
      />
    );
  }

  const history = [...data.reports].sort((a, b) => b.period.localeCompare(a.period));

  return (
    <div className="mx-auto max-w-3xl">
      <UnderlineTabs
        label="IME"
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[{ id: "mes", label: `IME de ${periodLabel(pending)}` }, { id: "registrados", label: "Registrados", count: history.length }]}
      />
      {tab === "mes" ? (
        <ImeEditor key={pending} username={username} site={site} period={pending} reports={data.reports} canEdit={data.canEdit} onSaved={() => void load()} embedded />
      ) : history.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-6 w-6" />} title="Todavía no hay IME" description="Aquí aparecerán sus IME guardados." />
      ) : (
        <SiteHistory reports={history} onOpen={(r) => setViewing(r.period)} />
      )}
    </div>
  );
};

const ImeModule: React.FC = () => {
  const { user } = useAuth();
  const registry = useRegistry();
  const scope = getUserJurisdictionScope(user);
  const username = user?.username ?? "";

  if (scope.level === "IPRESS") {
    const code = (scope.facilityCode || "").slice(0, 5);
    if (!/^\d{5}$/.test(code)) {
      return <EmptyState icon={<FileWarning className="h-6 w-6" />} title="Su usuario no tiene establecimiento" description="Pida que le asignen su establecimiento en Administración → Usuarios." />;
    }
    return <SiteView username={username} site={{ code, name: registry.get(code)?.name || user?.facilityData?.name || code, microred: registry.get(code)?.microred }} />;
  }
  if (scope.level === "UNGET" || user?.role === "ADMIN") return <SupervisorView username={username} registry={registry} />;
  return <EmptyState icon={<FileWarning className="h-6 w-6" />} title="El IME no es de su nivel" description="Lo registra el responsable de farmacia de cada establecimiento y lo corrige su UNGET." />;
};

export default ImeModule;
