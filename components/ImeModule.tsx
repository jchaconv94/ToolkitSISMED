import React, { useMemo, useState } from "react";
import {
  AlertTriangle, Banknote, CheckCircle2, ChevronRight, ClipboardList, FileDown, FileSpreadsheet, MessageSquareWarning,
  MoreHorizontal, PencilLine, Upload,
} from "lucide-react";
import { imeMonth, monthName, periodLabel, totalDebt, type ImeResult } from "../services/imeCalc";
import { IME_MOCK_MONTHS, IME_MOCK_SITES, imeMockHistory, type ImeMockMonth, type ImeStatus } from "../services/imeMock";
import { formatSoles } from "../services/numberFormat";
import { ImeSummary } from "./ImeSummary";
import { ImeWizard } from "./ImeWizard";
import { CustomSelect } from "./ui/CustomSelect";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { KpiCard, KpiStrip, StatusChip, TableHeaderCell, TableSearch, type Tone } from "./ui/kit";

/**
 * IME de farmacia — PROTOTIPO con datos de ejemplo (docs/IME_FARMACIA.md §5, paso 2).
 * Dos vistas: la UNGET ve sus establecimientos de un mes; el responsable de farmacia, su IME del
 * mes y lo que debe. Con `?ime=eess` en la dirección se ve como responsable.
 */
const STATUS_LABEL: Record<ImeStatus, { label: string; tone: Tone }> = {
  falta: { label: "Falta registrar", tone: "warning" },
  enviado: { label: "Por revisar", tone: "notice" },
  observado: { label: "Observado", tone: "danger" },
  aprobado: { label: "Aprobado", tone: "success" },
  libro: { label: "Del libro", tone: "neutral" },
};

const resultOf = (m: ImeMockMonth): ImeResult | null =>
  m.status === "falta"
    ? null
    : imeMonth(m.prev, {
        depositos: m.depositos, ventaSismed: m.sismed.venta, consumoSis: m.sismed.sis, consumoInterv: m.sismed.interv,
        exoneracion90: 0, exoneracion10: 0, guias: m.sismed.guias, gastos: m.gastos, fondos: [],
      }, m.period);

/** Lo que debe al cerrar el mes; si aún no registra, lo que debía al empezar más la venta del mes. */
const debtsOf = (m: ImeMockMonth, r: ImeResult | null) =>
  r ? r.deuda.pendientes : [...m.prev.deudas, ...(m.sismed.venta > 0 ? [{ period: m.period, amount: m.sismed.venta }] : [])];

const Money: React.FC<{ value: number | null; tone?: "danger" }> = ({ value, tone }) =>
  value === null ? <span className="text-slate-300">—</span> : <span className={`tabular-nums ${tone === "danger" && value > 0.004 ? "font-bold text-red-600" : ""}`}>{formatSoles(value)}</span>;

const MonthsOwed: React.FC<{ count: number }> = ({ count }) =>
  count === 0 ? <span className="text-slate-300">—</span> : (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-bold ${count >= 3 ? "bg-red-100 text-red-700" : count === 2 ? "bg-orange-100 text-orange-700" : "bg-amber-100 text-amber-800"}`}>
      {count === 1 ? "1 mes" : `${count} meses`}
    </span>
  );

const MonthDetail: React.FC<{ month: ImeMockMonth | null; onClose: () => void; onEdit: () => void; supervisor: boolean }> = ({ month, onClose, onEdit, supervisor }) => {
  const [observing, setObserving] = useState(false);
  const [comment, setComment] = useState("");
  if (!month) return null;
  const result = resultOf(month);
  const status = STATUS_LABEL[month.status];
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="xl"
      title={`IME de ${periodLabel(month.period)}`}
      subtitle={`${month.site.name} · ${month.site.code}`}
      footer={
        observing ? (
          <>
            <button type="button" onClick={() => setObserving(false)} className={dialogSecondaryButton}>Cancelar</button>
            <button type="button" disabled={comment.trim().length < 5} className={`${dialogPrimaryButton} md:ml-auto md:flex-none disabled:bg-slate-200 disabled:text-slate-400`}>Devolver al responsable</button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className={`${dialogSecondaryButton} hidden md:block`}>Cerrar</button>
            <div className="flex min-w-0 flex-1 gap-2 md:ml-auto md:flex-none">
              {result && <button type="button" className={`${dialogSecondaryButton} inline-flex flex-1 items-center justify-center gap-2 md:flex-none`}><FileDown className="h-4 w-4" />Anexo 06 en PDF</button>}
              {supervisor && month.status === "enviado" && (
                <>
                  <button type="button" onClick={() => setObserving(true)} className={`${dialogSecondaryButton} inline-flex flex-1 items-center justify-center gap-2 border-red-200 text-red-700 md:flex-none`}><MessageSquareWarning className="h-4 w-4" />Observar</button>
                  <button type="button" className={`${dialogPrimaryButton} md:flex-none`}><CheckCircle2 className="h-4 w-4" />Aprobar</button>
                </>
              )}
              {!supervisor && (month.status === "observado" || month.status === "enviado") && (
                <button type="button" onClick={onEdit} className={`${dialogPrimaryButton} md:flex-none`}><PencilLine className="h-4 w-4" />Corregir</button>
              )}
            </div>
          </>
        )
      }
    >
      {observing ? (
        <div className="p-4 md:p-6">
          <p className="mb-2 text-[15px] font-bold text-slate-800">¿Qué debe corregir el responsable?</p>
          <textarea autoFocus rows={4} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ejemplo: el número del T6 del 31/01 no coincide con el del banco." className="w-full rounded-xl border border-slate-300 p-3 text-[15px] outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15" />
          <p className="mt-2 text-[13px] text-slate-500">El IME vuelve al responsable con este comentario. Cuando lo corrija, le llegará otra vez para revisar.</p>
        </div>
      ) : result ? (
        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[minmax(0,1fr)_20rem] md:p-5">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-2"><StatusChip label={status.label} tone={status.tone} /></div>
            {month.observacion && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13.5px] text-red-800"><b>Observación de la UNGET:</b> {month.observacion}</div>
            )}
            {month.explicaciones.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                <p className="mb-1 text-[11px] font-black uppercase tracking-wider text-amber-700">Lo que explicó el responsable</p>
                {month.explicaciones.map((e, i) => <p key={i} className="text-[13.5px] text-slate-700">{e.message} <b>— {e.reason}</b></p>)}
              </div>
            )}
            <div>
              <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">Depósitos (T6) y qué pagaron</h4>
              {month.depositos.length === 0 && <p className="text-[13.5px] text-slate-500">No depositó este mes.</p>}
              {month.depositos.map((d) => (
                <p key={d.numero} className="flex justify-between border-b border-slate-100 py-1.5 text-[13.5px]"><span>{d.fecha.split("-").reverse().join("/")} · <span className="font-mono">{d.numero}</span></span><b className="tabular-nums">{formatSoles(d.importe)}</b></p>
              ))}
              <div className="mt-2 space-y-0.5 text-[13px]">
                {result.deuda.pagado.map((p) => <p key={p.period} className="text-emerald-700">✓ Pagó {formatSoles(p.amount)} de {periodLabel(p.period)}</p>)}
                {result.deuda.pendientes.map((p) => <p key={p.period} className="font-bold text-red-700">Falta {formatSoles(p.amount)} de {periodLabel(p.period)}</p>)}
              </div>
            </div>
            <div>
              <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">Boletas</h4>
              <p className="text-[13.5px] text-slate-700">{month.boletas.rangos.map((r) => `Serie ${r.serie}: ${r.del} a ${r.al}`).join(" · ") || "Sin ventas"}{month.boletas.anuladas ? ` · ${month.boletas.anuladas} anuladas` : ""} · el SISMED tiene {month.sismed.ventas} ventas</p>
            </div>
            <div>
              <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">Guías SISMED del mes</h4>
              {month.sismed.guias.map((g) => (
                <p key={g.numero} className="flex justify-between border-b border-slate-100 py-1.5 text-[13.5px]"><span>{g.fecha.split("-").reverse().join("/")} · <span className="font-mono">{g.numero}</span></span><b className="tabular-nums">{formatSoles(g.importe)}</b></p>
              ))}
            </div>
          </div>
          <div className="self-start overflow-hidden rounded-2xl border border-slate-200"><ImeSummary result={result} /></div>
        </div>
      ) : (
        <div className="p-6 text-center text-sm text-slate-500">El responsable de farmacia aún no registra este mes.</div>
      )}
    </ResponsiveDialog>
  );
};

const SupervisorView: React.FC<{ onOpen: (m: ImeMockMonth) => void }> = ({ onOpen }) => {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [menuOpen, setMenuOpen] = useState(false);
  const rows = useMemo(() => IME_MOCK_MONTHS.map((m) => {
    const r = resultOf(m);
    const debts = debtsOf(m, r);
    return { m, r, debt: totalDebt(debts), months: debts.length };
  }), []);
  const filtered = rows.filter(({ m, r, debt }) =>
    (status === "all" || (status === "deuda" ? Boolean(r) && debt > 0.004 : m.status === status)) &&
    `${m.site.name} ${m.site.code} ${m.site.microred}`.toLowerCase().includes(search.toLowerCase()),
  );
  const registered = rows.filter((x) => x.r).length;
  const deposited = rows.reduce((s, x) => s + (x.r?.venta ?? 0), 0);
  const withDebt = rows.filter((x) => x.r && x.debt > 0.004);
  const debtTotal = withDebt.reduce((s, x) => s + x.debt, 0);
  const longDebt = withDebt.filter((x) => x.months >= 3).length;
  const count = (s: string) => rows.filter((x) => x.m.status === s).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <CustomSelect size="md" prefix="Mes" ariaLabel="Mes" containerClassName="w-60" value="2027-01" onChange={() => {}} options={[{ value: "2027-01", label: "enero 2027" }, { value: "2026-12", label: "diciembre 2026", hint: "del libro" }]} />
        <span className="text-[13px] text-slate-500">UNGET Bellavista · {IME_MOCK_SITES.length} establecimientos</span>
        <div className="relative ml-auto">
          <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-label="Más acciones" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
            <MoreHorizontal className="h-5 w-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-11 z-20 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <button type="button" className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50">
                <Upload className="mt-0.5 h-4 w-4 text-teal-600" />
                <span><span className="block text-[13px] font-bold text-slate-800">Importar del libro INFOSISMED</span><span className="text-[12px] text-slate-500">Agrega o actualiza los meses del libro</span></span>
              </button>
              <button type="button" className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50">
                <FileSpreadsheet className="mt-0.5 h-4 w-4 text-teal-600" />
                <span><span className="block text-[13px] font-bold text-slate-800">Excel del mes</span><span className="text-[12px] text-slate-500">Todos los establecimientos con sus cifras y deudas</span></span>
              </button>
            </div>
          )}
        </div>
      </div>

      <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
        <KpiCard watermark tone="info" icon={<ClipboardList />} label="Registrados" value={`${registered} de ${rows.length}`} progress={registered / rows.length} hint={`${rows.length - registered} faltan`} onClick={() => setStatus(status === "falta" ? "all" : "falta")} active={status === "falta"} />
        <KpiCard watermark tone="notice" icon={<CheckCircle2 />} label="Por revisar" value={count("enviado")} hint={count("observado") ? `${count("observado")} observados` : "enviados por la farmacia"} onClick={() => setStatus(status === "enviado" ? "all" : "enviado")} active={status === "enviado"} />
        <KpiCard watermark tone="success" icon={<Banknote />} label="Depositado en el mes" value={formatSoles(deposited)} hint="suma de los T6" />
        <KpiCard watermark tone="danger" icon={<AlertTriangle />} label="Deuda acumulada" value={formatSoles(debtTotal)} hint={`${withDebt.length === 1 ? "1 establecimiento" : `${withDebt.length} establecimientos`}${longDebt ? ` · ${longDebt} con 3 meses o más` : ""}`} onClick={() => setStatus(status === "deuda" ? "all" : "deuda")} active={status === "deuda"} />
      </KpiStrip>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 p-3 sm:px-4">
          <TableSearch value={search} onChange={setSearch} placeholder="Buscar establecimiento, código o microred" className="md:min-w-[16rem]" />
          <div className="ml-auto hidden md:block">
            <CustomSelect
              size="md" prefix="Estado" ariaLabel="Estado" containerClassName="w-60" value={status} onChange={setStatus}
              options={[
                { value: "all", label: "Todos", count: rows.length },
                ...(["falta", "enviado", "observado", "aprobado"] as const).map((s) => ({ value: s, label: STATUS_LABEL[s].label, count: count(s) })),
                { value: "deuda", label: "Con deuda", count: withDebt.length },
              ]}
            />
          </div>
        </div>
        <div className="hidden md:block">
          <table className="w-full text-[13px]">
            <thead className="bg-slate-50">
              <tr>
                <TableHeaderCell>Establecimiento</TableHeaderCell>
                <TableHeaderCell>Estado</TableHeaderCell>
                <TableHeaderCell align="right">Venta del mes</TableHeaderCell>
                <TableHeaderCell align="right">Depositado</TableHeaderCell>
                <TableHeaderCell align="right">Debe</TableHeaderCell>
                <TableHeaderCell align="center">Sin depositar</TableHeaderCell>
                <TableHeaderCell align="right"><span className="sr-only">Abrir</span></TableHeaderCell>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map(({ m, r, debt, months }) => (
                <tr key={m.site.code} onClick={() => onOpen(m)} className="h-[58px] cursor-pointer hover:bg-slate-50/80">
                  <td className="px-4 py-2">
                    <p className="font-bold text-slate-800">{m.site.name}</p>
                    <p className="text-[12px] text-slate-500"><span className="font-mono">{m.site.code}</span> · {m.site.microred}</p>
                  </td>
                  <td className="px-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusChip label={STATUS_LABEL[m.status].label} tone={STATUS_LABEL[m.status].tone} />
                      {m.explicaciones.length > 0 && <span title="Trae explicaciones del responsable" className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">con explicación</span>}
                    </div>
                  </td>
                  <td className="px-4 text-right"><Money value={m.sismed.venta} /></td>
                  <td className="px-4 text-right"><Money value={r ? r.venta : null} /></td>
                  <td className="px-4 text-right"><Money value={r ? debt : null} tone="danger" /></td>
                  <td className="px-4 text-center">{r ? <MonthsOwed count={months} /> : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 md:hidden">
          {filtered.map(({ m, r, debt, months }) => (
            <button key={m.site.code} type="button" onClick={() => onOpen(m)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-slate-800">{m.site.name}</p>
                <p className="text-[12px] text-slate-500"><span className="font-mono">{m.site.code}</span> · {m.site.microred}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                  <StatusChip label={STATUS_LABEL[m.status].label} tone={STATUS_LABEL[m.status].tone} />
                  {r && <span className="text-slate-600">depositado <b className="tabular-nums">{formatSoles(r.venta)}</b></span>}
                  {r && debt > 0.004 && <span className="font-bold text-red-600">debe {formatSoles(debt)} ({months === 1 ? "1 mes" : `${months} meses`})</span>}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const SiteView: React.FC<{ month: ImeMockMonth; onRegister: () => void }> = ({ month, onRegister }) => {
  const history = imeMockHistory(month.prev);
  const debts = month.prev.deudas;
  const mes = monthName(month.period);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-black uppercase tracking-wider text-amber-700">Falta registrar</p>
          <p className="text-[20px] font-black text-slate-900">Su IME de {periodLabel(month.period)}</p>
          <p className="mt-1 text-[15px] text-slate-600">Le tomará unos minutos: las ventas, las recetas y las guías ya las leemos del SISMED. Usted solo escribe sus boletas, sus T6 y sus gastos.</p>
        </div>
        <button type="button" onClick={onRegister} className="inline-flex h-14 shrink-0 items-center justify-center gap-2 rounded-2xl bg-teal-600 px-6 text-[17px] font-bold text-white shadow-sm hover:bg-teal-700">
          <PencilLine className="h-5 w-5" />Registrar mi IME de {mes}
        </button>
      </div>

      {debts.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[17px] font-black text-slate-900">Lo que debe depositar</p>
            <p className="text-[22px] font-black tabular-nums text-red-600">{formatSoles(totalDebt(debts))}</p>
          </div>
          <p className="text-[14px] text-slate-500">Ventas que todavía no se depositaron. Su próximo T6 paga primero la más antigua.</p>
          <div className="mt-3 divide-y divide-slate-100">
            {debts.map((d) => (
              <div key={d.period} className="flex items-center justify-between py-2 text-[15px]">
                <span className="capitalize text-slate-700">{periodLabel(d.period)}</span>
                <span className="font-bold tabular-nums text-red-700">{formatSoles(d.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <KpiStrip cols="md:grid-cols-3">
        <KpiCard watermark tone="info" label="Saldo 90 %" value={formatSoles(month.prev.saldo90)} hint="para compra de medicamentos" />
        <KpiCard watermark tone="info" label="Saldo 10 %" value={formatSoles(month.prev.saldo10)} hint="para gastos de la farmacia" />
        <KpiCard watermark tone="notice" label="Reembolso SIS pendiente" value={formatSoles(month.prev.reembolsoSis)} hint="al cierre de diciembre 2026" />
      </KpiStrip>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
        <p className="border-b border-slate-100 px-4 py-3 text-[15px] font-black text-slate-900">Mis IME anteriores</p>
        <table className="hidden w-full text-[13px] md:table">
          <thead className="bg-slate-50">
            <tr>
              <TableHeaderCell>Mes</TableHeaderCell>
              <TableHeaderCell>Estado</TableHeaderCell>
              <TableHeaderCell align="right">Venta</TableHeaderCell>
              <TableHeaderCell align="right">Depositado</TableHeaderCell>
              <TableHeaderCell align="right">Saldo 90 %</TableHeaderCell>
              <TableHeaderCell align="right">Saldo 10 %</TableHeaderCell>
              <TableHeaderCell align="right"><span className="sr-only">PDF</span></TableHeaderCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...history].reverse().map((h) => (
              <tr key={h.period} className="h-[52px]">
                <td className="px-4 font-bold capitalize text-slate-800">{periodLabel(h.period)}</td>
                <td className="px-4"><StatusChip label={STATUS_LABEL[h.status].label} tone={STATUS_LABEL[h.status].tone} /></td>
                <td className="px-4 text-right"><Money value={h.venta} /></td>
                <td className="px-4 text-right"><Money value={h.depositado} /></td>
                <td className="px-4 text-right"><Money value={h.saldo90} /></td>
                <td className="px-4 text-right"><Money value={h.saldo10} /></td>
                <td className="px-4 text-right"><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-bold text-slate-600"><FileDown className="h-3.5 w-3.5" />Anexo 06</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="divide-y divide-slate-100 md:hidden">
          {[...history].reverse().map((h) => (
            <div key={h.period} className="px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[15px] font-bold capitalize text-slate-800">{periodLabel(h.period)}</p>
                <StatusChip label={STATUS_LABEL[h.status].label} tone={STATUS_LABEL[h.status].tone} />
              </div>
              <p className="mt-1 text-[13px] text-slate-600">vendió <b className="tabular-nums">{formatSoles(h.venta)}</b> · depositó <b className="tabular-nums">{formatSoles(h.depositado)}</b></p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const ImeModule: React.FC = () => {
  const query = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const asSite = query.get("ime") === "eess";
  const [open, setOpen] = useState<ImeMockMonth | null>(null);
  const [editing, setEditing] = useState<ImeMockMonth | null>(null);
  const siteMonth = IME_MOCK_MONTHS[Number(query.get("eess") ?? 3)] ?? IME_MOCK_MONTHS[3];

  if (editing) return <ImeWizard month={editing} onBack={() => setEditing(null)} />;

  return (
    <div className="space-y-4">
      {asSite ? <SiteView month={siteMonth} onRegister={() => setEditing(siteMonth)} /> : <SupervisorView onOpen={setOpen} />}
      <MonthDetail key={open?.site.code} month={open} supervisor={!asSite} onClose={() => setOpen(null)} onEdit={() => { setEditing(open); setOpen(null); }} />
    </div>
  );
};

export default ImeModule;
