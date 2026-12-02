import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, Banknote, BookOpen, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Database, FileText, Landmark, Loader2,
  MessageSquareText, Pencil, Plus, Receipt, RefreshCw, Save, ShoppingBag, Trash2, Truck, Undo2, XCircle,
} from "lucide-react";
import { useModuleHeaderOverride } from "../contexts/ModuleHeaderContext";
import {
  applyDeposits, boletasUsadas, checkExpenses, imeMonth, issueFact, monthName, periodLabel, previousPeriod, round2, sumDeposits, ventasPorBoletas,
  type ImeBoletas, type ImeDebt, type ImeDeposit, type ImeExpense, type ImeIssue, type ImePeriod,
} from "../services/imeCalc";
import type { ImeBookRegularization } from "../services/imeBookDebts";
import { reviewMonth, dayLabel, momentLabel, monthsLabel, type ImeCheck, type ImeLedger } from "../services/imeReview";
import {
  bookMonthDebts, imeApi, inputsOf, lastBoletaOf, laterBalances,
  type ImeBookData, type ImeExplanation, type ImeReport, type ImeSismedData, type ImeWebData,
} from "../services/imeStore";
import type { ImeSismedRead } from "../services/imeSismed";
import { formatSoles } from "../services/numberFormat";
import { SismedReader } from "./ImeEditor";
import { ImePaymentPicker, type ImePayChoice } from "./ImePaymentPicker";
import { ImeSummary } from "./ImeSummary";
import { ConfirmationDialog } from "./ui/ConfirmationDialog";
import { CustomSelect } from "./ui/CustomSelect";
import { ModuleFooterPortal } from "./ui/ModuleHeaderSlot";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { DecimalInput, KpiCard, KpiStrip, StatusChip, TableHeaderCell, inputClass, useTableSort, type Tone } from "./ui/kit";

/**
 * La revisión de un IME (pedido del usuario del 2026-12-02: «necesito ver si está bien realmente su
 * T6, revisar sus ventas, revisar sus boletas. Si está mal, corregirlo»). Una página entera, no una
 * ventana: arriba el establecimiento y las cuatro comprobaciones; debajo los T6 con lo que paga cada
 * uno, la cuenta de lo que debía depositar, las boletas, lo que dice el SISMED, las guías y los
 * gastos; a la derecha las cifras del Anexo 06.
 *
 * - **La UNGET** (`supervisor`) corrige aquí mismo: toca un T6, las boletas o un gasto, lo cambia
 *   en una ventana y guarda con la barra del pie («Guardar corrección»). Pasa al establecimiento
 *   siguiente con ‹ ›. De un mes del libro regulariza las deudas: qué pagaron sus T6 y cuánto quedó
 *   debiendo. Si el mes falta, lo registra leyendo el SISMED del establecimiento.
 * - **La farmacia** ve lo mismo y corrige con su asistente («Corregir»).
 */

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const CHECK_TONE: Record<ImeCheck["state"], Tone> = { ok: "success", warning: "warning", danger: "danger", neutral: "neutral" };
const CHECK_ICON: Record<ImeCheck["id"], React.ReactNode> = {
  venta: <Banknote />,
  boletas: <Receipt />,
  t6: <Landmark />,
  deuda: <AlertTriangle />,
};
const CHECK_PANEL: Record<ImeCheck["id"], string> = { venta: "ime-cuenta", boletas: "ime-boletas", t6: "ime-t6", deuda: "ime-cuenta" };

const Panel: React.FC<{
  id?: string;
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, icon, title, subtitle, action, children }) => (
  <section id={id} className="scroll-mt-20 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3 md:px-5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/80 [&>svg]:h-[18px] [&>svg]:w-[18px]">{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] font-black text-slate-900">{title}</h3>
        {subtitle && <p className="text-[12.5px] text-slate-500">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
    {children}
  </section>
);

const ActionButton: React.FC<{ icon: React.ReactNode; label: string; onClick: () => void }> = ({ icon, label, onClick }) => (
  <button type="button" onClick={onClick} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 text-[13px] font-bold text-teal-800 hover:bg-teal-100 [&>svg]:h-4 [&>svg]:w-4">
    {icon}{label}
  </button>
);

/** Un mensaje de lo que se encontró, con la explicación del responsable si la dio. */
const IssueLine: React.FC<{ issue: ImeIssue; reason?: string }> = ({ issue, reason }) => (
  <li className={`flex gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] ${issue.level === "error" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
    {issue.level === "error" ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}
    <span className="min-w-0">
      <span className="font-semibold">{issue.level === "error" ? issue.message : issueFact(issue)}</span>
      {reason && <span className="mt-0.5 block text-slate-700">Explicó: <b>{reason}</b></span>}
    </span>
  </li>
);

const IssueList: React.FC<{ issues: ImeIssue[]; reasons: Map<string, string> }> = ({ issues, reasons }) =>
  issues.length ? <ul className="space-y-2 border-t border-slate-100 p-4 md:px-5">{issues.map((i) => <IssueLine key={i.code} issue={i} reason={reasons.get(i.code)} />)}</ul> : null;

/** Un dato con su etiqueta, en las rejillas de ventas y boletas. */
const Fact: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "danger" | "success" }> = ({ label, value, hint, tone }) => (
  <div className="min-w-0 rounded-xl bg-slate-50 px-3.5 py-3">
    <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">{label}</p>
    <p className={`mt-0.5 text-[17px] font-black tabular-nums ${tone === "danger" ? "text-red-600" : tone === "success" ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    {hint && <p className="text-[12px] text-slate-500">{hint}</p>}
  </div>
);

const Money: React.FC<{ value: number; strong?: boolean; tone?: "danger" | "success" | "muted" }> = ({ value, strong, tone }) => (
  <span className={`whitespace-nowrap tabular-nums ${strong ? "font-black" : "font-semibold"} ${tone === "danger" ? "text-red-600" : tone === "success" ? "text-emerald-700" : tone === "muted" ? "text-slate-400" : "text-slate-800"}`}>
    {formatSoles(value)}
  </span>
);

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="px-4 py-5 text-[13.5px] text-slate-500 md:px-5">{children}</p>;

// --- Ventanas para corregir ------------------------------------------------------------------

const fieldLabel = "mb-1 block text-[13px] font-bold text-slate-700";

const T6Dialog: React.FC<{
  title: string;
  initial: ImeDeposit;
  period: ImePeriod;
  options: ImePayChoice[];
  onApply: (deposit: ImeDeposit) => void;
  onRemove?: () => void;
  onClose: () => void;
}> = ({ title, initial, period, options, onApply, onRemove, onClose }) => {
  const [d, setD] = useState<ImeDeposit>(initial);
  const spread = d.paga && d.paga.length > 1 ? round2(d.paga.reduce((t, p) => t + p.amount, 0)) : null;
  const ready = Boolean(d.numero.trim()) && d.importe > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) && !(d.paga && d.paga.length === 0);
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="lg"
      title={title}
      subtitle={`IME de ${periodLabel(period)}`}
      footer={
        <>
          {onRemove && <button type="button" onClick={onRemove} className={`${dialogSecondaryButton} inline-flex items-center gap-1.5 border-red-200 text-red-700 hover:bg-red-50`}><Trash2 className="h-4 w-4" />Quitar</button>}
          <button type="button" onClick={onClose} className={`${dialogSecondaryButton} hidden md:block`}>Cancelar</button>
          <button type="button" disabled={!ready} onClick={() => onApply({ ...d, numero: d.numero.trim() })} className={dialogPrimaryButton}>Aplicar</button>
        </>
      }
    >
      <div className="space-y-5 p-4 md:p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label><span className={fieldLabel}>Número del T6</span><input inputMode="numeric" value={d.numero} onChange={(e) => setD({ ...d, numero: e.target.value.replace(/\s/g, "") })} className={`${inputClass} font-mono`} placeholder="260015482" /></label>
          <label><span className={fieldLabel}>Fecha</span><input type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? d.fecha : ""} onChange={(e) => setD({ ...d, fecha: e.target.value })} className={inputClass} /></label>
          <label><span className={fieldLabel}>Importe</span>
            <span className="relative block"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">S/</span>
              <DecimalInput value={d.importe} onChange={(importe) => setD(d.paga && d.paga.length === 1 ? { ...d, importe, paga: [{ ...d.paga[0], amount: importe }] } : { ...d, importe })} className={`${inputClass} pl-9 text-right`} placeholder="0,00" />
            </span>
          </label>
        </div>
        {options.length > 1 ? (
          <div>
            <p className="mb-2 text-[14px] font-black text-slate-800">¿Qué pagó con este T6?</p>
            <ImePaymentPicker deposit={d} period={period} options={options} onChange={setD} />
            {spread !== null && Math.abs(spread - d.importe) > 0.004 && (
              <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-700">Lo repartido suma {formatSoles(spread)} y el T6 es de {formatSoles(d.importe)}.</p>
            )}
          </div>
        ) : options.length === 1 ? (
          <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[13.5px] text-slate-600">Paga: <b>{options[0].label}</b></p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
};

const BoletasDialog: React.FC<{ initial: ImeBoletas; ventas: number; onApply: (b: ImeBoletas) => void; onClose: () => void }> = ({ initial, ventas, onApply, onClose }) => {
  const [b, setB] = useState<ImeBoletas>(initial.rangos.length ? initial : { rangos: [{ serie: "", del: 0, al: 0 }], anuladas: initial.anuladas });
  const int = (v: string) => Math.max(0, Math.floor(Number(v.replace(/\D/g, "")) || 0));
  const setRange = (i: number, patch: Partial<ImeBoletas["rangos"][number]>) => setB({ ...b, rangos: b.rangos.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="lg"
      title="Boletas del mes"
      footer={<><button type="button" onClick={onClose} className={`${dialogSecondaryButton} hidden md:block`}>Cancelar</button><button type="button" onClick={() => onApply(b)} className={dialogPrimaryButton}>Aplicar</button></>}
    >
      <div className="space-y-4 p-4 md:p-6">
        {b.rangos.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 sm:gap-3">
            <label><span className={fieldLabel}>Serie</span><input inputMode="numeric" value={r.serie} onChange={(e) => setRange(i, { serie: e.target.value.trim() })} className={inputClass} /></label>
            <label><span className={fieldLabel}>Primera</span><input inputMode="numeric" value={r.del || ""} onChange={(e) => setRange(i, { del: int(e.target.value) })} className={inputClass} /></label>
            <label><span className={fieldLabel}>Última</span><input inputMode="numeric" value={r.al || ""} onChange={(e) => setRange(i, { al: int(e.target.value) })} className={inputClass} /></label>
            <button type="button" aria-label="Quitar esta serie" disabled={b.rangos.length === 1} onClick={() => setB({ ...b, rangos: b.rangos.filter((_, j) => j !== i) })} className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200 text-slate-500 hover:text-red-600 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => setB({ ...b, rangos: [...b.rangos, { serie: "", del: 0, al: 0 }] })} className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-teal-700"><Plus className="h-4 w-4" />Otra serie</button>
        <label className="block max-w-xs"><span className={fieldLabel}>Anuladas o de exoneración</span><input inputMode="numeric" value={b.anuladas || ""} onChange={(e) => setB({ ...b, anuladas: int(e.target.value) })} className={inputClass} placeholder="0" /></label>
        <p className={`rounded-xl px-3.5 py-2.5 text-[14px] ${ventasPorBoletas(b) === ventas ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
          {boletasUsadas(b)} boletas{b.anuladas ? ` − ${b.anuladas} anuladas` : ""} = <b>{ventasPorBoletas(b)} ventas</b>. El SISMED tiene <b>{ventas}</b>.
        </p>
      </div>
    </ResponsiveDialog>
  );
};

const emptyExpense = (): ImeExpense => ({ fecha: "", partida: "", detalle: "", documento: "", importe: 0 });

const ExpenseDialog: React.FC<{ title: string; initial: ImeExpense; onApply: (g: ImeExpense) => void; onRemove?: () => void; onClose: () => void }> = ({ title, initial, onApply, onRemove, onClose }) => {
  const [g, setG] = useState(initial);
  const ready = Boolean(g.detalle.trim() && g.documento.trim()) && g.importe > 0 && /^\d{4}-\d{2}-\d{2}$/.test(g.fecha);
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="lg"
      title={title}
      footer={
        <>
          {onRemove && <button type="button" onClick={onRemove} className={`${dialogSecondaryButton} inline-flex items-center gap-1.5 border-red-200 text-red-700 hover:bg-red-50`}><Trash2 className="h-4 w-4" />Quitar</button>}
          <button type="button" onClick={onClose} className={`${dialogSecondaryButton} hidden md:block`}>Cancelar</button>
          <button type="button" disabled={!ready} onClick={() => onApply(g)} className={dialogPrimaryButton}>Aplicar</button>
        </>
      }
    >
      <div className="space-y-3 p-4 md:p-6">
        <label className="block"><span className={fieldLabel}>Qué se compró</span><input value={g.detalle} onChange={(e) => setG({ ...g, detalle: e.target.value })} className={inputClass} placeholder="Papel bond y tóner" /></label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label><span className={fieldLabel}>Boleta o factura</span><input value={g.documento} onChange={(e) => setG({ ...g, documento: e.target.value })} className={inputClass} placeholder="B001-4521" /></label>
          <label><span className={fieldLabel}>Fecha</span><input type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(g.fecha) ? g.fecha : ""} onChange={(e) => setG({ ...g, fecha: e.target.value })} className={inputClass} /></label>
          <label><span className={fieldLabel}>Importe</span>
            <span className="relative block"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">S/</span>
              <DecimalInput value={g.importe} onChange={(importe) => setG({ ...g, importe })} className={`${inputClass} pl-9 text-right`} placeholder="0,00" />
            </span>
          </label>
        </div>
      </div>
    </ResponsiveDialog>
  );
};

/**
 * Regularizar un mes del libro: con los T6 a la vista, qué deudas de meses anteriores pagaron y
 * cuánto quedó debiendo de la venta del propio mes.
 */
const RegularizeDialog: React.FC<{
  period: ImePeriod;
  book: ImeBookData;
  start: ImeDebt[];
  initial: ImeBookRegularization;
  stored: boolean;
  onApply: (reg: ImeBookRegularization) => void;
  onRestore: () => void;
  onClose: () => void;
}> = ({ period, book, start, initial, stored, onApply, onRestore, onClose }) => {
  const [paid, setPaid] = useState<Map<ImePeriod, number>>(() => new Map(initial.pagos.map((p) => [p.period, p.amount])));
  const [deuda, setDeuda] = useState(initial.deuda);
  const [nota, setNota] = useState(initial.nota);
  const owed = start.filter((d) => d.period < period && d.amount > 0.004);
  const total = round2([...paid.values()].reduce((t, v) => t + (v || 0), 0));
  const over = owed.find((d) => (paid.get(d.period) ?? 0) - d.amount > 0.004);
  const tooMuch = total - book.venta > 0.05;
  const mes = monthName(period);
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      size="xl"
      title={`Regularizar las deudas de ${periodLabel(period)}`}
      subtitle="Revise los T6 del mes y anote qué deudas pagaron"
      footer={
        <>
          {stored && <button type="button" onClick={onRestore} className={`${dialogSecondaryButton} inline-flex items-center gap-1.5`}><Undo2 className="h-4 w-4" />Volver a lo del libro</button>}
          <button type="button" onClick={onClose} className={`${dialogSecondaryButton} hidden md:block`}>Cancelar</button>
          <button
            type="button"
            disabled={Boolean(over) || tooMuch}
            onClick={() => onApply({ pagos: owed.map((d) => ({ period: d.period, amount: round2(paid.get(d.period) ?? 0) })).filter((p) => p.amount > 0.004), deuda: round2(deuda), nota: nota.trim() })}
            className={dialogPrimaryButton}
          >
            Aplicar
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:p-6">
        <div className="min-w-0">
          <p className="mb-2 text-[12px] font-black uppercase tracking-wider text-slate-400">T6 de {mes}</p>
          {book.depositos.length ? (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white md:max-h-[52vh] md:overflow-y-auto">
              {book.depositos.map((d, i) => (
                <li key={`${d.numero}-${i}`} className="flex items-center justify-between gap-3 px-3.5 py-2 text-[13.5px]">
                  <span className="min-w-0"><span className="font-mono font-bold text-slate-800">{d.numero || "—"}</span> <span className="text-slate-500">· {dayLabel(d.fecha)}</span></span>
                  <Money value={d.importe} />
                </li>
              ))}
            </ul>
          ) : <p className="text-[13.5px] text-slate-500">No hay T6 en este mes.</p>}
          <p className="mt-2 flex items-center justify-between rounded-xl bg-slate-100 px-3.5 py-2 text-[13.5px] font-bold"><span>Depositó en total</span><Money value={book.venta} strong /></p>
        </div>

        <div className="min-w-0 space-y-5">
          <div>
            <p className="mb-2 text-[12px] font-black uppercase tracking-wider text-slate-400">Lo que debía al empezar {mes}</p>
            {owed.length ? (
              <div className="space-y-2">
                {owed.map((d) => (
                  <div key={d.period} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-bold text-red-700">Deuda de {periodLabel(d.period)}</p>
                      <p className="text-[12.5px] text-slate-500">debía {formatSoles(d.amount)} · <button type="button" onClick={() => setPaid(new Map(paid).set(d.period, d.amount))} className="font-bold text-teal-700 underline">pagó todo</button></p>
                    </div>
                    <label className="w-full sm:w-40">
                      <span className="sr-only">Cuánto pagó de {periodLabel(d.period)}</span>
                      <span className="relative block"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">S/</span>
                        <DecimalInput aria-label={`Cuánto pagó de ${periodLabel(d.period)}`} value={paid.get(d.period) ?? 0} onChange={(v) => setPaid(new Map(paid).set(d.period, v))} className={`${inputClass} pl-9 text-right`} placeholder="0,00" />
                      </span>
                    </label>
                  </div>
                ))}
              </div>
            ) : <p className="text-[13.5px] text-slate-500">No debía nada de meses anteriores.</p>}
            {over && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-700">De {periodLabel(over.period)} se debía {formatSoles(over.amount)}: no puede pagar más.</p>}
            {tooMuch && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-700">Lo pagado ({formatSoles(total)}) es más de lo que depositó en {mes} ({formatSoles(book.venta)}).</p>}
          </div>

          <label className="block">
            <span className={fieldLabel}>Quedó debiendo de la venta de {mes}</span>
            <span className="relative block sm:w-48"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">S/</span>
              <DecimalInput aria-label={`Quedó debiendo de la venta de ${mes}`} value={deuda} onChange={setDeuda} className={`${inputClass} pl-9 text-right`} placeholder="0,00" />
            </span>
          </label>
          <label className="block">
            <span className={fieldLabel}>Nota (opcional)</span>
            <input value={nota} onChange={(e) => setNota(e.target.value)} className={inputClass} placeholder="Ejemplo: el T6 230017832 pagó la deuda de febrero" />
          </label>
        </div>
      </div>
    </ResponsiveDialog>
  );
};

// --- La página -------------------------------------------------------------------------------

type DialogState =
  | { kind: "t6"; index: number | null }
  | { kind: "boletas" }
  | { kind: "gasto"; index: number | null }
  | { kind: "regularizar" }
  | null;

export interface ImeReviewProps {
  username: string;
  site: { code: string; name: string; microred?: string };
  period: ImePeriod;
  /** Todos los meses del establecimiento. */
  reports: ImeReport[];
  /** La UNGET o el ADMIN: corrige en esta página. La farmacia solo mira y corrige con su asistente. */
  supervisor: boolean;
  canEdit: boolean;
  onPeriod: (period: ImePeriod) => void;
  /** ‹ › entre los establecimientos de la lista de la UNGET. */
  nav?: { label: string; prev?: () => void; next?: () => void };
  onBack: () => void;
  /** Después de guardar: volver a cargar los meses del establecimiento. */
  onSaved: () => Promise<void> | void;
  /** La farmacia: abrir su asistente para corregir este mes. */
  onCorrect?: () => void;
}

export const ImeReview: React.FC<ImeReviewProps> = ({ username, site, period, reports, supervisor, canEdit, onPeriod, nav, onBack, onSaved, onCorrect }) => {
  const sorted = useMemo(() => [...reports].sort((a, b) => a.period.localeCompare(b.period)), [reports]);
  const current = sorted.find((r) => r.period === period) ?? null;
  const prevPresent = [...sorted].reverse().find((r) => r.period < period) ?? null;
  const prevExact = prevPresent?.period === previousPeriod(period) ? prevPresent : null;

  const [draft, setDraft] = useState<ImeWebData | null>(null);
  const [reg, setReg] = useState<ImeBookRegularization | null | undefined>(undefined);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [usedElsewhere, setUsedElsewhere] = useState<Map<string, string>>(new Map());

  const book = current?.data.kind === "libro" ? (current.data as ImeBookData) : null;
  const webData: ImeWebData | null = draft ?? (current?.data.kind === "web" ? (current.data as ImeWebData) : null);
  const shownBook: ImeBookData | null = book ? (reg === undefined ? book : { ...book, regularizado: reg ?? undefined }) : null;
  const shownData = webData ?? shownBook;
  const shown = shownData ? { period, data: shownData, balances: current?.balances ?? { saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] } } : null;
  const prev = shownBook ? prevPresent : prevExact;

  const editable = supervisor && canEdit && Boolean(webData) && Boolean(prevExact);
  const regEditable = supervisor && canEdit && Boolean(book);
  const dirty = (draft !== null && (!current || JSON.stringify(draft) !== JSON.stringify(current.data))) || reg !== undefined;

  // Un T6 que ya está en otro IME (el servidor no deja guardarlo; aquí se avisa antes).
  const t6Key = (webData?.depositos ?? []).map((d) => d.numero.trim()).filter((n) => /^\d{4,12}$/.test(n)).sort().join(",");
  useEffect(() => {
    if (!t6Key) { setUsedElsewhere(new Map()); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      imeApi.t6Used(t6Key.split(","), site.code, period)
        .then((found) => { if (!cancelled) setUsedElsewhere(new Map(found.map((f) => [f.numero, f.code === site.code ? periodLabel(f.period) : `${periodLabel(f.period)} (${f.code})`]))); })
        .catch(() => undefined);
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [t6Key, site.code, period]);

  const review = useMemo(
    () => (shown ? reviewMonth(shown, prev ? { balances: prev.balances, data: prev.data } : null, { today: todayIso(), usedElsewhere }) : null),
    // `shown` se arma en cada render: depende de lo que se muestra, no del objeto.
    [shownData, prev, usedElsewhere, period],
  );
  const result = useMemo(() => (webData && prevExact ? imeMonth(prevExact.balances, inputsOf(webData), period) : null), [webData, prevExact, period]);
  const expenseIssues = useMemo(() => (webData && result ? checkExpenses(webData.gastos, period, result.bloque10.disponible) : []), [webData, result, period]);
  const reasons = useMemo(() => new Map((webData?.explicaciones ?? []).map((e) => [e.code, e.reason])), [webData]);

  const guard = useCallback((action: () => void) => (dirty ? setPending(() => action) : action()), [dirty]);
  // Los T6 se ordenan tocando las cabeceras; cada fila recuerda su lugar para corregirla.
  const t6Rows = useMemo(() => (shownData?.depositos ?? []).map((d, i) => ({ d, i })), [shownData]);
  const t6Sort = useTableSort(t6Rows, { numero: (r) => r.d.numero, fecha: (r) => r.d.fecha, importe: (r) => r.d.importe });
  useModuleHeaderOverride({ title: `IME de ${periodLabel(period)}`, subtitle: site.name, onBack: () => guard(onBack) });

  // Lo que puede pagar un T6: la venta del mes y lo que se debía al empezarlo.
  const startDebts = applyDeposits(prev?.balances.deudas ?? [], period, null, []).anteriores;
  const hadSales = Boolean(webData && (webData.sismed.ventas > 0 || webData.sismed.venta > 0));
  const payOptions: ImePayChoice[] = webData ? [
    ...(hadSales ? [{ period, label: `Venta de ${monthName(period)}`, owed: webData.sismed.venta, current: true }] : []),
    ...startDebts.map((d) => ({ period: d.period, label: `Deuda de ${periodLabel(d.period)}`, owed: d.amount, current: false })),
  ] : [];

  const edit = (fn: (d: ImeWebData) => ImeWebData) => setDraft((d) => fn(d ?? (current!.data as ImeWebData)));

  const allIssues = review ? [...review.boletaIssues, ...review.depositIssues, ...expenseIssues] : [];
  const blocked = !dirty
    ? null
    : webData && webData.depositos.some((d) => d.paga && d.paga.length === 0)
      ? "Falta decir qué paga un T6."
      : allIssues.some((i) => i.level === "error")
        ? "Corrija lo que está en rojo."
        : null;

  const save = async () => {
    if (!dirty || blocked || !current && !draft) return;
    setSaving(true);
    try {
      if (draft && webData && result) {
        const explainCodes = new Set(allIssues.filter((i) => i.level === "explain").map((i) => i.code));
        const explicaciones: ImeExplanation[] = webData.explicaciones.filter((e) => explainCodes.has(e.code));
        const data: ImeWebData = { ...webData, explicaciones };
        const saved: ImeReport = { ...(current ?? { code: site.code, period, source: "web", updatedBy: "", updatedByName: "", updatedAt: "" }), source: "web", data, balances: result.balances };
        await imeApi.save(site.code, period, data, result.balances, laterBalances(sorted, saved));
        toast.success(current ? `Se guardó la corrección del IME de ${periodLabel(period)}.` : `IME de ${periodLabel(period)} registrado.`);
      } else if (book && current && reg !== undefined) {
        const data: ImeBookData = { ...book, regularizado: reg ?? undefined };
        if (!reg) delete data.regularizado;
        const step = bookMonthDebts(prevPresent?.balances.deudas ?? [], { period, data, balances: current.balances });
        const balances = { ...current.balances, deudas: step.deudas };
        await imeApi.regularize(site.code, period, reg, balances, laterBalances(sorted, { ...current, data, balances }));
        toast.success(reg ? `Se regularizaron las deudas de ${periodLabel(period)}.` : `${periodLabel(period)} volvió a lo que dice el libro.`);
      }
      await onSaved();
      setDraft(null);
      setReg(undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  // Los meses para elegir: los guardados y, para la UNGET, el que se está viendo aunque falte.
  const periods = useMemo(() => [...new Set([...sorted.map((r) => r.period), period])].sort(), [sorted, period]);
  const at = periods.indexOf(period);
  const monthOptions = [...periods].reverse().map((p) => ({ value: p, label: periodLabel(p) }));

  const ledger = review?.ledger ?? null;
  const status = !current
    ? { label: "Falta registrar", tone: "warning" as Tone }
    : book
      ? book.regularizado ? { label: "Regularizado por la UNGET", tone: "info" as Tone } : { label: "Del libro INFOSISMED", tone: "neutral" as Tone }
      : current.correctedBy ? { label: "Corregido por la UNGET", tone: "info" as Tone } : { label: "Registrado", tone: "success" as Tone };

  const meta: string[] = [];
  if (current?.source === "web") meta.push(`Registrado por ${current.createdByName || current.updatedByName} ${momentLabel(current.createdAt || current.updatedAt)}`);
  if (current?.source === "libro") meta.push("Importado del libro INFOSISMED");
  if (current?.correctedBy) meta.push(`${book ? "Regularizado" : "Corregido"} por ${current.correctedByName || current.correctedBy} ${momentLabel(current.correctedAt)}`);

  if (reading) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setReading(false)} className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-teal-700"><ChevronLeft className="h-4 w-4" />Volver a la revisión</button>
        <SismedReader
          username={username}
          code={site.code}
          period={period}
          onRead={(data: ImeSismedRead) => {
            const sismed: ImeSismedData = { venta: data.venta, ventas: data.ventas, sis: data.sis, interv: data.interv, recetas: data.recetas, guias: data.guias, leidoEl: data.leidoEl };
            const last = prevExact ? lastBoletaOf(prevExact) : null;
            setDraft((d) => d
              ? { ...d, sismed }
              : {
                  kind: "web",
                  boletas: data.ventas > 0 || data.venta > 0 ? { rangos: [{ serie: last?.serie ?? "", del: last ? last.al + 1 : 0, al: 0 }], anuladas: 0 } : { rangos: [], anuladas: 0 },
                  depositos: [], gastos: [], fondos: [], sismed, explicaciones: [],
                });
            setReading(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-28 md:pb-6">
      {/* Cabecera: el establecimiento, el mes y quién lo registró o corrigió. */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-sm">
        <div className="flex flex-col gap-4 p-4 md:p-5 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-teal-400/30 bg-teal-400/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-teal-300">IME de {periodLabel(period)}</span>
              <StatusChip label={status.label} tone={status.tone} />
            </div>
            <h2 className="mt-2 text-[21px] font-black leading-tight md:text-[25px]">{site.name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-300">
              <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[12px] font-bold text-white">{site.code}</span>
              {site.microred && <span>{site.microred}</span>}
            </p>
            {meta.length > 0 && <p className="mt-2 text-[12.5px] text-slate-400">{meta.join(" · ")}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1">
              <button type="button" aria-label="Mes anterior" disabled={at <= 0} onClick={() => guard(() => onPeriod(periods[at - 1]))} className="hidden h-9 w-9 place-items-center rounded-lg text-white hover:bg-white/10 disabled:opacity-30 sm:grid"><ChevronLeft className="h-5 w-5" /></button>
              <CustomSelect size="sm" ariaLabel="Mes" containerClassName="w-40 sm:w-44" value={period} onChange={(p) => guard(() => onPeriod(p))} options={monthOptions} searchable />
              <button type="button" aria-label="Mes siguiente" disabled={at >= periods.length - 1} onClick={() => guard(() => onPeriod(periods[at + 1]))} className="hidden h-9 w-9 place-items-center rounded-lg text-white hover:bg-white/10 disabled:opacity-30 sm:grid"><ChevronRight className="h-5 w-5" /></button>
            </div>
            {nav && (
              <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1">
                <button type="button" aria-label="Establecimiento anterior" disabled={!nav.prev} onClick={() => nav.prev && guard(nav.prev)} className="grid h-9 w-9 place-items-center rounded-lg text-white hover:bg-white/10 disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
                <span className="px-1 text-[13px] font-bold tabular-nums text-slate-200">{nav.label}</span>
                <button type="button" aria-label="Establecimiento siguiente" disabled={!nav.next} onClick={() => nav.next && guard(nav.next)} className="grid h-9 w-9 place-items-center rounded-lg text-white hover:bg-white/10 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
              </div>
            )}
            {!supervisor && canEdit && current?.source === "web" && onCorrect && (
              <button type="button" onClick={onCorrect} className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-4 text-[14px] font-bold text-white hover:bg-teal-700"><Pencil className="h-4 w-4" />Corregir</button>
            )}
          </div>
        </div>
      </section>

      {!shown ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-[17px] font-black text-slate-900">Todavía no está el IME de {periodLabel(period)}</p>
          {!prevExact ? (
            <p className="mt-1 text-[14px] text-slate-600">Primero tiene que estar el de {periodLabel(previousPeriod(period))}, para que los saldos sigan desde ahí.</p>
          ) : supervisor && canEdit ? (
            <>
              <p className="mt-1 text-[14px] text-slate-600">Puede registrarlo usted con los archivos del SISMED del establecimiento: la venta, las recetas y las guías salen de ahí.</p>
              <button type="button" onClick={() => setReading(true)} className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-5 text-[14px] font-bold text-white hover:bg-teal-700"><Database className="h-4 w-4" />Leer el SISMED y registrarlo</button>
            </>
          ) : (
            <p className="mt-1 text-[14px] text-slate-600">Lo registra el responsable de farmacia.</p>
          )}
        </section>
      ) : (
        <>
          {review && (
            <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
              {review.checks.map((c) => (
                <KpiCard
                  key={c.id}
                  watermark
                  hintWrap
                  tone={CHECK_TONE[c.state]}
                  icon={c.id === "deuda" && c.state === "ok" ? <CheckCircle2 /> : CHECK_ICON[c.id]}
                  label={c.label}
                  value={c.value}
                  hint={c.detail}
                  onClick={() => document.getElementById(CHECK_PANEL[c.id])?.scrollIntoView({ behavior: "smooth", block: "start" })}
                />
              ))}
            </KpiStrip>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="min-w-0 space-y-4">
              {/* Los T6 */}
              <Panel
                id="ime-t6"
                icon={<Landmark />}
                title="Depósitos en el banco (T6)"
                subtitle={shownData!.depositos.length
                  ? `${shownData!.depositos.length === 1 ? "1 T6" : `${shownData!.depositos.length} T6`} · ${formatSoles(sumDeposits(shownData!.depositos))}${book ? " · el libro no dice qué pagó cada uno: lo pagado está en la cuenta del mes" : ""}`
                  : "Sin depósitos"}
                action={editable ? <ActionButton icon={<Plus />} label="Agregar T6" onClick={() => setDialog({ kind: "t6", index: null })} /> : undefined}
              >
                {shownData!.depositos.length === 0 ? <Empty>{book?.noVenta ? "No hubo venta este mes." : "No registró depósitos este mes."}</Empty> : (
                  <>
                    <table className="hidden w-full text-[13.5px] md:table">
                      <thead className="bg-slate-50">
                        <tr>
                          <TableHeaderCell sort={t6Sort.headSort("numero")}>N° de T6</TableHeaderCell>
                          <TableHeaderCell sort={t6Sort.headSort("fecha")}>Fecha</TableHeaderCell>
                          {!book && <TableHeaderCell>Qué paga</TableHeaderCell>}
                          <TableHeaderCell align="right" sort={t6Sort.headSort("importe")}>Importe</TableHeaderCell>
                          {editable && <TableHeaderCell align="right"><span className="sr-only">Corregir</span></TableHeaderCell>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {t6Sort.sorted.map(({ d, i }) => (
                          <tr key={`${d.numero}-${i}`} onClick={editable ? () => setDialog({ kind: "t6", index: i }) : undefined} className={`h-[54px] ${editable ? "cursor-pointer hover:bg-teal-50/40" : ""}`}>
                            <td className="px-4"><span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[13px] font-bold text-slate-800">{d.numero || "—"}</span></td>
                            <td className="px-4 text-slate-700">{dayLabel(d.fecha)}</td>
                            {!book && <td className="px-4 py-2"><PaysChips deposit={d} period={period} /></td>}
                            <td className="px-4 text-right"><Money value={d.importe} strong /></td>
                            {editable && <td className="px-3 text-right"><Pencil className="ml-auto h-4 w-4 text-teal-600" /></td>}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50/70">
                          <td colSpan={book ? 2 : 3} className="px-4 py-2.5 text-[12px] font-black uppercase tracking-wider text-slate-500">Total depositado</td>
                          <td className="px-4 text-right"><Money value={sumDeposits(shownData!.depositos)} strong /></td>
                          {editable && <td />}
                        </tr>
                      </tfoot>
                    </table>
                    <ul className="divide-y divide-slate-100 md:hidden">
                      {shownData!.depositos.map((d, i) => (
                        <li key={`${d.numero}-${i}`}>
                          <button type="button" disabled={!editable} onClick={() => setDialog({ kind: "t6", index: i })} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                            <div className="min-w-0 flex-1">
                              <p className="font-mono text-[14px] font-bold text-slate-800">{d.numero || "—"}</p>
                              <p className="text-[12.5px] text-slate-500">{dayLabel(d.fecha)}</p>
                              {!book && <div className="mt-1.5"><PaysChips deposit={d} period={period} /></div>}
                            </div>
                            <Money value={d.importe} strong />
                            {editable && <Pencil className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <IssueList issues={review?.depositIssues ?? []} reasons={reasons} />
              </Panel>

              {/* La cuenta */}
              {ledger && (
                <Panel
                  id="ime-cuenta"
                  icon={<Banknote />}
                  title="Lo que tenía que depositar"
                  subtitle={ledger.debe > 0.004 ? <span className="font-bold text-red-600">Debe {formatSoles(ledger.debe)} al cerrar {monthName(period)}</span> : "No debe nada al cerrar el mes"}
                  action={regEditable ? <ActionButton icon={<Pencil />} label="Regularizar" onClick={() => setDialog({ kind: "regularizar" })} /> : undefined}
                >
                  <LedgerTable ledger={ledger} period={period} />
                  {book && (
                    <div className="space-y-2 border-t border-slate-100 p-4 text-[13px] md:px-5">
                      {shownBook?.regularizado ? (
                        <p className="rounded-xl bg-teal-50 px-3 py-2 text-teal-900"><b>Regularizado por la UNGET.</b>{shownBook.regularizado.nota ? ` ${shownBook.regularizado.nota}` : ""}</p>
                      ) : null}
                      {book.regularizacion
                        ? <p className="rounded-xl bg-slate-50 px-3 py-2 text-slate-600"><b>El libro dice:</b> {book.regularizacion}</p>
                        : !shownBook?.regularizado && <p className="text-slate-500">El libro no anotó regularizaciones este mes.</p>}
                      {ledger.rows.some((r) => r.deducido) && !shownBook?.regularizado && (
                        <p className="text-slate-500">«Deducido»: el libro no anotó el pago, pero lo depositado es justo esa deuda.</p>
                      )}
                    </div>
                  )}
                </Panel>
              )}

              {/* Boletas */}
              <Panel
                id="ime-boletas"
                icon={<Receipt />}
                title="Boletas de venta"
                subtitle={review?.checks.find((c) => c.id === "boletas")?.detail}
                action={editable && hadSales ? <ActionButton icon={<Pencil />} label="Corregir" onClick={() => setDialog({ kind: "boletas" })} /> : undefined}
              >
                {webData ? <WebBoletas data={webData} prevLast={prevExact ? lastBoletaOf(prevExact) : null} hadSales={hadSales} /> : book ? <BookBoletas book={book} prevLast={prevPresent ? lastBoletaOf(prevPresent) : null} /> : null}
                <IssueList issues={review?.boletaIssues ?? []} reasons={reasons} />
              </Panel>

              {/* Lo que dice el SISMED */}
              <Panel
                icon={<FileText />}
                title={webData ? "Ventas y recetas del SISMED" : "Ventas y recetas"}
                subtitle={webData ? `Leído del SISMED ${momentLabel(webData.sismed.leidoEl)}` : "Como las anotó el libro"}
                action={editable ? <ActionButton icon={<RefreshCw />} label="Volver a leer" onClick={() => setReading(true)} /> : undefined}
              >
                {webData ? (
                  <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-3 md:px-5">
                    <Fact label="Venta del mes" value={formatSoles(webData.sismed.venta)} hint="venta × precio" />
                    <Fact label="Ventas con boleta" value={webData.sismed.ventas} hint="recetas de venta" />
                    <Fact label="Recetas SIS" value={webData.sismed.recetas.sis} hint={`consumo ${formatSoles(webData.sismed.sis)}`} />
                    <Fact label="Intervención sanitaria" value={webData.sismed.recetas.interv} hint={`consumo ${formatSoles(webData.sismed.interv)}`} />
                    <Fact label="Exoneraciones" value={webData.sismed.recetas.exoneraciones} />
                    <Fact label="Donaciones" value={webData.sismed.recetas.donaciones} />
                  </div>
                ) : book ? <BookRecipes book={book} /> : null}
              </Panel>

              {/* Guías */}
              <Panel icon={<Truck />} title="Guías SISMED del almacén" subtitle="Bajan el reembolso SIS pendiente">
                <SimpleTable
                  empty="No le llegaron guías SISMED este mes."
                  head={["Fecha", "Guía", "Importe"]}
                  rows={(webData ? webData.sismed.guias : book?.guias ?? []).map((g, i) => ({ key: `${g.numero}-${i}`, cells: [dayLabel(g.fecha), <span key="n" className="font-mono">{g.numero}</span>], sort: [g.fecha, g.numero], amount: g.importe }))}
                />
              </Panel>

              {/* Gastos del 10 % */}
              <Panel
                icon={<ShoppingBag />}
                title="Gastos con el 10 %"
                subtitle={result ? `Tenía ${formatSoles(result.bloque10.disponible)} para gastos` : undefined}
                action={editable ? <ActionButton icon={<Plus />} label="Agregar gasto" onClick={() => setDialog({ kind: "gasto", index: null })} /> : undefined}
              >
                <SimpleTable
                  empty="No compró nada con el 10 %."
                  head={["Fecha", "Detalle", "Importe"]}
                  rows={shownData!.gastos.map((g, i) => ({ key: String(i), cells: [dayLabel(g.fecha), <span key="d">{g.detalle} <span className="text-slate-400">{g.documento}</span></span>], sort: [g.fecha, g.detalle], amount: g.importe, onClick: editable ? () => setDialog({ kind: "gasto", index: i }) : undefined }))}
                />
                <IssueList issues={expenseIssues} reasons={reasons} />
              </Panel>

              {webData && webData.explicaciones.length > 0 && (
                <Panel icon={<MessageSquareText />} title="Lo que explicó el responsable" subtitle="Al registrar, cada cosa rara se explica">
                  <ul className="space-y-2 p-4 md:px-5">
                    {webData.explicaciones.map((e) => (
                      <li key={e.code} className="rounded-xl bg-amber-50 px-3 py-2.5 text-[13.5px] text-slate-700">{e.message} <b className="text-slate-900">— {e.reason}</b></li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>

            {/* El Anexo 06 */}
            <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <BookOpen className="h-4 w-4 text-teal-600" />
                  <h3 className="text-[14px] font-black text-slate-900">Cifras del Anexo 06</h3>
                </header>
                {result ? <ImeSummary result={result} /> : current && book ? <BookBalances current={current} prev={prevPresent} /> : (
                  <p className="p-4 text-[13px] text-slate-500">Falta el IME de {periodLabel(previousPeriod(period))} para calcular los saldos.</p>
                )}
              </section>
            </aside>
          </div>
        </>
      )}

      {dirty && (
        <ModuleFooterPortal>
          <div className="flex items-center gap-3 border-t border-slate-200 bg-white px-4 py-3 md:px-6">
            <p className={`min-w-0 flex-1 text-[13.5px] font-semibold ${blocked ? "text-amber-700" : "text-slate-600"}`}>{blocked ?? "Cambios sin guardar"}</p>
            <button type="button" disabled={saving} onClick={() => { setDraft(null); setReg(undefined); }} className={dialogSecondaryButton}>Descartar</button>
            <button type="button" disabled={saving || Boolean(blocked)} onClick={() => void save()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{current ? (book ? "Guardar regularización" : "Guardar corrección") : "Registrar IME"}
            </button>
          </div>
        </ModuleFooterPortal>
      )}

      {dialog?.kind === "t6" && webData && (
        <T6Dialog
          title={dialog.index === null ? "Agregar T6" : `T6 ${webData.depositos[dialog.index].numero || dialog.index + 1}`}
          initial={dialog.index === null
            ? { fecha: "", numero: "", importe: 0, ...(hadSales || payOptions.length === 0 ? {} : { paga: payOptions.length === 1 ? [{ period: payOptions[0].period, amount: 0 }] : [] }) }
            : webData.depositos[dialog.index]}
          period={period}
          options={payOptions}
          onClose={() => setDialog(null)}
          onRemove={dialog.index === null ? undefined : () => { const at = dialog.index!; edit((d) => ({ ...d, depositos: d.depositos.filter((_, j) => j !== at) })); setDialog(null); }}
          onApply={(dep) => { const at = dialog.index; edit((d) => ({ ...d, depositos: at === null ? [...d.depositos, dep] : d.depositos.map((x, j) => (j === at ? dep : x)) })); setDialog(null); }}
        />
      )}
      {dialog?.kind === "boletas" && webData && (
        <BoletasDialog initial={webData.boletas} ventas={webData.sismed.ventas} onClose={() => setDialog(null)} onApply={(b) => { edit((d) => ({ ...d, boletas: b })); setDialog(null); }} />
      )}
      {dialog?.kind === "gasto" && webData && (
        <ExpenseDialog
          title={dialog.index === null ? "Agregar gasto" : "Gasto del 10 %"}
          initial={dialog.index === null ? emptyExpense() : webData.gastos[dialog.index]}
          onClose={() => setDialog(null)}
          onRemove={dialog.index === null ? undefined : () => { const at = dialog.index!; edit((d) => ({ ...d, gastos: d.gastos.filter((_, j) => j !== at) })); setDialog(null); }}
          onApply={(g) => { const at = dialog.index; edit((d) => ({ ...d, gastos: at === null ? [...d.gastos, g] : d.gastos.map((x, j) => (j === at ? g : x)) })); setDialog(null); }}
        />
      )}
      {dialog?.kind === "regularizar" && book && current && ledger && (
        <RegularizeDialog
          period={period}
          book={book}
          start={prevPresent?.balances.deudas ?? []}
          initial={{
            pagos: ledger.rows.filter((r) => !r.current && r.pago > 0.004).map((r) => ({ period: r.period, amount: r.pago })),
            deuda: ledger.rows.find((r) => r.current)?.queda ?? 0,
            nota: shownBook?.regularizado?.nota ?? "",
          }}
          stored={Boolean(book.regularizado)}
          onClose={() => setDialog(null)}
          onRestore={() => { setReg(null); setDialog(null); }}
          onApply={(r) => { setReg(r); setDialog(null); }}
        />
      )}
      <ConfirmationDialog
        isOpen={pending !== null}
        tone="warning"
        title="Hay cambios sin guardar"
        description="Si sale ahora, se pierden los cambios que hizo en este IME."
        confirmLabel="Salir sin guardar"
        cancelLabel="Seguir corrigiendo"
        onCancel={() => setPending(null)}
        onConfirm={() => { const action = pending; setPending(null); setDraft(null); setReg(undefined); action?.(); }}
      />
    </div>
  );
};

/** Lo que paga un T6, en etiquetas: la venta del mes (teal) y las deudas (rojo). */
const PaysChips: React.FC<{ deposit: ImeDeposit; period: ImePeriod }> = ({ deposit, period }) => {
  if (deposit.paga && deposit.paga.length === 0) return <span className="rounded-full bg-red-50 px-2.5 py-1 text-[12px] font-bold text-red-700">Falta decir qué paga</span>;
  const pays = deposit.paga && deposit.paga.length ? deposit.paga : [{ period, amount: deposit.importe }];
  return (
    <span className="flex flex-wrap gap-1.5">
      {pays.map((p) => (
        <span key={p.period} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-bold ${p.period === period ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200" : "bg-red-50 text-red-700 ring-1 ring-red-200"}`}>
          {p.period === period ? `Venta de ${monthName(period)}` : `Deuda de ${periodLabel(p.period)}`}
          {pays.length > 1 && <span className="tabular-nums opacity-80">· {formatSoles(p.amount)}</span>}
        </span>
      ))}
    </span>
  );
};

/** La cuenta del mes: cada deuda y la venta, con lo que se debía, lo que se pagó y lo que queda. */
const LedgerTable: React.FC<{ ledger: ImeLedger; period: ImePeriod }> = ({ ledger, period }) => {
  if (!ledger.rows.length) return <Empty>No tenía nada que depositar: no hubo venta ni deudas de meses anteriores.</Empty>;
  const total = (pick: (r: ImeLedger["rows"][number]) => number) => round2(ledger.rows.reduce((t, r) => t + pick(r), 0));
  const label = (r: ImeLedger["rows"][number]) => (r.current ? `Venta de ${periodLabel(period)}` : `Deuda de ${periodLabel(r.period)}`);
  return (
    <>
      <table className="hidden w-full text-[13.5px] md:table">
        <thead className="bg-slate-50">
          <tr>
            <TableHeaderCell>Concepto</TableHeaderCell>
            <TableHeaderCell align="right">Debía</TableHeaderCell>
            <TableHeaderCell align="right">Pagó este mes</TableHeaderCell>
            <TableHeaderCell align="right">Queda</TableHeaderCell>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {ledger.rows.map((r) => (
            <tr key={r.period} className="h-[52px]">
              <td className="px-4">
                <span className={`font-bold ${r.current ? "text-slate-800" : "text-red-700"}`}>{label(r)}</span>
                {r.deducido && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">deducido</span>}
              </td>
              <td className="px-4 text-right"><Money value={r.debia} /></td>
              <td className="px-4 text-right">{r.pago > 0.004 ? <Money value={r.pago} tone="success" /> : <Money value={0} tone="muted" />}</td>
              <td className="px-4 text-right">{r.queda > 0.004 ? <Money value={r.queda} tone="danger" strong /> : <span className="inline-flex items-center gap-1 font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4" />Pagado</span>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-200 bg-slate-50/70">
            <td className="px-4 py-2.5 text-[12px] font-black uppercase tracking-wider text-slate-500">Total</td>
            <td className="px-4 text-right"><Money value={total((r) => r.debia)} strong /></td>
            <td className="px-4 text-right"><Money value={total((r) => r.pago)} strong tone="success" /></td>
            <td className="px-4 text-right"><Money value={ledger.debe} strong tone={ledger.debe > 0.004 ? "danger" : undefined} /></td>
          </tr>
          {ledger.deMas > 0 && (
            <tr><td colSpan={4} className="px-4 pb-3 text-[12.5px] font-semibold text-amber-700">Depositó {formatSoles(ledger.deMas)} de más: no paga ninguna deuda.</td></tr>
          )}
        </tfoot>
      </table>
      <ul className="divide-y divide-slate-100 md:hidden">
        {ledger.rows.map((r) => (
          <li key={r.period} className="px-4 py-3">
            <p className={`text-[14px] font-bold ${r.current ? "text-slate-800" : "text-red-700"}`}>{label(r)}{r.deducido ? " · deducido" : ""}</p>
            <div className="mt-1 grid grid-cols-3 gap-2 text-[12.5px]">
              <span><span className="block text-slate-400">Debía</span><Money value={r.debia} /></span>
              <span><span className="block text-slate-400">Pagó</span><Money value={r.pago} tone={r.pago > 0.004 ? "success" : "muted"} /></span>
              <span><span className="block text-slate-400">Queda</span>{r.queda > 0.004 ? <Money value={r.queda} tone="danger" strong /> : <span className="font-bold text-emerald-700">Pagado</span>}</span>
            </div>
          </li>
        ))}
        <li className="flex items-center justify-between bg-slate-50 px-4 py-3 text-[14px]"><b>Debe al cerrar</b><Money value={ledger.debe} strong tone={ledger.debe > 0.004 ? "danger" : undefined} /></li>
      </ul>
    </>
  );
};

const WebBoletas: React.FC<{ data: ImeWebData; prevLast: { serie: string; al: number } | null; hadSales: boolean }> = ({ data, prevLast, hadSales }) => {
  if (!hadSales) return <Empty>Sin ventas en el SISMED: no se piden boletas.</Empty>;
  const ventas = ventasPorBoletas(data.boletas);
  return (
    <div className="space-y-3 p-4 md:px-5">
      {data.boletas.rangos.length ? (
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <table className="w-full text-[13.5px]">
            <thead className="bg-slate-50"><tr><TableHeaderCell>Serie</TableHeaderCell><TableHeaderCell align="right">Primera</TableHeaderCell><TableHeaderCell align="right">Última</TableHeaderCell><TableHeaderCell align="right">Usadas</TableHeaderCell></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.boletas.rangos.map((r, i) => (
                <tr key={i} className="h-11">
                  <td className="px-4 font-mono font-bold">{r.serie || "—"}</td>
                  <td className="px-4 text-right font-mono">{r.del || "—"}</td>
                  <td className="px-4 text-right font-mono">{r.al || "—"}</td>
                  <td className="px-4 text-right font-bold tabular-nums">{r.al >= r.del && r.del > 0 ? r.al - r.del + 1 : 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-[13.5px] font-semibold text-red-700">No escribió boletas.</p>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Fact label="Anuladas" value={data.boletas.anuladas} hint="o de exoneración" />
        <Fact label="Ventas por boletas" value={ventas} tone={ventas === data.sismed.ventas ? "success" : "danger"} />
        <Fact label="Ventas en el SISMED" value={data.sismed.ventas} />
        <Fact label="Mes anterior" value={prevLast ? prevLast.al : "—"} hint={prevLast ? `terminó en esa boleta (serie ${prevLast.serie})` : "sin boletas"} />
      </div>
    </div>
  );
};

const BookBoletas: React.FC<{ book: ImeBookData; prevLast: { serie: string; al: number } | null }> = ({ book, prevLast }) => {
  const b = book.boletas;
  if (!(b.al > 0)) return <Empty>{book.noVenta ? "No hubo venta este mes." : "El libro no anota boletas este mes."}</Empty>;
  return (
    <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-4 md:px-5">
      <Fact label="Serie" value={<span className="font-mono">{b.serie || "—"}</span>} />
      <Fact label="Boletas" value={<span className="font-mono">{b.del} a {b.al}</span>} hint={`${b.al - b.del + 1} usadas`} />
      <Fact label="Anuladas" value={b.anuladas} hint={b.externas ? `${b.externas} externas` : undefined} />
      <Fact label="Mes anterior" value={prevLast ? prevLast.al : "—"} hint={prevLast ? `terminó en esa boleta (serie ${prevLast.serie})` : "sin boletas"} />
    </div>
  );
};

const BookRecipes: React.FC<{ book: ImeBookData }> = ({ book }) => {
  const rows: Array<[string, keyof ImeBookData["emitidas"]]> = [["Por demanda", "demanda"], ["SIS", "sis"], ["Intervención sanitaria", "interv"], ["Exoneraciones", "exoneraciones"], ["Donaciones", "donaciones"]];
  return (
    <div className="p-4 md:px-5">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <Fact label="Depositado (venta del libro)" value={formatSoles(book.venta)} />
        <Fact label="Consumo SIS valorizado" value={formatSoles(book.consumoSis)} />
        <Fact label="Consumo intervención" value={formatSoles(book.consumoInterv)} />
      </div>
      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
        <table className="w-full text-[13.5px]">
          <thead className="bg-slate-50"><tr><TableHeaderCell>Recetas</TableHeaderCell><TableHeaderCell align="right">Emitidas</TableHeaderCell><TableHeaderCell align="right">Dispensadas</TableHeaderCell></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(([label, key]) => (
              <tr key={key} className="h-10"><td className="px-4">{label}</td><td className="px-4 text-right tabular-nums">{book.emitidas[key]}</td><td className="px-4 text-right tabular-nums">{book.dispensadas[key]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const SimpleTable: React.FC<{
  empty: string;
  head: [string, string, string];
  rows: Array<{ key: string; cells: [React.ReactNode, React.ReactNode]; sort: [string, string]; amount: number; onClick?: () => void }>;
}> = ({ empty, head, rows }) => {
  const { sorted, headSort } = useTableSort(rows, { a: (r) => r.sort[0], b: (r) => r.sort[1], amount: (r) => r.amount });
  if (!rows.length) return <Empty>{empty}</Empty>;
  const total = round2(rows.reduce((t, r) => t + r.amount, 0));
  return (
    <table className="w-full text-[13.5px]">
      <thead className="bg-slate-50">
        <tr><TableHeaderCell sort={headSort("a")}>{head[0]}</TableHeaderCell><TableHeaderCell sort={headSort("b")}>{head[1]}</TableHeaderCell><TableHeaderCell align="right" sort={headSort("amount")}>{head[2]}</TableHeaderCell></tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {sorted.map((r) => (
          <tr key={r.key} onClick={r.onClick} className={`h-11 ${r.onClick ? "cursor-pointer hover:bg-teal-50/40" : ""}`}>
            <td className="whitespace-nowrap px-4 text-slate-600">{r.cells[0]}</td>
            <td className="px-4 py-2 text-slate-800">{r.cells[1]}</td>
            <td className="px-4 text-right"><Money value={r.amount} />{r.onClick && <Pencil className="ml-2 inline h-3.5 w-3.5 text-teal-600" />}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr className="border-t border-slate-200 bg-slate-50/70"><td colSpan={2} className="px-4 py-2.5 text-[12px] font-black uppercase tracking-wider text-slate-500">Total</td><td className="px-4 text-right"><Money value={total} strong /></td></tr></tfoot>
    </table>
  );
};

/** Los saldos de un mes del libro: los del mes anterior y con los que cerró. */
const BookBalances: React.FC<{ current: ImeReport; prev: ImeReport | null }> = ({ current, prev }) => {
  const rows: Array<[string, number | null, number]> = [
    ["Saldo para medicamentos (90 %)", prev?.balances.saldo90 ?? null, current.balances.saldo90],
    ["Saldo para gastos (10 %)", prev?.balances.saldo10 ?? null, current.balances.saldo10],
    ["Reembolso SIS pendiente", prev?.balances.reembolsoSis ?? null, current.balances.reembolsoSis],
  ];
  return (
    <div className="p-4 text-[13px]">
      <p className="mb-2 text-[12px] text-slate-500">Tal como los guardó el libro.</p>
      <div className="space-y-2.5">
        {rows.map(([label, before, after]) => (
          <div key={label}>
            <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">{label}</p>
            <p className="flex items-baseline justify-between gap-2">
              <span className="text-slate-500">{before === null ? "—" : formatSoles(before)} →</span>
              <b className="tabular-nums text-slate-900">{formatSoles(after)}</b>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};
