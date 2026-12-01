import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, Banknote, ChevronRight, ClipboardList, FileWarning, Loader2, MoreHorizontal, PencilLine, Upload,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api } from "../services/api";
import { readImeBook, type ImeBook } from "../services/imeBook";
import { imeMonth, monthName, nextPeriod, periodLabel, periodOf, previousPeriod, totalDebt, type ImeBalances, type ImePeriod } from "../services/imeCalc";
import {
  bookImportRows, depositedOf, imeApi, inputsOf,
  type ImeBookData, type ImeImportResult, type ImeMonthData, type ImeReport, type ImeSiteData, type ImeWebData,
} from "../services/imeStore";
import { getUserJurisdictionScope } from "../services/jurisdictionService";
import { formatSoles } from "../services/numberFormat";
import { ImeEditor } from "./ImeEditor";
import { ImeSummary } from "./ImeSummary";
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

/** «junio y julio 2026», «diciembre 2025 y enero 2026». */
const monthsLabel = (periods: ImePeriod[]) => {
  const byYear = new Map<string, string[]>();
  for (const p of [...periods].sort()) byYear.set(p.slice(0, 4), [...(byYear.get(p.slice(0, 4)) ?? []), monthName(p)]);
  const parts = [...byYear].map(([year, names]) => `${names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : names[0]} ${year}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : parts[0] ?? "";
};

/**
 * Deudas de meses anteriores que se pagaron en el mes: del libro, lo que leyó de MESES
 * REGULARIZADOS; de la web, lo que bajó la deuda respecto del mes anterior.
 */
const debtsPaid = (report: ImeReport, prev: ImeBalances | null): Array<{ period: ImePeriod; amount: number; deducido?: boolean }> => {
  if (report.data.kind === "libro") return (report.data as ImeBookData).pagos ?? [];
  if (!prev) return [];
  const now = new Map(report.balances.deudas.map((d) => [d.period, d.amount]));
  return prev.deudas
    .map((d) => ({ period: d.period, amount: Math.round((d.amount - (now.get(d.period) ?? 0)) * 100) / 100 }))
    .filter((d) => d.amount > 0.004);
};

const dayOf = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : iso);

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

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">{title}</h4>
    {children}
  </div>
);

const Lines: React.FC<{ rows: Array<{ key: string; left: React.ReactNode; right: number }>; empty: string }> = ({ rows, empty }) =>
  rows.length === 0 ? <p className="text-[13.5px] text-slate-500">{empty}</p> : (
    <>
      {rows.map((r) => (
        <p key={r.key} className="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-[13.5px]"><span className="min-w-0">{r.left}</span><b className="shrink-0 tabular-nums">{formatSoles(r.right)}</b></p>
      ))}
    </>
  );

/** Lo registrado en un mes, de la web o del libro, con sus cifras del Anexo 06. */
const MonthDetail: React.FC<{
  report: ImeReport;
  site: { code: string; name: string };
  prev: ImeBalances | null;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
}> = ({ report, site, prev, canEdit, onEdit, onClose }) => {
  const data = report.data;
  const result = prev && data.kind === "web" ? imeMonth(prev, inputsOf(data), report.period) : null;
  const book = data.kind === "libro" ? (data as ImeBookData) : null;
  const web = data.kind === "web" ? (data as ImeWebData) : null;
  const b = report.balances;
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="xl"
      title={`IME de ${periodLabel(report.period)}`}
      subtitle={`${site.name} · ${site.code}`}
      footer={
        <>
          <button type="button" onClick={onClose} className={`${dialogSecondaryButton} ${web && canEdit ? "hidden md:block" : "flex-1 md:flex-none"}`}>Cerrar</button>
          {web && canEdit && (
            <button type="button" onClick={onEdit} className={`${dialogPrimaryButton} md:ml-auto md:flex-none`}><PencilLine className="h-4 w-4" />Corregir</button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[minmax(0,1fr)_20rem] md:p-5">
        <div className="min-w-0 space-y-4">
          <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-500">
            <StatusChip label={STATUS_LABEL[report.source].label} tone={STATUS_LABEL[report.source].tone} />
            {report.source === "web" ? <span>Guardado por {report.updatedByName} el {dayOf(report.updatedAt)}</span> : <span>Importado del libro INFOSISMED</span>}
          </p>
          {web && web.explicaciones.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
              <p className="mb-1 text-[11px] font-black uppercase tracking-wider text-amber-700">Lo que explicó el responsable</p>
              {web.explicaciones.map((e) => <p key={e.code} className="text-[13.5px] text-slate-700">{e.message} <b>— {e.reason}</b></p>)}
            </div>
          )}
          <Section title="Depósitos (T6)">
            <Lines empty={book?.noVenta ? "No hubo venta." : "No depositó este mes."} rows={data.depositos.map((d, i) => ({ key: `${d.numero}-${i}`, left: <>{dayOf(d.fecha)} · <span className="font-mono">{d.numero}</span></>, right: d.importe }))} />
            {result && (
              <div className="mt-2 space-y-0.5 text-[13px]">
                {result.deuda.pagado.map((p) => <p key={p.period} className="text-emerald-700">✓ Pagó {formatSoles(p.amount)} de {periodLabel(p.period)}</p>)}
                {result.deuda.pendientes.map((p) => <p key={p.period} className="font-bold text-red-700">Debe {formatSoles(p.amount)} de {periodLabel(p.period)}</p>)}
              </div>
            )}
          </Section>
          {book && (
            <Section title="Deudas">
              <div className="space-y-0.5 text-[13.5px]">
                {(book.pagos ?? []).map((p) => (
                  <p key={p.period} className="text-emerald-700">
                    ✓ Pagó {formatSoles(p.amount)} de {periodLabel(p.period)}
                    {p.deducido && <span className="text-slate-500"> (el libro no lo anotó: el depósito es justo esa deuda)</span>}
                  </p>
                ))}
                {b.deudas.map((d) => <p key={d.period} className="font-bold text-red-700">Debe {formatSoles(d.amount)} de {periodLabel(d.period)}</p>)}
                {!(book.pagos ?? []).length && !b.deudas.length && <p className="text-slate-500">No debe nada al cerrar el mes.</p>}
              </div>
              {book.regularizacion && (
                <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600"><span className="font-bold">El libro dice:</span> {book.regularizacion}</p>
              )}
            </Section>
          )}
          <Section title="Boletas">
            <p className="text-[13.5px] text-slate-700">
              {web
                ? (web.boletas.rangos.map((r) => `Serie ${r.serie}: ${r.del} a ${r.al}`).join(" · ") || "Sin ventas") + (web.boletas.anuladas ? ` · ${web.boletas.anuladas} anuladas` : "") + ` · el SISMED tiene ${web.sismed.ventas} ventas`
                : book && book.boletas.al > 0 ? `Serie ${book.boletas.serie}: ${book.boletas.del} a ${book.boletas.al}${book.boletas.anuladas ? ` · ${book.boletas.anuladas} anuladas` : ""}` : "Sin boletas"}
            </p>
          </Section>
          <Section title="Recetas del mes">
            {(() => {
              const r = web ? web.sismed.recetas : book!.emitidas;
              return <p className="text-[13.5px] text-slate-700">Demanda {r.demanda} · SIS {r.sis} · Intervención {r.interv}{r.exoneraciones ? ` · Exoneraciones ${r.exoneraciones}` : ""}</p>;
            })()}
          </Section>
          <Section title="Guías SISMED (abastecimiento)">
            <Lines empty="Ninguna en el mes." rows={(web ? web.sismed.guias : book?.guias ?? []).map((g, i) => ({ key: `${g.numero}-${i}`, left: <>{dayOf(g.fecha)} · <span className="font-mono">{g.numero}</span></>, right: g.importe }))} />
          </Section>
          {data.gastos.length > 0 && (
            <Section title="Bienes y servicios (10 %)">
              <Lines empty="" rows={data.gastos.map((g, i) => ({ key: String(i), left: <>{dayOf(g.fecha)} · {g.detalle} <span className="text-slate-400">{g.documento}</span></>, right: g.importe }))} />
            </Section>
          )}
        </div>
        <div className="self-start overflow-hidden rounded-2xl border border-slate-200">
          {result ? <ImeSummary result={result} /> : (
            <div className="space-y-1 p-4 text-[13.5px]">
              <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Saldos al cierre del mes</p>
              <p className="flex justify-between"><span>Depositado</span><b className="tabular-nums">{formatSoles(depositedOf(data))}</b></p>
              <p className="flex justify-between"><span>Saldo 90 %</span><b className="tabular-nums">{formatSoles(b.saldo90)}</b></p>
              <p className="flex justify-between"><span>Saldo 10 %</span><b className="tabular-nums">{formatSoles(b.saldo10)}</b></p>
              <p className="flex justify-between"><span>Reembolso SIS pendiente</span><b className="tabular-nums">{formatSoles(b.reembolsoSis)}</b></p>
              <p className="flex justify-between"><span>Falta depositar</span><b className={`tabular-nums ${totalDebt(b.deudas) > 0 ? "text-red-600" : ""}`}>{formatSoles(totalDebt(b.deudas))}</b></p>
            </div>
          )}
        </div>
      </div>
    </ResponsiveDialog>
  );
};

/** Importar el historial del libro INFOSISMED: lee el archivo, muestra qué trae y lo carga. */
const ImportDialog: React.FC<{ book: ImeBook; fileName: string; onClose: () => void; onDone: () => void }> = ({ book, fileName, onClose, onDone }) => {
  const rows = useMemo(() => bookImportRows(book), [book]);
  const [done, setDone] = useState<number | null>(null);
  const [result, setResult] = useState<ImeImportResult | null>(null);
  const [error, setError] = useState("");
  const sites = new Set(rows.map((r) => r.code)).size;
  const periods = rows.map((r) => r.period).sort();
  const busy = done !== null && !result && !error;

  const run = async () => {
    setDone(0);
    setError("");
    try {
      const res = await imeApi.importBook(rows, setDone);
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
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{busy ? `Importando ${done} de ${rows.length}…` : "Importar"}
          </button>
        </>
      )}
    >
      <div className="space-y-3 p-4 text-[14.5px] text-slate-700 md:p-6">
        {result ? (
          <>
            <p className="text-[16px] font-bold text-emerald-700">Se importaron {result.imported} meses.</p>
            {result.skippedWeb > 0 && <p>{result.skippedWeb} {result.skippedWeb === 1 ? "mes ya estaba registrado" : "meses ya estaban registrados"} en la web y no se tocaron.</p>}
            {result.outside.length > 0 && <p className="text-amber-800">No son de su jurisdicción y no se importaron: {result.outside.join(", ")}.</p>}
          </>
        ) : (
          <>
            <p>El libro trae <b>{rows.length} meses</b> de <b>{sites} establecimientos</b>, de {periods.length ? periodLabel(periods[0]) : "—"} a {periods.length ? periodLabel(periods[periods.length - 1]) : "—"}.</p>
            <p>Se cargan tal cual, de solo lectura. Si ya estaban, se actualizan; <b>un mes registrado en la web no se toca</b>. Se puede volver a importar cuando el libro tenga más meses.</p>
            {book.orphans > 0 && <p className="text-[13px] text-slate-500">{book.orphans} filas de T6 o guías no tienen su mes en el libro y no se cargan.</p>}
          </>
        )}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 font-semibold text-red-700">{error}</p>}
      </div>
    </ResponsiveDialog>
  );
};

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
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ code: string; site: ImeSiteData } | null>(null);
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
    return data.codes.map((code) => {
      const report = byCode.get(code) ?? null;
      const info = registry.get(code);
      const deudas = report ? report.balances.deudas : [];
      return {
        code,
        name: info?.name || code,
        microred: info?.microred || "",
        report,
        prev: prevBy.get(code)?.balances ?? null,
        status: (report ? report.source : "falta") as Status,
        venta: report?.data.kind === "web" ? (report.data as ImeWebData).sismed.venta : null,
        depositado: report ? depositedOf(report.data) : null,
        debe: report ? totalDebt(deudas) : null,
        meses: deudas.length,
        explicaciones: report?.data.kind === "web" ? (report.data as ImeWebData).explicaciones.length : 0,
      };
    });
  }, [data, registry]);

  const filteredRows = rows.filter((r) =>
    (status === "all" || (status === "deuda" ? (r.debe ?? 0) > 0.004 : r.status === status)) &&
    `${r.name} ${r.code} ${r.microred}`.toLowerCase().includes(search.toLowerCase()),
  );
  const { sorted: filtered, headSort } = useTableSort(filteredRows, {
    name: (r) => r.name, status: (r) => r.status, venta: (r) => r.venta, depositado: (r) => r.depositado, debe: (r) => r.debe, meses: (r) => r.meses,
  });
  useEffect(() => setPage(1), [search, status, period]);
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const mobile = useIncrementalCount(filtered.length, `${search}|${status}|${period}`, 20);

  const registered = rows.filter((r) => r.report).length;
  const deposited = rows.reduce((s, r) => s + (r.depositado ?? 0), 0);
  const withDebt = rows.filter((r) => (r.debe ?? 0) > 0.004);
  const debtTotal = withDebt.reduce((s, r) => s + (r.debe ?? 0), 0);
  const longDebt = withDebt.filter((r) => r.meses >= 3).length;
  const count = (s: string) => rows.filter((r) => r.status === s).length;

  const statusOptions = [
    { value: "all", label: "Todos", count: rows.length },
    { value: "falta", label: STATUS_LABEL.falta.label, count: count("falta") },
    { value: "web", label: STATUS_LABEL.web.label, count: count("web") },
    { value: "libro", label: STATUS_LABEL.libro.label, count: count("libro") },
    { value: "deuda", label: "Con deuda", count: withDebt.length },
  ];

  const periodOptions = useMemo(() => {
    const set = new Set([...(data?.periods ?? []), lastClosedPeriod(), period]);
    return [...set].sort().reverse().map((p) => ({ value: p, label: periodLabel(p) }));
  }, [data, period]);

  const openEditor = async (code: string) => {
    try {
      setEditing({ code, site: await imeApi.site(code) });
      setOpen(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo abrir el IME.");
    }
  };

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

  if (editing) {
    const info = registry.get(editing.code);
    return (
      <ImeEditor
        username={username}
        site={{ code: editing.code, name: info?.name || editing.code }}
        period={period}
        reports={editing.site.reports}
        canEdit={editing.site.canEdit}
        onSaved={() => { setEditing(null); void load(); }}
        onBack={() => setEditing(null)}
      />
    );
  }

  const openRow = rows.find((r) => r.code === open);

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
          <KpiStrip cols="md:grid-cols-3">
            <KpiCard watermark tone="info" icon={<ClipboardList />} label="Registrados" value={`${registered} de ${rows.length}`} progress={rows.length ? registered / rows.length : 0} hint={`${rows.length - registered} faltan`} onClick={() => setStatus(status === "falta" ? "all" : "falta")} active={status === "falta"} />
            <KpiCard watermark tone="success" icon={<Banknote />} label="Depositado en el mes" value={formatSoles(deposited)} hint="suma de los T6" />
            <KpiCard watermark tone="danger" icon={<AlertTriangle />} label="Deuda acumulada" value={formatSoles(debtTotal)} hint={`${withDebt.length === 1 ? "1 establecimiento" : `${withDebt.length} establecimientos`}${longDebt ? ` · ${longDebt} con 3 meses o más` : ""}`} onClick={() => setStatus(status === "deuda" ? "all" : "deuda")} active={status === "deuda"} />
          </KpiStrip>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
            <div className="flex items-center gap-2 border-b border-slate-100 p-3 sm:px-4">
              <TableSearch value={search} onChange={setSearch} placeholder="Buscar establecimiento, código o microred" className="md:min-w-[16rem]" />
              <MobileFilterButton onClick={() => setFiltersOpen(true)} active={status !== "all"} />
              <div className="ml-auto hidden md:block">
                <CustomSelect size="md" prefix="Estado" ariaLabel="Estado" containerClassName="w-60" value={status} onChange={setStatus} options={statusOptions} />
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
                        <TableHeaderCell align="right" sort={headSort("venta")}>Venta del mes</TableHeaderCell>
                        <TableHeaderCell align="right" sort={headSort("depositado")}>Depositado</TableHeaderCell>
                        <TableHeaderCell align="right" sort={headSort("debe")}>Debe</TableHeaderCell>
                        <TableHeaderCell align="center" sort={headSort("meses")}>Sin depositar</TableHeaderCell>
                        <TableHeaderCell align="right"><span className="sr-only">Abrir</span></TableHeaderCell>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pageRows.map((r) => (
                        <tr key={r.code} onClick={() => (r.report ? setOpen(r.code) : data?.canEdit ? void openEditor(r.code) : undefined)} className="h-[58px] cursor-pointer hover:bg-slate-50/80">
                          <td className="px-4 py-2">
                            <p className="font-bold text-slate-800">{r.name}</p>
                            <p className="text-[12px] text-slate-500"><span className="font-mono">{r.code}</span>{r.microred ? ` · ${r.microred}` : ""}</p>
                          </td>
                          <td className="px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusChip label={STATUS_LABEL[r.status].label} tone={STATUS_LABEL[r.status].tone} />
                              {r.explicaciones > 0 && <span title="Trae explicaciones del responsable" className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">con explicación</span>}
                            </div>
                          </td>
                          <td className="px-4 text-right"><Money value={r.venta} /></td>
                          <td className="px-4 text-right"><Money value={r.depositado} /></td>
                          <td className="px-4 text-right"><Money value={r.debe} tone="danger" /></td>
                          <td className="px-4 text-center">{r.report ? <MonthsOwed count={r.meses} /> : <span className="text-slate-300">—</span>}</td>
                          <td className="px-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="establecimientos" />
                </div>
                <div className="divide-y divide-slate-100 md:hidden">
                  {filtered.slice(0, mobile.count).map((r) => (
                    <button key={r.code} type="button" onClick={() => (r.report ? setOpen(r.code) : data?.canEdit ? void openEditor(r.code) : undefined)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-bold text-slate-800">{r.name}</p>
                        <p className="text-[12px] text-slate-500"><span className="font-mono">{r.code}</span>{r.microred ? ` · ${r.microred}` : ""}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                          <StatusChip label={STATUS_LABEL[r.status].label} tone={STATUS_LABEL[r.status].tone} />
                          {r.depositado !== null && <span className="text-slate-600">depositado <b className="tabular-nums">{formatSoles(r.depositado)}</b></span>}
                          {(r.debe ?? 0) > 0.004 && <span className="font-bold text-red-600">debe {formatSoles(r.debe ?? 0)} ({r.meses === 1 ? "1 mes" : `${r.meses} meses`})</span>}
                        </div>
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

      {openRow?.report && (
        <MonthDetail
          report={openRow.report}
          site={{ code: openRow.code, name: openRow.name }}
          prev={openRow.prev}
          canEdit={Boolean(data?.canEdit)}
          onEdit={() => void openEditor(openRow.code)}
          onClose={() => setOpen(null)}
        />
      )}
      <BottomSheet open={filtersOpen} title="Filtros" onClose={() => setFiltersOpen(false)}>
        <SheetGroupTitle first>Estado</SheetGroupTitle>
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
    const byPeriod = new Map(reports.map((r) => [r.period, r]));
    return [...reports]
      .sort((a, b) => b.period.localeCompare(a.period))
      .map((r) => {
        const paid = debtsPaid(r, byPeriod.get(previousPeriod(r.period))?.balances ?? null);
        return {
          report: r, period: r.period, year: r.period.slice(0, 4), source: r.source, depositado: depositedOf(r.data),
          pagado: paid.reduce((sum, p) => sum + p.amount, 0), pagadoDe: monthsLabel(paid.map((p) => p.period)),
          debe: totalDebt(r.balances.deudas), meses: r.balances.deudas.length, debeDe: monthsLabel(r.balances.deudas.map((d) => d.period)),
        };
      });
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
const SiteView: React.FC<{ username: string; site: { code: string; name: string } }> = ({ username, site }) => {
  const [data, setData] = useState<ImeSiteData | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"mes" | "registrados">("mes");
  const [open, setOpen] = useState<ImeReport | null>(null);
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

  const history = [...data.reports].sort((a, b) => b.period.localeCompare(a.period));
  const byPeriod = new Map(data.reports.map((r) => [r.period, r]));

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
        <SiteHistory reports={history} onOpen={setOpen} />
      )}
      {open && (
        <MonthDetail
          report={open}
          site={site}
          prev={byPeriod.get(previousPeriod(open.period))?.balances ?? null}
          canEdit={data.canEdit}
          onEdit={() => { setEditing(open.period); setOpen(null); }}
          onClose={() => setOpen(null)}
        />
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
    return <SiteView username={username} site={{ code, name: registry.get(code)?.name || user?.facilityData?.name || code }} />;
  }
  if (scope.level === "UNGET" || user?.role === "ADMIN") return <SupervisorView username={username} registry={registry} />;
  return <EmptyState icon={<FileWarning className="h-6 w-6" />} title="El IME no es de su nivel" description="Lo registra el responsable de farmacia de cada establecimiento y lo corrige su UNGET." />;
};

export default ImeModule;
