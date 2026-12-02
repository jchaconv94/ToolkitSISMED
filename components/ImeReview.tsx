import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ChevronLeft, ChevronRight, ClipboardList, Database, Loader2, Pencil, Plus, Save, Trash2, Undo2,
} from "lucide-react";
import { useModuleHeaderOverride } from "../contexts/ModuleHeaderContext";
import {
  applyDeposits, boletasUsadas, checkExpenses, guideInIme, imeMonth, issueFact, monthName, periodLabel, previousPeriod, round2, setDepositAmount, sumDeposits, ventasPorBoletas,
  type ImeBoletas, type ImeDebt, type ImeDeposit, type ImeExpense, type ImeGuide, type ImeIssue, type ImePeriod,
} from "../services/imeCalc";
import type { ImeBookRegularization } from "../services/imeBookDebts";
import { reviewMonth, dayLabel, momentLabel, type ImeLedger, type ImeMonthReview } from "../services/imeReview";
import {
  bookMonthDebts, imeApi, inputsOf, lastBoletaOf, laterBalances,
  type ImeBookData, type ImeExplanation, type ImeReport, type ImeSismedData, type ImeWebData,
} from "../services/imeStore";
import type { ImeSismedRead } from "../services/imeSismed";
import { formatSoles } from "../services/numberFormat";
import { SismedReader } from "./ImeEditor";
import { ImePaymentPicker, type ImePayChoice } from "./ImePaymentPicker";
import { ConfirmationDialog } from "./ui/ConfirmationDialog";
import { CustomSelect } from "./ui/CustomSelect";
import { ModuleFooterPortal } from "./ui/ModuleHeaderSlot";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { DecimalInput, inputClass, type Tone } from "./ui/kit";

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

const Money: React.FC<{ value: number; strong?: boolean; tone?: "danger" | "success" | "muted" }> = ({ value, strong, tone }) => (
  <span className={`whitespace-nowrap tabular-nums ${strong ? "font-black" : "font-semibold"} ${tone === "danger" ? "text-red-600" : tone === "success" ? "text-emerald-700" : tone === "muted" ? "text-slate-400" : "text-slate-800"}`}>
    {formatSoles(value)}
  </span>
);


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
  /** El IME del mes en la pantalla principal del responsable: sin flecha «volver» ni otros meses. */
  embedded?: boolean;
}

export const ImeReview: React.FC<ImeReviewProps> = ({ username, site, period, reports, supervisor, canEdit, onPeriod, nav, onBack, onSaved, embedded = false }) => {
  const sorted = useMemo(() => [...reports].sort((a, b) => a.period.localeCompare(b.period)), [reports]);
  const current = sorted.find((r) => r.period === period) ?? null;
  const prevPresent = [...sorted].reverse().find((r) => r.period < period) ?? null;
  const prevExact = prevPresent?.period === previousPeriod(period) ? prevPresent : null;

  const [draft, setDraft] = useState<ImeWebData | null>(null);
  const [reg, setReg] = useState<ImeBookRegularization | null | undefined>(undefined);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [editMode, setEditMode] = useState(false);
  const [reading, setReading] = useState(() => embedded && canEdit && !reports.some((r) => r.period === period) && reports.some((r) => r.period === previousPeriod(period)));
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [usedElsewhere, setUsedElsewhere] = useState<Map<string, string>>(new Map());

  const book = current?.data.kind === "libro" ? (current.data as ImeBookData) : null;
  const webData: ImeWebData | null = draft ?? (current?.data.kind === "web" ? (current.data as ImeWebData) : null);
  const shownBook: ImeBookData | null = book ? (reg === undefined ? book : { ...book, regularizado: reg ?? undefined }) : null;
  const shownData = webData ?? shownBook;
  const shown = shownData ? { period, data: shownData, balances: current?.balances ?? { saldo90: 0, saldo10: 0, reembolsoSis: 0, reembolsoInterv: 0, deudas: [] } } : null;
  const prev = shownBook ? prevPresent : prevExact;

  // Se escribe en el mismo formato: al registrar un mes nuevo, o con «Corregir» en uno registrado.
  const editable = canEdit && Boolean(webData) && Boolean(prevExact) && (editMode || (!current && draft !== null));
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
  useModuleHeaderOverride(embedded ? null : { title: `IME de ${periodLabel(period)}`, subtitle: site.name, onBack: () => guard(onBack) });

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
        // El responsable explica lo que no cuadra; la UNGET, al corregir, no tiene que hacerlo.
        : !supervisor && allIssues.some((i) => i.level === "explain" && !reasons.get(i.code))
          ? "Explique lo que está en amarillo."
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
      setEditMode(false);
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

  // Las cifras del formato, como el libro: del mes de la web o del libro, desde el mes anterior.
  const sheet = shown && prev ? imeMonth(prev.balances, inputsOf(shown.data), period) : null;
  const notes = shown && review ? sheetNotes(review, expenseIssues) : { boletas: [], depositos: [], gastos: [] };
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const setRange = (i: number, patch: Partial<ImeBoletas["rangos"][number]>) => edit((d) => ({ ...d, boletas: { ...d.boletas, rangos: d.boletas.rangos.map((r, j) => (j === i ? { ...r, ...patch } : r)) } }));
  const setDeposit = (i: number, patch: Partial<ImeDeposit>) => edit((d) => ({ ...d, depositos: d.depositos.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const setExpense = (i: number, patch: Partial<ImeExpense>) => edit((d) => ({ ...d, gastos: d.gastos.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const newDeposit = (): ImeDeposit => ({ fecha: "", numero: "", importe: 0, ...(hadSales || payOptions.length === 0 ? {} : { paga: payOptions.length === 1 ? [{ period: payOptions[0].period, amount: 0 }] : [] }) });
  const explain = (issue: ImeIssue, reason: string) => edit((d) => ({
    ...d,
    explicaciones: [...d.explicaciones.filter((e) => e.code !== issue.code), ...(reason ? [{ code: issue.code, message: issueFact(issue), reason }] : [])],
  }));
  const noteProps = { reasons, onExplain: editable && !supervisor ? explain : undefined };
  const int = (v: string) => Math.max(0, Math.floor(Number(v.replace(/\D/g, "")) || 0));
  const signer = current?.correctedBy ? `${book ? "Regularizado" : "Corregido"} por ${current.correctedByName || current.correctedBy} ${momentLabel(current.correctedAt)}` : "";

  return (
    <div className="space-y-3 pb-28 md:pb-6">
      {!shown ? (
        <section className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm">
          <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-[17px] font-black text-slate-900">Todavía no está el IME de {periodLabel(period)}</p>
          {!prevExact ? (
            <p className="mt-1 text-[14px] text-slate-600">Primero tiene que estar el de {periodLabel(previousPeriod(period))}, para que los saldos sigan desde ahí.</p>
          ) : canEdit ? (
            <>
              <p className="mx-auto mt-1 max-w-md text-[14px] text-slate-600">La venta, las recetas y las guías se leen del SISMED del establecimiento.</p>
              <button type="button" onClick={() => setReading(true)} className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-5 text-[14px] font-bold text-white hover:bg-teal-700"><Database className="h-4 w-4" />Leer el SISMED y registrarlo</button>
            </>
          ) : (
            <p className="mt-1 text-[14px] text-slate-600">Lo registra el responsable de farmacia.</p>
          )}
        </section>
      ) : (
        /* El IME, como la hoja IME del libro INFOSISMED (Anexo 06): mismos bloques, mismo orden. */
        <article className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
          <header className="flex flex-wrap items-center gap-3 bg-slate-800 px-4 py-3 text-white md:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-black uppercase tracking-[0.2em] text-teal-300">Anexo N° 06 · SISMED - IME</p>
              <p className="text-[15px] font-black leading-tight md:text-[16px]">Informe de Movimiento Económico</p>
              <p className="text-[12px] text-slate-400">Centros y puestos de salud</p>
            </div>
            {nav && (
              <div className="flex items-center gap-0.5 rounded-xl bg-white/10 p-1">
                <button type="button" aria-label="Establecimiento anterior" disabled={!nav.prev} onClick={() => nav.prev && guard(nav.prev)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
                <span className="px-1.5 text-[12.5px] font-bold tabular-nums text-slate-200">{nav.label}</span>
                <button type="button" aria-label="Establecimiento siguiente" disabled={!nav.next} onClick={() => nav.next && guard(nav.next)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
              </div>
            )}
          </header>

          {/* Los datos del establecimiento, en casillas como el formato; el mes es una casilla más. */}
          <div className="grid grid-cols-2 border-b border-slate-300 md:grid-cols-[1.1fr_2fr_0.8fr_1.4fr]">
            <Cell label="Microred">{site.microred || "—"}</Cell>
            <Cell label="Establecimiento de salud" className="max-md:col-span-2 max-md:order-first">{site.name}</Cell>
            <Cell label="Código"><span className="font-mono">{site.code}</span></Cell>
            <Cell label="Mes y año" last>
              {embedded ? capital(periodLabel(period)) : (
                <div className="-my-1 flex items-center gap-1">
                  <button type="button" aria-label="Mes anterior" disabled={at <= 0} onClick={() => guard(() => onPeriod(periods[at - 1]))} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
                  <CustomSelect size="sm" ariaLabel="Mes" containerClassName="min-w-0 flex-1" value={period} onChange={(p) => guard(() => onPeriod(p))} options={monthOptions.map((o) => ({ ...o, label: capital(o.label) }))} searchable />
                  <button type="button" aria-label="Mes siguiente" disabled={at >= periods.length - 1} onClick={() => guard(() => onPeriod(periods[at + 1]))} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
                </div>
              )}
            </Cell>
          </div>

          {/* Quién lo registró y qué se puede hacer. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-300 bg-slate-50 px-4 py-2.5 text-[12.5px] text-slate-500 md:px-5">
            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-black ${STATUS_STYLE[status.tone]}`}>{status.label}</span>
            {current?.source === "web" && <span>Registrado por {current.createdByName || current.updatedByName} {momentLabel(current.createdAt || current.updatedAt)}</span>}
            {signer && <span>· {signer}</span>}
            {!current && <span>Escriba las boletas, los T6 y los gastos; lo demás viene del SISMED.</span>}
            <span className="ml-auto flex items-center gap-2">
              {webData && current && canEdit && prevExact && !editMode && (
                <button type="button" onClick={() => setEditMode(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 text-[13px] font-bold text-white hover:bg-teal-700"><Pencil className="h-3.5 w-3.5" />Corregir</button>
              )}
              {editable && current && <span className="font-bold text-teal-700">Corrigiendo: cambie lo que haga falta y guarde abajo.</span>}
              {editable && <button type="button" onClick={() => setReading(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-bold text-slate-700 hover:border-teal-400"><Database className="h-3.5 w-3.5" />Volver a leer el SISMED</button>}
              {regEditable && <button type="button" onClick={() => setDialog({ kind: "regularizar" })} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 text-[13px] font-bold text-white hover:bg-teal-700"><Pencil className="h-3.5 w-3.5" />Regularizar deudas</button>}
            </span>
          </div>

          {/* Los bloques del libro en dos columnas; cada fila con el mismo alto, para que encajen. Sin
              «Bienes y servicios» ni «Recursos que acredita la DISA»: en el libro nunca se usaron
              (pedido del usuario del 2026-12-02). */}
          <div className="grid grid-cols-1 lg:grid-cols-2">
            {/* Arriba: las ventas a la izquierda; recetas y reembolsos a la derecha. */}
            {/* Las filas de las ventas se estiran hasta el alto de recetas y reembolsos, para que no
                quede un hueco debajo (pedido del usuario del 2026-12-02). */}
            <div className={`${cellClass(0)} flex flex-col`}>
              <Block title="Salidas por venta o exoneración del mes (boletas de venta)" className="flex flex-1 flex-col">
                <div className="flex flex-1 flex-col">
                  <Rows fill>
                    {webData ? (
                      <>
                        {(webData.boletas.rangos.length ? webData.boletas.rangos : [{ serie: "", del: 0, al: 0 }]).map((r, i) => (
                          <React.Fragment key={i}>
                            <Row label="Serie">{editable ? <CellInput value={r.serie} onChange={(v) => setRange(i, { serie: v.trim() })} /> : <span className="font-mono">{r.serie || "—"}</span>}</Row>
                            <Row label="Del">{editable ? <CellInput value={r.del ? String(r.del) : ""} onChange={(v) => setRange(i, { del: int(v) })} /> : <span className="font-mono">{r.del || "—"}</span>}</Row>
                            <Row label="Al">{editable ? <CellInput value={r.al ? String(r.al) : ""} onChange={(v) => setRange(i, { al: int(v) })} placeholder="Última boleta" /> : <span className="font-mono">{r.al || "—"}</span>}</Row>
                          </React.Fragment>
                        ))}
                        <Row label="Demanda">{ventasPorBoletas(webData.boletas)}</Row>
                        <Row label="Exonerados / anulados">{editable ? <CellInput value={webData.boletas.anuladas ? String(webData.boletas.anuladas) : ""} onChange={(v) => edit((d) => ({ ...d, boletas: { ...d.boletas, anuladas: int(v) } }))} placeholder="0" /> : webData.boletas.anuladas}</Row>
                      </>
                    ) : (
                      <>
                        <Row label="Serie"><span className="font-mono">{book!.boletas.serie || "—"}</span></Row>
                        <Row label="Del"><span className="font-mono">{book!.boletas.del || "—"}</span></Row>
                        <Row label="Al"><span className="font-mono">{book!.boletas.al || "—"}</span></Row>
                        <Row label="Demanda">{book!.boletas.demanda}</Row>
                        <Row label="Exonerados / anulados">{book!.boletas.anuladas}</Row>
                      </>
                    )}
                  </Rows>
                  <div className="contents">
                    <p className="bg-slate-50 px-4 py-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-500 border-t border-slate-200">Importe total de ventas en el mes</p>
                    <Rows fill>
                      <Row label="Venta">{formatSoles(sheet?.venta ?? (webData ? sumDeposits(webData.depositos) : book!.venta))}</Row>
                      <Row label="SIS">{formatSoles(sheet?.fondoSis ?? 0)}</Row>
                      <Row label="Interv. sanit.">{formatSoles(sheet?.fondoInterv ?? 0)}</Row>
                      <Row label="Externas">{book ? book.boletas.externas : 0}</Row>
                      {webData && <Row label="Ventas en el SISMED">{webData.sismed.ventas} · {formatSoles(webData.sismed.venta)}</Row>}
                    </Rows>
                  </div>
                </div>
                <Notes items={notes.boletas} {...noteProps} />
              </Block>
            </div>
            <div className={cellClass(1)}>
              <Block title="N° de recetas del mes por componente">
                <FormTable
                  head={["", "Emitidas", "Dispensadas"]}
                  rows={(() => {
                    const e = webData ? webData.sismed.recetas : book!.emitidas;
                    const d = webData ? webData.sismed.recetas : book!.dispensadas;
                    return [
                      ["Por demanda", e.demanda, d.demanda],
                      ["Por SIS", e.sis, d.sis],
                      ["Por intervenciones sanitarias", e.interv, d.interv],
                      ["Por exoneraciones", e.exoneraciones, d.exoneraciones],
                      ["Por donaciones", e.donaciones, d.donaciones],
                    ];
                  })()}
                />
              </Block>
              <Block title="Cálculo de reembolsos">
                <FormTable
                  head={["Criterios", "SIS", "Intv. sanit."]}
                  rows={sheet ? [
                    ["A) Reembolso pendiente del mes anterior", formatSoles(sheet.reembolsoSis.anterior), formatSoles(sheet.reembolsoInterv.anterior)],
                    ["B) Consumos valorados del mes (formato ICI)", formatSoles(sheet.reembolsoSis.consumo), formatSoles(sheet.reembolsoInterv.consumo)],
                    ["Total de reembolso pendiente", formatSoles(sheet.reembolsoSis.total), formatSoles(sheet.reembolsoInterv.total)],
                    ["( − ) Fondo entregado en el mes", formatSoles(sheet.reembolsoSis.entregado), formatSoles(sheet.reembolsoInterv.entregado)],
                  ] : []}
                  total={["Saldo de deuda al final del mes", formatSoles(sheet?.reembolsoSis.saldo ?? current?.balances.reembolsoSis ?? 0), formatSoles(sheet?.reembolsoInterv.saldo ?? current?.balances.reembolsoInterv ?? 0)]}
                />
              </Block>
            </div>
            {/* Los saldos, uno al lado del otro, y el total de los dos en toda la fila. */}
            <div className={cellClass(2)}>
              <Block title="Cálculo del saldo para compra de medicamentos (90 %)">
                <Rows>
                  {sheet ? (
                    <>
                      <Row label="A) Saldo existente al mes anterior">{formatSoles(sheet.bloque90.anterior)}</Row>
                      <Row label="B) Demanda (90 % de las ventas del mes)">{formatSoles(sheet.bloque90.demanda)}</Row>
                      <Row label="C) Fondo entregado por el SIS (90 % del mes)">{formatSoles(sheet.bloque90.fondoSis)}</Row>
                      <Row label="D) Fondo entregado por interv. sanitaria (90 % del mes)">{formatSoles(sheet.bloque90.fondoInterv)}</Row>
                      <Row label="E) Valorización de exoneraciones en el mes">{formatSoles(sheet.bloque90.exoneracion)}</Row>
                      <Row label="Fondo total disponible" strong>{formatSoles(sheet.bloque90.disponible)}</Row>
                      <Row label="( − ) Valor del abastecimiento del mes">{formatSoles(sheet.bloque90.resta)}</Row>
                      <Row label="Saldo" total>{formatSoles(sheet.bloque90.saldo)}</Row>
                    </>
                  ) : <Row label="Saldo" total>{formatSoles(current?.balances.saldo90 ?? 0)}</Row>}
                </Rows>
              </Block>
            </div>
            <div className={cellClass(3)}>
              <Block title="Cálculo del saldo para gastos (10 %)">
                <Rows>
                  {sheet ? (
                    <>
                      <Row label="A) Saldo existente al mes anterior">{formatSoles(sheet.bloque10.anterior)}</Row>
                      <Row label="B) Demanda (10 % de las ventas del mes)">{formatSoles(sheet.bloque10.demanda)}</Row>
                      <Row label="C) Fondo entregado por el SIS (10 % del mes)">{formatSoles(sheet.bloque10.fondoSis)}</Row>
                      <Row label="D) Fondo entregado por interv. sanitaria (10 % del mes)">{formatSoles(sheet.bloque10.fondoInterv)}</Row>
                      <Row label="E) Valorización de exoneraciones en el mes">{formatSoles(sheet.bloque10.exoneracion)}</Row>
                      <Row label="Fondo total disponible" strong>{formatSoles(sheet.bloque10.disponible)}</Row>
                      <Row label="( − ) Gastos efectuados en el mes">{formatSoles(sheet.bloque10.resta)}</Row>
                      <Row label="Saldo" total>{formatSoles(sheet.bloque10.saldo)}</Row>
                    </>
                  ) : <Row label="Saldo" total>{formatSoles(current?.balances.saldo10 ?? 0)}</Row>}
                </Rows>
              </Block>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-slate-300 bg-slate-800 px-4 py-3 text-white md:px-5 lg:col-span-2">
              <span className="text-[13.5px] font-black">Saldo total (100 %) <span className="font-semibold text-slate-400">· saldo para medicamentos (90 %) + saldo para gastos (10 %)</span></span>
              <span className="whitespace-nowrap text-[15px] font-black tabular-nums">{formatSoles(sheet?.saldoTotal ?? ((current?.balances.saldo90 ?? 0) + (current?.balances.saldo10 ?? 0)))}</span>
            </div>
            {/* Al final, las listas que crecen (el hospital tiene muchos T6). */}
            <div className={cellClass(4)}>
              <Block title="Relación de depósitos al banco">
                <DocTable
                  head={["Fecha", "N° papeleta depósito", "Importe"]}
                  empty={book?.noVenta ? "No hubo venta." : "No depositó."}
                  editable={editable}
                  onAdd={editable ? () => edit((d) => ({ ...d, depositos: [...d.depositos, newDeposit()] })) : undefined}
                  addLabel="Agregar T6"
                  rows={shownData!.depositos.map((d, i) => ({
                    key: String(i),
                    fecha: d.fecha,
                    doc: d.numero,
                    amount: d.importe,
                    sub: webData && payOptions.length > 1 ? (
                      <button type="button" disabled={!editable} onClick={() => setDialog({ kind: "t6", index: i })} className={`text-left text-[11.5px] ${d.paga && d.paga.length === 0 ? "font-bold text-red-700" : "text-slate-500"} ${editable ? "font-semibold text-teal-700 hover:underline" : ""}`}>
                        {paysNote(d, period, monthName(period))}{editable ? " ▾" : ""}
                      </button>
                    ) : null,
                    onFecha: (v) => setDeposit(i, { fecha: v }),
                    onDoc: (v) => setDeposit(i, { numero: v.replace(/\s/g, "") }),
                    onAmount: (v) => edit((x) => ({ ...x, depositos: x.depositos.map((y, j) => (j === i ? setDepositAmount(y, v) : y)) })),
                    onRemove: () => edit((x) => ({ ...x, depositos: x.depositos.filter((_, j) => j !== i) })),
                  }))}
                />
                <Notes items={notes.depositos} {...noteProps} />
              </Block>
            </div>
            <div className={cellClass(5)}>
              <Block title="Abastecimiento medicamentos">
                <GuideTable
                  guides={webData ? webData.sismed.guias : book?.guias ?? []}
                  editable={editable}
                  onToggle={(i, ime) => edit((d) => ({ ...d, sismed: { ...d.sismed, guias: d.sismed.guias.map((g, j) => (j === i ? { ...g, ime } : g)) } }))}
                />
              </Block>
            </div>
            <div className="min-w-0 border-t border-slate-300 lg:col-span-2">
              <Block title="Deuda al cierre del mes">
                <div className="space-y-1 px-4 py-3 text-[13.5px] text-slate-700 md:px-5">
                  {ledger ? debtLines(ledger, period, book, shownBook).map((line, i) => <p key={i} className={line.tone === "danger" ? "font-bold text-red-700" : ""}>{line.text}</p>) : <p>—</p>}
                </div>
              </Block>
            </div>
          </div>
        </article>
      )}

      {dirty && (
        <ModuleFooterPortal>
          <div className="flex items-center gap-3 border-t border-slate-200 bg-white px-4 py-3 md:px-6">
            <p className={`min-w-0 flex-1 text-[13.5px] font-semibold ${blocked ? "text-amber-700" : "text-slate-600"}`}>{blocked ?? "Cambios sin guardar"}</p>
            <button type="button" disabled={saving} onClick={() => { setDraft(null); setReg(undefined); setEditMode(false); }} className={dialogSecondaryButton}>Descartar</button>
            <button type="button" disabled={saving || Boolean(blocked)} onClick={() => void save()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{current ? (book ? "Guardar regularización" : "Guardar corrección") : "Guardar IME"}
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


const STATUS_STYLE: Record<Tone, string> = {
  success: "bg-emerald-100 text-emerald-800", warning: "bg-amber-100 text-amber-800", info: "bg-teal-100 text-teal-800", neutral: "bg-slate-200 text-slate-700",
  serious: "bg-orange-100 text-orange-800", danger: "bg-red-100 text-red-800", notice: "bg-violet-100 text-violet-800", locked: "bg-slate-800 text-white",
};

/** La celda de un bloque en la rejilla de dos columnas: líneas entre bloques, como el formato. */
const cellClass = (index: number) => `min-w-0 ${index % 2 === 0 ? "lg:border-r" : ""} border-slate-300 ${index >= 4 ? "max-lg:border-b" : "border-b"}`;

/** Una casilla de la cabecera del formato: etiqueta pequeña y el dato. */
const Cell: React.FC<{ label: string; children: React.ReactNode; className?: string; last?: boolean }> = ({ label, children, className = "", last }) => (
  <div className={`min-w-0 border-slate-300 px-4 py-2.5 max-md:border-b md:px-5 ${last ? "" : "md:border-r"} ${className}`}>
    <p className="text-[10.5px] font-black uppercase tracking-wider text-slate-400">{label}</p>
    <div className="mt-0.5 truncate text-[14.5px] font-bold text-slate-900">{children}</div>
  </div>
);

/** Un bloque del formato con su encabezado, como las secciones de la hoja IME. */
const Block: React.FC<{ title: string; children: React.ReactNode; className?: string }> = ({ title, children, className = "" }) => (
  <section className={className}>
    <h3 className="border-b border-slate-200 border-l-[3px] border-l-teal-600 bg-slate-100/80 px-4 py-2 text-[11px] font-black uppercase tracking-wider text-slate-700 md:px-5">{title}</h3>
    {children}
  </section>
);

/** `fill`: las filas se reparten por igual el alto libre de su casilla (que debe ser una columna flex). */
const Rows: React.FC<{ children: React.ReactNode; fill?: boolean }> = ({ children, fill }) => <div className={`divide-y divide-slate-100 ${fill ? "contents [&>*]:flex-auto" : ""}`}>{children}</div>;

/** Una fila «concepto | importe» del formato. */
const Row: React.FC<{ label: string; children: React.ReactNode; strong?: boolean; total?: boolean; grand?: boolean }> = ({ label, children, strong, total, grand }) => (
  <div className={`flex min-h-[38px] items-center justify-between gap-4 px-4 text-[13px] md:px-5 ${grand ? "bg-slate-800 text-white" : total ? "bg-teal-50/70" : ""}`}>
    <span className={`min-w-0 py-1.5 ${grand ? "font-black" : total || strong ? "font-bold text-slate-900" : "text-slate-600"}`}>{label}</span>
    <span className={`shrink-0 whitespace-nowrap tabular-nums ${grand ? "font-black" : total ? "font-black text-teal-900" : strong ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>{children}</span>
  </div>
);

/** Recetas, reembolsos y fondos: una tabla de tres columnas con su fila de total. */
const FormTable: React.FC<{ head: [string, string, string]; rows: Array<[React.ReactNode, React.ReactNode, React.ReactNode]>; total?: [React.ReactNode, React.ReactNode, React.ReactNode]; empty?: string }> = ({ head, rows, total, empty }) => (
  <table className="w-full text-[13px]">
    <thead>
      <tr className="border-b border-slate-200 text-[10.5px] font-black uppercase tracking-wider text-slate-400">
        <th className="px-4 py-1.5 text-left font-black md:px-5">{head[0]}</th>
        <th className="w-28 px-3 py-1.5 text-right font-black">{head[1]}</th>
        <th className="w-28 px-4 py-1.5 text-right font-black md:pr-5">{head[2]}</th>
      </tr>
    </thead>
    <tbody className="divide-y divide-slate-100">
      {rows.length === 0 && empty && <tr><td colSpan={3} className="px-4 py-2.5 text-slate-400 md:px-5">{empty}</td></tr>}
      {rows.map((r, i) => (
        <tr key={i} className="h-[38px]">
          <td className="px-4 text-slate-600 md:px-5">{r[0]}</td>
          <td className="whitespace-nowrap px-3 text-right font-semibold tabular-nums text-slate-800">{r[1]}</td>
          <td className="whitespace-nowrap px-4 text-right font-semibold tabular-nums text-slate-800 md:pr-5">{r[2]}</td>
        </tr>
      ))}
      {total && (
        <tr className="h-[38px] bg-teal-50/70 font-black text-teal-900">
          <td className="px-4 md:px-5">{total[0]}</td>
          <td className="whitespace-nowrap px-3 text-right tabular-nums">{total[1]}</td>
          <td className="whitespace-nowrap px-4 text-right tabular-nums md:pr-5">{total[2]}</td>
        </tr>
      )}
    </tbody>
  </table>
);

/** Una casilla para escribir dentro del formato. */
const CellInput: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string; align?: "left" | "right"; type?: string; mono?: boolean }> = ({ value, onChange, placeholder, align = "right", type = "text", mono }) => (
  <input
    type={type}
    value={value}
    placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
    className={`h-8 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-[13px] font-semibold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 ${align === "right" ? "text-right" : "text-left"} ${mono ? "font-mono" : ""} ${align === "right" ? "sm:w-36" : "max-w-[16rem]"}`}
  />
);

/** Depósitos, guías y gastos: fecha, documento e importe, con su importe total. Con `editable`, casillas para escribir. */
const DocTable: React.FC<{
  head: [string, string, string];
  empty: string;
  editable?: boolean;
  onAdd?: () => void;
  addLabel?: string;
  rows: Array<{ key: string; fecha: string; doc: string; amount: number; sub?: React.ReactNode; onFecha?: (v: string) => void; onDoc?: (v: string) => void; onAmount?: (v: number) => void; onRemove?: () => void }>;
}> = ({ head, empty, editable, onAdd, addLabel, rows }) => (
  <div>
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-slate-200 text-[10.5px] font-black uppercase tracking-wider text-slate-400">
          <th className="py-1.5 pl-4 pr-2 text-left font-black md:pl-5">{head[0]}</th>
          <th className="px-2 py-1.5 text-left font-black">{head[1]}</th>
          <th className="py-1.5 pl-2 pr-4 text-right font-black md:pr-5">{head[2]}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.length === 0 && <tr><td colSpan={3} className="px-4 py-2.5 text-slate-400 md:px-5">{empty}</td></tr>}
        {rows.map((r) => (
          <tr key={r.key} className="align-top">
            <td className="whitespace-nowrap py-2 pl-4 pr-2 text-slate-600 md:pl-5">
              {editable && r.onFecha
                ? <input type="date" aria-label="Fecha" value={/^\d{4}-\d{2}-\d{2}$/.test(r.fecha) ? r.fecha : ""} onChange={(e) => r.onFecha!(e.target.value)} className="h-8 w-[8.5rem] rounded-md border border-slate-300 px-1.5 text-[12.5px] outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20" />
                : dayLabel(r.fecha)}
            </td>
            <td className="px-2 py-2 text-slate-800">
              {editable && r.onDoc ? <CellInput value={r.doc} onChange={r.onDoc} align="left" mono={head[1].startsWith("N°")} /> : <span className={head[1].startsWith("Detalle") ? "" : "font-mono"}>{r.doc || "—"}</span>}
              {r.sub && <div className="mt-1">{r.sub}</div>}
            </td>
            <td className="whitespace-nowrap py-2 pl-2 pr-4 text-right font-semibold tabular-nums text-slate-900 md:pr-5">
              {editable && r.onAmount ? (
                <span className="flex items-center justify-end gap-1">
                  <DecimalInput aria-label="Importe" value={r.amount} onChange={r.onAmount} placeholder="0,00" className="h-8 w-24 rounded-md border border-slate-300 px-2 text-right text-[13px] font-semibold outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20" />
                  {r.onRemove && <button type="button" aria-label="Quitar" onClick={r.onRemove} className="grid h-8 w-7 place-items-center text-slate-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                </span>
              ) : formatSoles(r.amount)}
            </td>
          </tr>
        ))}
        <tr className="h-[38px] bg-teal-50/70 font-black text-teal-900">
          <td colSpan={2} className="pl-4 md:pl-5">Importe total</td>
          <td className={`whitespace-nowrap pl-2 pr-4 text-right tabular-nums md:pr-5 ${editable ? "pr-11 md:pr-12" : ""}`}>{formatSoles(round2(rows.reduce((t, r) => t + (r.amount || 0), 0)))}</td>
        </tr>
      </tbody>
    </table>
    {onAdd && <button type="button" onClick={onAdd} className="mx-4 my-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-teal-700 hover:underline md:mx-5"><Plus className="h-4 w-4" />{addLabel}</button>}
  </div>
);

/**
 * Las guías de ingreso del almacén del mes con su referencia. Entran al IME las SISMED; las demás
 * se ven en gris. Al registrar o corregir se marca cuáles entran, por si la referencia engaña.
 */
const GuideTable: React.FC<{ guides: ImeGuide[]; editable: boolean; onToggle: (index: number, ime: boolean) => void }> = ({ guides, editable, onToggle }) => {
  const total = round2(guides.filter(guideInIme).reduce((t, g) => t + g.importe, 0));
  const withRef = guides.some((g) => g.referencia !== undefined);
  return (
    <div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-slate-200 text-[10.5px] font-black uppercase tracking-wider text-slate-400">
            {editable && <th className="w-10 py-1.5 pl-4 text-left font-black md:pl-5"><span className="sr-only">Entra al IME</span></th>}
            <th className={`py-1.5 pr-2 text-left font-black ${editable ? "" : "pl-4 md:pl-5"}`}>Fecha</th>
            <th className="px-2 py-1.5 text-left font-black">Guía de remisión</th>
            {withRef && <th className="px-2 py-1.5 text-left font-black">Referencia</th>}
            <th className="py-1.5 pl-2 pr-4 text-right font-black md:pr-5">Importe</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {guides.length === 0 && <tr><td colSpan={5} className="px-4 py-2.5 text-slate-400 md:px-5">No llegaron guías del almacén este mes.</td></tr>}
          {guides.map((g, i) => {
            const inIme = guideInIme(g);
            return (
              <tr key={`${g.numero}-${i}`} className={inIme ? "" : "text-slate-400"}>
                {editable && (
                  <td className="py-2 pl-4 md:pl-5">
                    <input type="checkbox" aria-label={`La guía ${g.numero} entra al IME`} checked={inIme} onChange={(e) => onToggle(i, e.target.checked)} className="h-4 w-4 accent-teal-600" />
                  </td>
                )}
                <td className={`whitespace-nowrap py-2 pr-2 ${editable ? "" : "pl-4 md:pl-5"} ${inIme ? "text-slate-600" : ""}`}>{dayLabel(g.fecha)}</td>
                <td className={`px-2 py-2 font-mono ${inIme ? "text-slate-800" : ""}`}>{g.numero}</td>
                {withRef && (
                  <td className="px-2 py-2">
                    <span className={inIme ? "text-slate-700" : ""}>{g.referencia || "—"}</span>
                    {!inIme && <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-500">no entra</span>}
                  </td>
                )}
                <td className={`whitespace-nowrap py-2 pl-2 pr-4 text-right font-semibold tabular-nums md:pr-5 ${inIme ? "text-slate-900" : "line-through"}`}>{formatSoles(g.importe)}</td>
              </tr>
            );
          })}
          <tr className="h-[38px] bg-teal-50/70 font-black text-teal-900">
            <td colSpan={(editable ? 1 : 0) + (withRef ? 3 : 2)} className="pl-4 md:pl-5">Importe total (guías SISMED)</td>
            <td className="whitespace-nowrap pl-2 pr-4 text-right tabular-nums md:pr-5">{formatSoles(total)}</td>
          </tr>
        </tbody>
      </table>
      {editable && guides.length > 0 && <p className="px-4 py-2 text-[12px] text-slate-500 md:px-5">Marque solo las guías SISMED que llegaron. Las demás (Estrategia, Transferencias) no van al IME.</p>}
    </div>
  );
};

type Note = { key: string; level: "error" | "explain"; issue?: ImeIssue; text: string };

/** Lo que no cuadra en un bloque, debajo de él. El responsable explica lo amarillo ahí mismo. */
const Notes: React.FC<{ items: Note[]; reasons: Map<string, string>; onExplain?: (issue: ImeIssue, reason: string) => void }> = ({ items, reasons, onExplain }) =>
  items.length ? (
    <ul className="space-y-1.5 border-t border-slate-100 px-4 py-2.5 md:px-5">
      {items.map((n) => {
        const reason = n.issue ? reasons.get(n.issue.code) : undefined;
        return (
          <li key={n.key} className={`text-[12.5px] ${n.level === "error" ? "font-semibold text-red-700" : "text-amber-800"}`}>
            <span>{n.level === "error" ? "✕" : "⚠"} {n.text}</span>
            {reason && !onExplain && <span className="text-slate-600"> Explicó: <b>{reason}</b>.</span>}
            {onExplain && n.issue && n.level === "explain" && (
              <div className="mt-1 max-w-sm">
                <CustomSelect
                  size="sm"
                  ariaLabel="Explicación"
                  placeholder="Elija la explicación"
                  value={reason ?? ""}
                  onChange={(v) => onExplain(n.issue!, v)}
                  options={[...(n.issue.reasons ?? []), ...(reason && !(n.issue.reasons ?? []).includes(reason) ? [reason] : [])].map((r) => ({ value: r, label: r }))}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  ) : null;

const sheetNotes = (review: ImeMonthReview, expenseIssues: ImeIssue[]) => {
  const of = (issues: ImeIssue[]): Note[] => issues.map((i) => ({ key: i.code, level: i.level, issue: i, text: i.level === "error" ? i.message : issueFact(i) }));
  const t6 = review.checks.find((c) => c.id === "t6");
  const extra: Note[] = t6 && t6.flag === "T6 no suman" ? [{ key: "t6-suma", level: "explain", text: t6.detail }] : [];
  return { boletas: of(review.boletaIssues), depositos: [...extra, ...of(review.depositIssues)], gastos: of(expenseIssues) };
};

/** Qué paga un T6, debajo de su número: «paga la venta de noviembre», «paga la deuda de octubre 2026». */
const paysNote = (d: ImeDeposit, period: ImePeriod, mes: string) => {
  if (d.paga && d.paga.length === 0) return "Falta decir qué paga";
  const pays = d.paga && d.paga.length ? d.paga : [{ period, amount: d.importe }];
  return `Paga ${pays.map((p) => (p.period === period ? `la venta de ${mes}` : `la deuda de ${periodLabel(p.period)}`) + (pays.length > 1 ? ` (${formatSoles(p.amount)})` : "")).join(" y ")}`;
};

/** El pie del formato: qué se regularizó y qué se debe, como lo escribe el libro. */
const debtLines = (ledger: ImeLedger, period: ImePeriod, book: ImeBookData | null, shownBook: ImeBookData | null): Array<{ text: string; tone?: "danger" }> => {
  const lines: Array<{ text: string; tone?: "danger" }> = [];
  if (book && !shownBook?.regularizado && book.regularizacion) lines.push({ text: book.regularizacion });
  else {
    const paid = ledger.rows.filter((r) => !r.current && r.pago > 0.004);
    if (paid.length) lines.push({ text: `Se regularizó: ${paid.map((r) => `${formatSoles(r.pago)} de ${periodLabel(r.period)}`).join(", ")}.${shownBook?.regularizado?.nota ? ` ${shownBook.regularizado.nota}` : ""}` });
  }
  if (ledger.debe > 0.004) lines.push({ text: `Debe ${ledger.deudas.map((d) => `${formatSoles(d.amount)} de ${d.period === period ? `este mes, ${periodLabel(d.period)}` : periodLabel(d.period)}`).join(", ")}.`, tone: "danger" });
  else lines.push({ text: "No debe nada." });
  return lines;
};
