import React, { useMemo, useState } from "react";
import { AlertTriangle, Banknote, CheckCircle2, ChevronRight, ClipboardList, FileDown, FileSpreadsheet, MoreHorizontal, PencilLine, Upload } from "lucide-react";
import { imeMonth, periodLabel, type ImeResult } from "../services/imeCalc";
import { IME_MOCK_MONTHS, IME_MOCK_SITES, imeMockHistory, type ImeMockMonth, type ImeStatus } from "../services/imeMock";
import { formatSoles } from "../services/numberFormat";
import { ImeMonthForm } from "./ImeMonthForm";
import { ImeSummary } from "./ImeSummary";
import { CustomSelect } from "./ui/CustomSelect";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { KpiCard, KpiStrip, StatusChip, TableHeaderCell, TableSearch, type Tone } from "./ui/kit";

/**
 * IME de farmacia — PROTOTIPO con datos de ejemplo (docs/IME_FARMACIA.md §5, paso 2).
 * Dos vistas: la UNGET ve sus establecimientos de un mes; el responsable de farmacia, los meses de
 * su establecimiento. Con `?ime=eess` en la dirección se ve como responsable.
 */
const STATUS_LABEL: Record<ImeStatus, { label: string; tone: Tone }> = {
  falta: { label: "Falta registrar", tone: "warning" },
  registrado: { label: "Por revisar", tone: "notice" },
  revisado: { label: "Revisado", tone: "success" },
  libro: { label: "Del libro", tone: "neutral" },
};

const resultOf = (m: ImeMockMonth): ImeResult | null => (m.status === "falta" ? null : imeMonth(m.prev, m.inputs));

const Money: React.FC<{ value: number | null; tone?: "danger" }> = ({ value, tone }) =>
  value === null ? <span className="text-slate-300">—</span> : <span className={`tabular-nums ${tone === "danger" && value > 0.004 ? "font-bold text-red-600" : ""}`}>{formatSoles(value)}</span>;

const MonthDetail: React.FC<{ month: ImeMockMonth | null; onClose: () => void; onEdit: () => void; supervisor: boolean }> = ({ month, onClose, onEdit, supervisor }) => {
  if (!month) return null;
  const result = resultOf(month);
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="xl"
      title={`IME de ${periodLabel(month.period)}`}
      subtitle={`${month.site.name} · ${month.site.code}`}
      footer={
        <>
          <button type="button" onClick={onClose} className={`${dialogSecondaryButton} hidden md:block`}>Cerrar</button>
          <div className="flex min-w-0 flex-1 gap-2 md:ml-auto md:flex-none">
            <button type="button" className={`${dialogSecondaryButton} inline-flex flex-1 items-center justify-center gap-2 md:flex-none`}><FileDown className="h-4 w-4" />Anexo 06 en PDF</button>
            {supervisor ? (
              month.status === "registrado" && <button type="button" className={`${dialogPrimaryButton} md:flex-none`}><CheckCircle2 className="h-4 w-4" />Marcar como revisado</button>
            ) : (
              <button type="button" onClick={onEdit} className={`${dialogPrimaryButton} md:flex-none`}><PencilLine className="h-4 w-4" />Editar</button>
            )}
          </div>
        </>
      }
    >
      {result ? (
        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[minmax(0,1fr)_20rem] md:p-5">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-500">
              <StatusChip label={STATUS_LABEL[month.status].label} tone={STATUS_LABEL[month.status].tone} />
              {month.registradoPor && <span>Registrado por {month.registradoPor}</span>}
              {month.revisadoPor && <span>· revisado por {month.revisadoPor}</span>}
            </div>
            <div>
              <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">Depósitos al banco (T6)</h4>
              <table className="w-full text-[13px]">
                <thead><tr className="text-left text-[11px] font-bold uppercase text-slate-400"><th className="py-1">Fecha</th><th>N° de T6</th><th>Corresponde a</th><th className="text-right">Importe</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {month.inputs.depositos.length === 0 && <tr><td colSpan={4} className="py-2 text-slate-400">Sin depósitos</td></tr>}
                  {month.inputs.depositos.map((d) => (
                    <tr key={d.numero}><td className="py-1.5">{d.fecha.split("-").reverse().join("/")}</td><td className="font-mono text-[12px]">{d.numero}</td><td>{d.regulariza ? periodLabel(d.regulariza) : "este mes"}</td><td className="text-right font-bold tabular-nums">{formatSoles(d.importe)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">Guías SISMED (abastecimiento)</h4>
              <table className="w-full text-[13px]">
                <tbody className="divide-y divide-slate-100">
                  {month.inputs.guias.map((g) => (
                    <tr key={g.numero}><td className="py-1.5">{g.fecha.split("-").reverse().join("/")}</td><td className="font-mono text-[12px]">{g.numero}</td><td className="text-right font-bold tabular-nums">{formatSoles(g.importe)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {month.inputs.gastos.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">Bienes y servicios (10 %)</h4>
                <table className="w-full text-[13px]">
                  <tbody className="divide-y divide-slate-100">
                    {month.inputs.gastos.map((g, i) => (
                      <tr key={i}><td className="py-1.5">{g.fecha.split("-").reverse().join("/")}</td><td>{g.detalle}</td><td className="text-slate-500">{g.documento}</td><td className="text-right font-bold tabular-nums">{formatSoles(g.importe)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px] md:grid-cols-4">
              <span className="col-span-2 text-[11px] font-black uppercase tracking-wider text-slate-400 md:col-span-4">Recetas del mes</span>
              <span className="text-slate-500">Demanda</span><b className="tabular-nums">{month.sismed.recetas.demanda}</b>
              <span className="text-slate-500">SIS</span><b className="tabular-nums">{month.sismed.recetas.sis}</b>
              <span className="text-slate-500">Intervención</span><b className="tabular-nums">{month.sismed.recetas.interv}</b>
              <span className="text-slate-500">Boletas</span><b className="tabular-nums">{month.boletas.serie} · {month.boletas.del}–{month.boletas.al}</b>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200">
            <ImeSummary result={result} />
          </div>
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
  const rows = useMemo(() => IME_MOCK_MONTHS.map((m) => ({ m, r: resultOf(m) })), []);
  const filtered = rows.filter(({ m }) =>
    (status === "all" || m.status === status) &&
    `${m.site.name} ${m.site.code} ${m.site.microred}`.toLowerCase().includes(search.toLowerCase()),
  );
  const registered = rows.filter((x) => x.r).length;
  const deposited = rows.reduce((s, x) => s + (x.r?.venta ?? 0), 0);
  const debts = rows.filter((x) => (x.r?.deuda.saldo ?? 0) > 0.004);
  const debtTotal = debts.reduce((s, x) => s + (x.r?.deuda.saldo ?? 0), 0);
  const toReview = rows.filter((x) => x.m.status === "registrado").length;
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
                <span><span className="block text-[13px] font-bold text-slate-800">Excel del mes</span><span className="text-[12px] text-slate-500">Todos los establecimientos con sus cifras</span></span>
              </button>
            </div>
          )}
        </div>
      </div>

      <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
        <KpiCard watermark tone="info" icon={<ClipboardList />} label="Registrados" value={`${registered} de ${rows.length}`} progress={registered / rows.length} hint={`${rows.length - registered} faltan`} onClick={() => setStatus(status === "falta" ? "all" : "falta")} active={status === "falta"} />
        <KpiCard watermark tone="notice" icon={<CheckCircle2 />} label="Por revisar" value={toReview} hint="registrados por la farmacia" onClick={() => setStatus(status === "registrado" ? "all" : "registrado")} active={status === "registrado"} />
        <KpiCard watermark tone="success" icon={<Banknote />} label="Depositado en el mes" value={formatSoles(deposited)} hint="suma de los T6" />
        <KpiCard watermark tone="danger" icon={<AlertTriangle />} label="Falta depositar" value={formatSoles(debtTotal)} hint={debts.length === 1 ? "1 establecimiento con deuda" : `${debts.length} establecimientos con deuda`} />
      </KpiStrip>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 p-3 sm:px-4">
          <TableSearch value={search} onChange={setSearch} placeholder="Buscar establecimiento, código o microred" className="md:min-w-[16rem]" />
          <div className="ml-auto hidden md:block">
            <CustomSelect
              size="md" prefix="Estado" ariaLabel="Estado" containerClassName="w-60" value={status} onChange={setStatus}
              options={[{ value: "all", label: "Todos", count: rows.length }, ...(["falta", "registrado", "revisado"] as const).map((s) => ({ value: s, label: STATUS_LABEL[s].label, count: count(s) }))]}
            />
          </div>
        </div>
        <div className="hidden md:block">
          <table className="w-full text-[13px]">
            <thead className="bg-slate-50">
              <tr>
                <TableHeaderCell>Establecimiento</TableHeaderCell>
                <TableHeaderCell>Estado</TableHeaderCell>
                <TableHeaderCell align="right">Venta SISMED</TableHeaderCell>
                <TableHeaderCell align="right">Depositado</TableHeaderCell>
                <TableHeaderCell align="right">Falta depositar</TableHeaderCell>
                <TableHeaderCell align="right">Reembolso SIS</TableHeaderCell>
                <TableHeaderCell align="right"><span className="sr-only">Abrir</span></TableHeaderCell>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map(({ m, r }) => (
                <tr key={m.site.code} onClick={() => onOpen(m)} className="h-[58px] cursor-pointer hover:bg-slate-50/80">
                  <td className="px-4 py-2">
                    <p className="font-bold text-slate-800">{m.site.name}</p>
                    <p className="text-[12px] text-slate-500"><span className="font-mono">{m.site.code}</span> · {m.site.microred}</p>
                  </td>
                  <td className="px-4"><StatusChip label={STATUS_LABEL[m.status].label} tone={STATUS_LABEL[m.status].tone} /></td>
                  <td className="px-4 text-right"><Money value={m.sismed.venta} /></td>
                  <td className="px-4 text-right"><Money value={r ? r.venta : null} /></td>
                  <td className="px-4 text-right"><Money value={r ? Math.max(0, r.deuda.saldo) : null} tone="danger" /></td>
                  <td className="px-4 text-right"><Money value={r ? r.reembolsoSis.saldo : null} /></td>
                  <td className="px-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 md:hidden">
          {filtered.map(({ m, r }) => (
            <button key={m.site.code} type="button" onClick={() => onOpen(m)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-slate-800">{m.site.name}</p>
                <p className="text-[12px] text-slate-500"><span className="font-mono">{m.site.code}</span> · {m.site.microred}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                  <StatusChip label={STATUS_LABEL[m.status].label} tone={STATUS_LABEL[m.status].tone} />
                  {r && <span className="text-slate-600">depositado <b className="tabular-nums">{formatSoles(r.venta)}</b></span>}
                  {r && r.deuda.saldo > 0.004 && <span className="font-bold text-red-600">falta {formatSoles(r.deuda.saldo)}</span>}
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

const SiteView: React.FC<{ month: ImeMockMonth; onRegister: () => void; onOpen: (m: ImeMockMonth) => void }> = ({ month, onRegister }) => {
  const history = imeMockHistory(month.site);
  const last = history[history.length - 1];
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-black uppercase tracking-wider text-amber-700">Falta registrar</p>
          <p className="text-[15px] font-black text-slate-900">IME de {periodLabel(month.period)}</p>
          <p className="text-[13px] text-slate-600">La venta, el consumo SIS, las recetas y las guías se leen solos del SISMED de la farmacia. Usted escribe los depósitos T6, las boletas y los gastos.</p>
        </div>
        <button type="button" onClick={onRegister} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-700">
          <PencilLine className="h-4 w-4" />Registrar IME de {periodLabel(month.period).split(" ")[0]}
        </button>
      </div>

      <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
        <KpiCard watermark tone="info" label="Saldo 90 %" value={formatSoles(last.saldo90)} hint="para compra de medicamentos" />
        <KpiCard watermark tone="info" label="Saldo 10 %" value={formatSoles(last.saldo10)} hint="para gastos" />
        <KpiCard watermark tone="notice" label="Reembolso SIS pendiente" value={formatSoles(last.reembolsoSis)} hint={`al cierre de ${periodLabel(last.period)}`} />
        <KpiCard watermark tone={last.deuda > 0 ? "danger" : "success"} label="Falta depositar" value={formatSoles(last.deuda)} hint={last.deuda > 0 ? "de meses anteriores" : "todo depositado"} />
      </KpiStrip>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm md:overflow-hidden">
        <p className="border-b border-slate-100 px-4 py-3 text-[14px] font-black text-slate-900">Meses registrados</p>
        <table className="hidden w-full text-[13px] md:table">
          <thead className="bg-slate-50">
            <tr>
              <TableHeaderCell>Mes</TableHeaderCell>
              <TableHeaderCell>Estado</TableHeaderCell>
              <TableHeaderCell align="right">Depositado</TableHeaderCell>
              <TableHeaderCell align="right">Falta depositar</TableHeaderCell>
              <TableHeaderCell align="right">Saldo 90 %</TableHeaderCell>
              <TableHeaderCell align="right">Saldo 10 %</TableHeaderCell>
              <TableHeaderCell align="right">Reembolso SIS</TableHeaderCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...history].reverse().map((h) => (
              <tr key={h.period} className="h-[52px] hover:bg-slate-50/80">
                <td className="px-4 font-bold capitalize text-slate-800">{periodLabel(h.period)}</td>
                <td className="px-4"><StatusChip label={STATUS_LABEL[h.status].label} tone={STATUS_LABEL[h.status].tone} /></td>
                <td className="px-4 text-right"><Money value={h.venta} /></td>
                <td className="px-4 text-right"><Money value={h.deuda} tone="danger" /></td>
                <td className="px-4 text-right"><Money value={h.saldo90} /></td>
                <td className="px-4 text-right"><Money value={h.saldo10} /></td>
                <td className="px-4 text-right"><Money value={h.reembolsoSis} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="divide-y divide-slate-100 md:hidden">
          {[...history].reverse().map((h) => (
            <div key={h.period} className="px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-bold capitalize text-slate-800">{periodLabel(h.period)}</p>
                <StatusChip label={STATUS_LABEL[h.status].label} tone={STATUS_LABEL[h.status].tone} />
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-slate-600">
                <span>depositado <b className="tabular-nums">{formatSoles(h.venta)}</b></span>
                {h.deuda > 0 && <span className="font-bold text-red-600">falta {formatSoles(h.deuda)}</span>}
                <span>90 % <b className="tabular-nums">{formatSoles(h.saldo90)}</b></span>
                <span>10 % <b className="tabular-nums">{formatSoles(h.saldo10)}</b></span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const ImeModule: React.FC = () => {
  const asSite = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ime") === "eess";
  const [open, setOpen] = useState<ImeMockMonth | null>(null);
  const [editing, setEditing] = useState<ImeMockMonth | null>(null);
  const siteMonth = IME_MOCK_MONTHS[3];

  if (editing) return <ImeMonthForm month={editing} onBack={() => setEditing(null)} />;

  return (
    <div className="space-y-4">
      {asSite ? (
        <SiteView month={siteMonth} onRegister={() => setEditing(siteMonth)} onOpen={setOpen} />
      ) : (
        <SupervisorView onOpen={setOpen} />
      )}
      <MonthDetail month={open} supervisor={!asSite} onClose={() => setOpen(null)} onEdit={() => { setEditing(open); setOpen(null); }} />
    </div>
  );
};

export default ImeModule;
