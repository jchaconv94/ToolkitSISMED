import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Banknote, CheckCircle2, FileText, Landmark, Loader2, Minus, Pencil, Plus,
  Receipt, Save, ShoppingBag, Trash2, Truck, XCircle,
} from "lucide-react";
import {
  boletasUsadas, checkBoletas, checkDeposits, checkExpenses, imeMonth, issueFact, monthName, periodLabel, round2, ventasPorBoletas,
  type ImeBalances, type ImeBoletas, type ImeDeposit, type ImeExpense, type ImeIssue, type ImeLastBoleta, type ImePayment, type ImePeriod, type ImeResult,
} from "../services/imeCalc";
import type { ImeExplanation, ImeSismedData, ImeWebData } from "../services/imeStore";
import { formatSoles } from "../services/numberFormat";
import { useModuleHeaderOverride } from "../contexts/ModuleHeaderContext";
import { ImeSummary } from "./ImeSummary";
import { ModuleFooterPortal } from "./ui/ModuleHeaderSlot";

/**
 * Registro del IME paso a paso (pedido del usuario del 2026-12-01: «tiene que ser 100 % amigable
 * para el personal que lo utiliza; son personas que no saben manejar computadora»). Una pregunta
 * por pantalla, lo que sale del SISMED ya escrito, y cada caso raro se detiene a pedir una
 * explicación en vez de dejar pasar el error.
 */
type StepId = "ventas" | "boletas" | "depositos" | "gastos" | "revisar";

const STEP_LABEL: Record<StepId, string> = {
  ventas: "Ventas",
  boletas: "Boletas",
  depositos: "Depósitos",
  gastos: "Gastos",
  revisar: "Enviar",
};

/** Hoy, «2027-02-05», en la hora de este equipo. */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const T6_NUMBER = /^\d{4,12}$/;

const fieldClass = "h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-[16px] text-slate-900 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15";

const toNumber = (value: string) => {
  const parsed = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
};

const Question: React.FC<{ title: string; help?: React.ReactNode }> = ({ title, help }) => (
  <div className="mb-5">
    <h2 className="text-[22px] font-black leading-tight text-slate-900 md:text-[26px]">{title}</h2>
    {help && <p className="mt-1.5 text-[15px] leading-relaxed text-slate-600">{help}</p>}
  </div>
);

const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = "" }) => (
  <div className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5 ${className}`}>{children}</div>
);

/** Dos respuestas grandes, como botones de un cajero. */
const Choice: React.FC<{ value: boolean | null; yes: string; no: string; yesHint?: string; noHint?: string; onChange: (v: boolean) => void }> = ({ value, yes, no, yesHint, noHint, onChange }) => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
    {([[true, yes, yesHint], [false, no, noHint]] as const).map(([v, label, hint]) => (
      <button
        key={String(v)}
        type="button"
        onClick={() => onChange(v)}
        className={`flex min-h-[64px] items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition ${
          value === v ? "border-teal-600 bg-teal-50" : "border-slate-200 bg-white hover:border-teal-300"
        }`}
      >
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${value === v ? "border-teal-600 bg-teal-600" : "border-slate-300"}`}>
          {value === v && <span className="h-2 w-2 rounded-full bg-white" />}
        </span>
        <span>
          <span className="block text-[16px] font-bold text-slate-900">{label}</span>
          {hint && <span className="block text-[13px] text-slate-500">{hint}</span>}
        </span>
      </button>
    ))}
  </div>
);

/** Un error que hay que corregir o algo que hay que explicar, en palabras simples. */
const IssueCard: React.FC<{ issue: ImeIssue; explanation?: string; onExplain: (text: string) => void }> = ({ issue, explanation, onExplain }) => {
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState("");
  if (issue.level === "error") {
    return (
      <div className="flex gap-3 rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
        <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
        <p className="text-[15px] font-semibold text-red-800">{issue.message}</p>
      </div>
    );
  }
  if (explanation) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] text-slate-700">{issueFact(issue)}</p>
          <p className="mt-1 text-[15px] font-bold text-emerald-800">Explicación: {explanation}</p>
        </div>
        <button type="button" onClick={() => onExplain("")} className="shrink-0 text-[13px] font-bold text-teal-700 underline">Cambiar</button>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="text-[15px] font-semibold text-amber-900">{issue.message}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 pl-8">
        {issue.reasons?.map((reason) => (
          <button key={reason} type="button" onClick={() => onExplain(reason)} className="min-h-[44px] rounded-xl border border-amber-300 bg-white px-3.5 text-[14px] font-semibold text-slate-800 hover:border-teal-500 hover:bg-teal-50">
            {reason}
          </button>
        ))}
        <button type="button" onClick={() => setCustom(true)} className="min-h-[44px] rounded-xl border border-dashed border-amber-400 px-3.5 text-[14px] font-semibold text-amber-800">
          Otro motivo…
        </button>
      </div>
      {custom && (
        <div className="mt-3 flex flex-col gap-2 pl-8 sm:flex-row">
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Escriba qué pasó" className={fieldClass} />
          <button type="button" disabled={text.trim().length < 5} onClick={() => onExplain(text.trim())} className="h-12 shrink-0 rounded-xl bg-teal-600 px-5 text-[15px] font-bold text-white disabled:bg-slate-200 disabled:text-slate-400">
            Guardar explicación
          </button>
        </div>
      )}
    </div>
  );
};

const Issues: React.FC<{ issues: ImeIssue[]; explanations: Record<string, string>; onExplain: (code: string, text: string) => void }> = ({ issues, explanations, onExplain }) =>
  issues.length ? (
    <div className="mt-4 space-y-3">
      {issues.map((issue) => (
        <IssueCard key={issue.code} issue={issue} explanation={explanations[issue.code]} onExplain={(text) => onExplain(issue.code, text)} />
      ))}
    </div>
  ) : null;

const Fact: React.FC<{ icon: React.ReactNode; title: React.ReactNode; detail?: React.ReactNode }> = ({ icon, title, detail }) => (
  <div className="flex items-start gap-3 py-3">
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>
    <div className="min-w-0">
      <p className="text-[16px] font-bold text-slate-900">{title}</p>
      {detail && <p className="text-[14px] text-slate-500">{detail}</p>}
    </div>
  </div>
);

const Stepper: React.FC<{ steps: StepId[]; current: number }> = ({ steps, current }) => (
  <>
    <div className="mb-5 md:hidden">
      <div className="flex items-center justify-between text-[13px] font-bold">
        <span className="text-teal-700">Paso {current + 1} de {steps.length}</span>
        <span className="text-slate-500">{STEP_LABEL[steps[current]]}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${((current + 1) / steps.length) * 100}%` }} />
      </div>
    </div>
    <ol className="mb-6 hidden items-center gap-2 md:flex">
      {steps.map((step, i) => (
        <li key={step} className="flex flex-1 items-center gap-2">
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[14px] font-black ${
            i < current ? "bg-teal-600 text-white" : i === current ? "bg-teal-600 text-white ring-4 ring-teal-100" : "bg-slate-200 text-slate-500"
          }`}>
            {i < current ? <CheckCircle2 className="h-5 w-5" /> : i + 1}
          </span>
          <span className={`text-[14px] font-bold ${i <= current ? "text-slate-900" : "text-slate-400"}`}>{STEP_LABEL[step]}</span>
          {i < steps.length - 1 && <span className={`h-0.5 flex-1 rounded ${i < current ? "bg-teal-600" : "bg-slate-200"}`} />}
        </li>
      ))}
    </ol>
  </>
);

/**
 * `embedded`: el IME del mes es la pantalla principal del responsable (sin flecha propia ni
 * «Salir»). Un IME ya registrado se abre para corregirlo: el responsable si se equivocó y el
 * informático SISMED de la UNGET cuando recibe el informe (decisión del usuario del 2026-12-01:
 * lo corrige ahí y queda corregido, no vuelve a la farmacia).
 */
export interface ImeWizardProps {
  site: { code: string; name: string };
  period: ImePeriod;
  /** Saldos con que cerró el mes anterior. */
  prev: ImeBalances;
  lastBoleta: ImeLastBoleta | null;
  sismed: ImeSismedData;
  /** El IME ya registrado, para corregirlo. */
  existing?: ImeWebData;
  /** Debajo de lo leído del SISMED: cuándo se leyó y «Volver a leer». */
  sismedNote?: React.ReactNode;
  /** En qué otro IME está cada número de T6 (número → «noviembre 2026»). */
  checkT6?: (numbers: string[]) => Promise<Map<string, string>>;
  onSave: (data: ImeWebData, result: ImeResult) => Promise<void>;
  onBack?: () => void;
  embedded?: boolean;
}

export const ImeWizard: React.FC<ImeWizardProps> = ({ site, period, prev, lastBoleta, sismed, existing, sismedNote, checkT6, onSave, onBack, embedded = false }) => {
  const editing = Boolean(existing);
  const hadSales = sismed.ventas > 0 || sismed.venta > 0;
  const steps: StepId[] = hadSales ? ["ventas", "boletas", "depositos", "gastos", "revisar"] : ["ventas", "depositos", "gastos", "revisar"];
  const [current, setCurrent] = useState(0);
  const step = steps[current];
  const mes = monthName(period);

  const [boletas, setBoletas] = useState<ImeBoletas>(() =>
    existing?.boletas.rangos.length || !hadSales
      ? existing?.boletas ?? { rangos: [], anuladas: 0 }
      : { rangos: [{ serie: lastBoleta?.serie ?? "", del: lastBoleta ? lastBoleta.al + 1 : 0, al: 0 }], anuladas: 0 },
  );
  const [editStart, setEditStart] = useState(!lastBoleta || Boolean(existing));
  const [deposited, setDeposited] = useState<boolean | null>(existing ? existing.depositos.length > 0 : null);
  const [depositos, setDepositos] = useState<ImeDeposit[]>(existing?.depositos ?? []);
  const [spent, setSpent] = useState<boolean | null>(existing ? existing.gastos.length > 0 : null);
  const [gastos, setGastos] = useState<ImeExpense[]>(existing?.gastos ?? []);
  const [explanations, setExplanations] = useState<Record<string, string>>(() => Object.fromEntries((existing?.explicaciones ?? []).map((e) => [e.code, e.reason])));
  const [usedElsewhere, setUsedElsewhere] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);

  useModuleHeaderOverride(embedded ? null : { title: `${editing ? "Corregir IME" : "IME"} de ${periodLabel(period)}`, subtitle: site.name, onBack });

  const usedDeposits = useMemo(() => (deposited ? depositos : []), [deposited, depositos]);
  const usedExpenses = useMemo(() => (spent ? gastos : []), [spent, gastos]);
  const result = useMemo(
    () => imeMonth(prev, {
      depositos: usedDeposits, ventaSismed: sismed.venta, consumoSis: sismed.sis, consumoInterv: sismed.interv,
      exoneracion90: 0, exoneracion10: 0, guias: sismed.guias, gastos: usedExpenses, fondos: [],
    }, period),
    [prev, usedDeposits, usedExpenses, sismed, period],
  );

  const boletaIssues = useMemo(() => (hadSales ? checkBoletas(boletas, sismed.ventas, lastBoleta) : []), [hadSales, boletas, sismed.ventas, lastBoleta]);
  const depositIssues = useMemo(
    () => (deposited === null ? [] : checkDeposits(usedDeposits, period, result.deuda, { today: todayIso(), usedElsewhere })),
    [deposited, usedDeposits, period, result.deuda, usedElsewhere],
  );
  const expenseIssues = useMemo(() => checkExpenses(usedExpenses, period, result.bloque10.disponible), [usedExpenses, period, result.bloque10.disponible]);

  const nothingToDeposit = result.deuda.porDepositar <= 0.004;
  const issuesOf: Record<StepId, ImeIssue[]> = { ventas: [], boletas: boletaIssues, depositos: depositIssues, gastos: expenseIssues, revisar: [] };
  const pending = (s: StepId): string | null => {
    if (s === "boletas" && boletas.rangos.some((r) => !(r.al > 0))) return `Escriba su última boleta de ${mes}.`;
    if (s === "depositos" && !nothingToDeposit && deposited === null) return "Responda si depositó en el banco.";
    if (s === "depositos" && deposited && depositos.length === 0) return "Agregue su T6.";
    if (s === "depositos" && deposited && depositos.some((d) => d.paga && d.paga.length === 0)) return "Marque qué paga cada T6.";
    if (s === "gastos" && spent === null) return "Responda si compró algo con el 10 %.";
    const issues = issuesOf[s];
    if (issues.some((i) => i.level === "error")) return "Corrija lo que está en rojo.";
    if (issues.some((i) => i.level === "explain" && !explanations[i.code])) return "Explique lo que está en amarillo.";
    return null;
  };
  const blocked = pending(step);
  const allExplained = [...boletaIssues, ...depositIssues, ...expenseIssues].filter((i) => i.level === "explain");

  // Un T6 que ya está en otro IME se avisa mientras se escribe (lo confirma el servidor al guardar).
  const t6Key = usedDeposits.map((d) => d.numero.trim()).filter((n) => T6_NUMBER.test(n)).sort().join(",");
  useEffect(() => {
    if (!checkT6 || !t6Key) { setUsedElsewhere(new Map()); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkT6(t6Key.split(",")).then((found) => { if (!cancelled) setUsedElsewhere(found); }).catch(() => undefined);
    }, 400);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [checkT6, t6Key]);

  const save = async () => {
    const explicaciones: ImeExplanation[] = allExplained.map((i) => ({ code: i.code, message: issueFact(i), reason: explanations[i.code] ?? "" }));
    const data: ImeWebData = {
      kind: "web",
      boletas: hadSales ? boletas : { rangos: [], anuladas: 0 },
      depositos: usedDeposits,
      gastos: usedExpenses,
      fondos: existing?.fondos ?? [],
      sismed,
      explicaciones,
    };
    setSaving(true);
    try {
      await onSave(data, result);
    } finally {
      setSaving(false);
    }
  };

  const explain = (code: string, text: string) => setExplanations((e) => {
    const next = { ...e };
    if (text) next[code] = text;
    else delete next[code];
    return next;
  });
  const setRange = (index: number, patch: Partial<ImeBoletas["rangos"][number]>) =>
    setBoletas((b) => ({ ...b, rangos: b.rangos.map((r, i) => (i === index ? { ...r, ...patch } : r)) }));
  const setDeposit = (index: number, patch: Partial<ImeDeposit>) => setDepositos((list) => list.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  const setExpense = (index: number, patch: Partial<ImeExpense>) => setGastos((list) => list.map((g, i) => (i === index ? { ...g, ...patch } : g)));

  const debtLines = result.deuda.anteriores;

  // Qué paga cada T6: la venta del mes (si hubo) y las deudas de meses anteriores. Con una sola
  // opción no se pregunta; con varias, el responsable marca cuáles y, si son varias, cuánto a cada una.
  const payOptions: { period: ImePeriod; label: string; owed: number; current: boolean }[] = [
    ...(hadSales ? [{ period, label: `Venta de ${mes}`, owed: sismed.venta, current: true }] : []),
    ...debtLines.map((d) => ({ period: d.period, label: `Deuda de ${periodLabel(d.period)}`, owed: d.amount, current: false })),
  ];
  const newDeposit = (): ImeDeposit => ({
    fecha: "", numero: "", importe: 0,
    ...(hadSales ? {} : { paga: payOptions.length === 1 ? [{ period: payOptions[0].period, amount: 0 }] : [] }),
  });
  const selectionOf = (d: ImeDeposit): ImePeriod[] => (d.paga ? d.paga.map((p) => p.period) : [period]);
  const togglePayment = (index: number, target: ImePeriod) => setDepositos((list) => list.map((d, i) => {
    if (i !== index) return d;
    const selected = selectionOf(d);
    const next = selected.includes(target) ? selected.filter((p) => p !== target) : [...selected, target];
    if (next.length <= 1) return { ...d, paga: next.map((p) => ({ period: p, amount: d.importe })) };
    const debts = next.filter((p) => p !== period);
    const paga: ImePayment[] = debts.map((p) => ({
      period: p,
      amount: d.paga?.find((x) => x.period === p && d.paga!.length > 1)?.amount ?? payOptions.find((o) => o.period === p)?.owed ?? 0,
    }));
    if (next.includes(period)) paga.unshift({ period, amount: Math.max(0, round2(d.importe - paga.reduce((t, x) => t + x.amount, 0))) });
    return { ...d, paga };
  }));
  const setPayAmount = (index: number, target: ImePeriod, amount: number) =>
    setDepositos((list) => list.map((d, i) => (i === index ? { ...d, paga: d.paga?.map((p) => (p.period === target ? { ...p, amount } : p)) } : d)));
  const setImporte = (index: number, importe: number) =>
    setDepositos((list) => list.map((d, i) => (i !== index ? d : { ...d, importe, paga: d.paga && d.paga.length === 1 ? [{ ...d.paga[0], amount: importe }] : d.paga })));

  return (
    <div className="mx-auto max-w-3xl pb-28 md:pb-8">
      {!embedded && <p className="mb-1 text-[13px] font-bold uppercase tracking-wider text-slate-400">{site.name} · {site.code}</p>}
      {editing && <p className="mb-4 flex items-center gap-2 text-[14px] font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" />Este IME ya está registrado. Si hay un error, corríjalo y guarde.</p>}
      <Stepper steps={steps} current={current} />

      {step === "ventas" && (
        <>
          <Question
            title={`Esto es lo que dice su SISMED de ${mes}`}
            help="No tiene que escribir nada aquí: se leyó solo del SISMED de esta computadora, con todas sus farmacias y puestos."
          />
          <Card>
            <div className="divide-y divide-slate-100">
              {hadSales
                ? <Fact icon={<Banknote />} title={<>Vendió <span className="text-teal-700">{formatSoles(sismed.venta)}</span></>} detail={`${sismed.ventas} ventas con boleta`} />
                : <Fact icon={<Banknote />} title={`En ${mes} no hubo ventas`} detail="Por eso no le pediremos boletas." />}
              <Fact icon={<FileText />} title={`${sismed.recetas.sis} recetas del SIS`} detail={`valorizadas en ${formatSoles(sismed.sis)}`} />
              <Fact icon={<FileText />} title={`${sismed.recetas.interv} recetas de intervención sanitaria`} />
              <Fact icon={<Truck />} title={`Le llegaron ${sismed.guias.length} guías del almacén`} detail={`por ${formatSoles(result.guias)} (solo guías SISMED)`} />
            </div>
          </Card>
          {sismedNote}
        </>
      )}

      {step === "boletas" && (
        <>
          <Question title={`¿Qué boletas usó en ${mes}?`} help={lastBoleta ? <>El mes pasado terminó en la boleta <b>{lastBoleta.al}</b> de la serie <b>{lastBoleta.serie}</b>. Por eso ya escribimos dónde empieza.</> : "Escriba la serie y la primera y última boleta del mes."} />
          {boletas.rangos.map((r, i) => (
            <Card key={i} className="mb-3">
              {i > 0 && <p className="mb-3 text-[13px] font-bold uppercase tracking-wider text-slate-400">Otra serie</p>}
              {i === 0 && !editStart ? (
                <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
                  <p className="text-[15px] text-slate-700">Serie <b>{r.serie}</b>, desde la boleta <b>{r.del}</b></p>
                  <button type="button" onClick={() => setEditStart(true)} className="inline-flex items-center gap-1 text-[13px] font-bold text-teal-700"><Pencil className="h-3.5 w-3.5" />Cambiar</button>
                </div>
              ) : (
                <div className="mb-4 grid grid-cols-2 gap-3">
                  <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Serie</span><input inputMode="numeric" value={r.serie} onChange={(e) => setRange(i, { serie: e.target.value.trim() })} className={fieldClass} /></label>
                  <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Primera boleta</span><input inputMode="numeric" value={r.del || ""} onChange={(e) => setRange(i, { del: toNumber(e.target.value) })} className={fieldClass} /></label>
                </div>
              )}
              <label className="block">
                <span className="mb-1 block text-[15px] font-bold text-slate-800">¿Cuál fue su última boleta{i > 0 ? " de esta serie" : ""}?</span>
                <input inputMode="numeric" placeholder="Ejemplo: 13644" value={r.al || ""} onChange={(e) => setRange(i, { al: toNumber(e.target.value) })} className={`${fieldClass} text-[20px] font-bold`} />
              </label>
              {i > 0 && <button type="button" onClick={() => setBoletas((b) => ({ ...b, rangos: b.rangos.filter((_, j) => j !== i) }))} className="mt-3 inline-flex items-center gap-1 text-[13px] font-bold text-red-600"><Trash2 className="h-4 w-4" />Quitar esta serie</button>}
            </Card>
          ))}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[15px] font-bold text-slate-800">¿Cuántas boletas anuló o fueron de exoneración?</p>
                <p className="text-[13px] text-slate-500">No cuentan como venta.</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Menos" onClick={() => setBoletas((b) => ({ ...b, anuladas: Math.max(0, b.anuladas - 1) }))} className="grid h-12 w-12 place-items-center rounded-xl border border-slate-300 text-slate-700"><Minus className="h-5 w-5" /></button>
                <span className="w-12 text-center text-[22px] font-black tabular-nums">{boletas.anuladas}</span>
                <button type="button" aria-label="Más" onClick={() => setBoletas((b) => ({ ...b, anuladas: b.anuladas + 1 }))} className="grid h-12 w-12 place-items-center rounded-xl border border-slate-300 text-slate-700"><Plus className="h-5 w-5" /></button>
              </div>
            </div>
          </Card>
          {boletas.rangos.every((r) => r.al >= r.del && r.al > 0) && (
            <div className={`mt-4 rounded-2xl px-4 py-3 text-[15px] ${ventasPorBoletas(boletas) === sismed.ventas ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
              Usó <b>{boletasUsadas(boletas)}</b> boletas{boletas.anuladas ? <> − <b>{boletas.anuladas}</b> anuladas</> : null} = <b>{ventasPorBoletas(boletas)}</b> ventas.
              {" "}El SISMED tiene <b>{sismed.ventas}</b>{ventasPorBoletas(boletas) === sismed.ventas ? " ✓ coinciden." : "."}
            </div>
          )}
          <Issues
            issues={boletaIssues.filter((issue) => !(issue.code.startsWith("boletas-numero-") && !(boletas.rangos[Number(issue.code.split("-").pop())]?.al > 0)))}
            explanations={explanations}
            onExplain={explain}
          />
          <button type="button" onClick={() => setBoletas((b) => ({ ...b, rangos: [...b.rangos, { serie: "", del: 0, al: 0 }] }))} className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-bold text-teal-700">
            <Plus className="h-4 w-4" />También usé boletas de otra serie
          </button>
        </>
      )}

      {step === "depositos" && (
        <>
          <Question
            title={nothingToDeposit ? "No tiene nada que depositar" : `¿Depositó en el banco?`}
            help={nothingToDeposit ? `En ${mes} no hubo ventas y no debe nada de meses anteriores.` : debtLines.length ? "Escriba cada T6 y marque qué pagó: la venta de este mes, alguna deuda o las dos." : "Escriba cada T6 que depositó."}
          />
          {!nothingToDeposit && (
            <Card className="mb-4">
              <p className="mb-2 text-[13px] font-black uppercase tracking-wider text-slate-400">Lo que tenía que depositar</p>
              {debtLines.map((d) => (
                <div key={d.period} className="flex justify-between py-1.5 text-[15px]">
                  <span className="text-red-700">Deuda de {periodLabel(d.period)}</span>
                  <span className="font-bold tabular-nums text-red-700">{formatSoles(d.amount)}</span>
                </div>
              ))}
              {hadSales && (
                <div className="flex justify-between py-1.5 text-[15px]">
                  <span className="text-slate-700">Venta de {mes}</span>
                  <span className="font-bold tabular-nums">{formatSoles(sismed.venta)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 text-[17px] font-black">
                <span>Total</span>
                <span className="tabular-nums">{formatSoles(result.deuda.porDepositar)}</span>
              </div>
            </Card>
          )}
          {!nothingToDeposit && (
            <Choice
              value={deposited}
              yes="Sí, tengo mi T6" yesHint="Uno o varios depósitos"
              no="No deposité este mes" noHint={`Queda como deuda ${formatSoles(result.deuda.porDepositar)}`}
              onChange={(v) => { setDeposited(v); if (v && depositos.length === 0) setDepositos([newDeposit()]); }}
            />
          )}
          {nothingToDeposit && (
            <Choice value={deposited} yes="Igual hice un depósito" no="No deposité" noHint="Es lo normal sin ventas ni deudas" onChange={(v) => { setDeposited(v); if (v && depositos.length === 0) setDepositos([newDeposit()]); }} />
          )}
          {deposited && (
            <div className="mt-4 space-y-3">
              {depositos.map((d, i) => (
                <Card key={i}>
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[15px] font-black text-slate-800">T6 {depositos.length > 1 ? i + 1 : ""}</p>
                    {depositos.length > 1 && <button type="button" onClick={() => setDepositos((l) => l.filter((_, j) => j !== i))} className="inline-flex items-center gap-1 text-[13px] font-bold text-red-600"><Trash2 className="h-4 w-4" />Quitar</button>}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Número del T6</span><input inputMode="numeric" placeholder="260015482" value={d.numero} onChange={(e) => setDeposit(i, { numero: e.target.value.replace(/\s/g, "") })} className={fieldClass} /></label>
                    <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Fecha</span><input type="date" value={d.fecha} onChange={(e) => setDeposit(i, { fecha: e.target.value })} className={fieldClass} /></label>
                    <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Importe</span>
                      <span className="relative block"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[16px] font-bold text-slate-400">S/</span>
                        <input inputMode="decimal" placeholder="0,00" value={d.importe ? String(d.importe).replace(".", ",") : ""} onChange={(e) => setImporte(i, toNumber(e.target.value))} className={`${fieldClass} pl-10 text-right font-bold`} />
                      </span>
                    </label>
                  </div>
                  {payOptions.length > 1 && (
                    <div className="mt-4 border-t border-slate-100 pt-4">
                      <p className="mb-2 text-[15px] font-bold text-slate-800">¿Qué pagó con este T6?</p>
                      <div className="space-y-2">
                        {payOptions.map((o) => {
                          const selected = selectionOf(d).includes(o.period);
                          const multi = selectionOf(d).length > 1;
                          const amount = d.paga?.find((p) => p.period === o.period)?.amount ?? 0;
                          return (
                            <div key={o.period} className={`flex flex-wrap items-center gap-3 rounded-xl border-2 px-3 py-2 ${selected ? "border-teal-600 bg-teal-50/60" : "border-slate-200"}`}>
                              <button type="button" role="checkbox" aria-checked={selected} onClick={() => togglePayment(i, o.period)} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left">
                                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${selected ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 bg-white"}`}>{selected && <CheckCircle2 className="h-4 w-4" />}</span>
                                <span className="min-w-0">
                                  <span className={`block text-[15px] font-bold ${o.current ? "text-slate-900" : "text-red-700"}`}>{o.label}</span>
                                  <span className="block text-[13px] text-slate-500">{o.current ? `vendió ${formatSoles(o.owed)}` : `debe ${formatSoles(o.owed)}`}</span>
                                </span>
                              </button>
                              {selected && multi && (
                                <span className="relative block w-full sm:w-36">
                                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] font-bold text-slate-400">S/</span>
                                  <input aria-label={`Cuánto pagó de ${o.label}`} inputMode="decimal" value={amount ? String(amount).replace(".", ",") : ""} onChange={(e) => setPayAmount(i, o.period, toNumber(e.target.value))} className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-right text-[15px] font-bold outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15" />
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </Card>
              ))}
              <button type="button" onClick={() => setDepositos((l) => [...l, newDeposit()])} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-dashed border-teal-300 px-4 text-[14px] font-bold text-teal-700">
                <Plus className="h-4 w-4" />Agregar otro T6
              </button>
            </div>
          )}
          {deposited !== null && !nothingToDeposit && (
            <Card className="mt-4">
              <p className="mb-2 text-[13px] font-black uppercase tracking-wider text-slate-400">Así queda</p>
              {result.deuda.pagado.map((p) => (
                <p key={`p${p.period}`} className="flex items-center gap-2 py-1 text-[15px] text-emerald-800"><CheckCircle2 className="h-4 w-4 shrink-0" />Pagó {formatSoles(p.amount)} de {periodLabel(p.period)}</p>
              ))}
              {result.deuda.pendientes.map((p) => (
                <p key={`f${p.period}`} className="flex items-center gap-2 py-1 text-[15px] font-bold text-red-700"><XCircle className="h-4 w-4 shrink-0" />Falta depositar {formatSoles(p.amount)} de {periodLabel(p.period)}</p>
              ))}
              {result.deuda.saldo <= 0.004 && result.deuda.deMas === 0 && <p className="mt-1 text-[15px] font-bold text-emerald-700">Todo depositado. No debe nada.</p>}
            </Card>
          )}
          <Issues issues={depositIssues} explanations={explanations} onExplain={explain} />
        </>
      )}

      {step === "gastos" && (
        <>
          <Question title="¿Compró algo con el 10 % de las ventas?" help={<>Tiene <b>{formatSoles(result.bloque10.disponible)}</b> para gastos de la farmacia (útiles, limpieza, mantenimiento…).</>} />
          <Choice value={spent} yes="Sí, compré algo" no="No compré nada" onChange={(v) => { setSpent(v); if (v && gastos.length === 0) setGastos([{ fecha: "", partida: "", detalle: "", documento: "", importe: 0 }]); }} />
          {spent && (
            <div className="mt-4 space-y-3">
              {gastos.map((g, i) => (
                <Card key={i}>
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[15px] font-black text-slate-800">Compra {gastos.length > 1 ? i + 1 : ""}</p>
                    {gastos.length > 1 && <button type="button" onClick={() => setGastos((l) => l.filter((_, j) => j !== i))} className="inline-flex items-center gap-1 text-[13px] font-bold text-red-600"><Trash2 className="h-4 w-4" />Quitar</button>}
                  </div>
                  <label className="mb-3 block"><span className="mb-1 block text-[14px] font-bold text-slate-700">¿Qué compró?</span><input placeholder="Ejemplo: papel bond y tóner" value={g.detalle} onChange={(e) => setExpense(i, { detalle: e.target.value })} className={fieldClass} /></label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Boleta o factura</span><input placeholder="B001-4521" value={g.documento} onChange={(e) => setExpense(i, { documento: e.target.value })} className={fieldClass} /></label>
                    <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Fecha</span><input type="date" value={g.fecha} onChange={(e) => setExpense(i, { fecha: e.target.value })} className={fieldClass} /></label>
                    <label><span className="mb-1 block text-[14px] font-bold text-slate-700">Importe</span>
                      <span className="relative block"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[16px] font-bold text-slate-400">S/</span>
                        <input inputMode="decimal" placeholder="0,00" value={g.importe ? String(g.importe).replace(".", ",") : ""} onChange={(e) => setExpense(i, { importe: toNumber(e.target.value) })} className={`${fieldClass} pl-10 text-right font-bold`} />
                      </span>
                    </label>
                  </div>
                </Card>
              ))}
              <button type="button" onClick={() => setGastos((l) => [...l, { fecha: "", partida: "", detalle: "", documento: "", importe: 0 }])} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-dashed border-teal-300 px-4 text-[14px] font-bold text-teal-700">
                <Plus className="h-4 w-4" />Agregar otra compra
              </button>
            </div>
          )}
          <Issues issues={expenseIssues} explanations={explanations} onExplain={explain} />
        </>
      )}

      {step === "revisar" && (
        <>
          <Question title={editing ? "Revise y guarde los cambios" : "Revise y guarde su IME"} help="Así queda el informe. Si algo no está bien, toque «Atrás» y corríjalo." />
          <Card className="mb-4">
            <div className="divide-y divide-slate-100">
              <Fact icon={<Banknote />} title={hadSales ? `Vendió ${formatSoles(sismed.venta)} en ${mes}` : `En ${mes} no hubo ventas`} detail={hadSales ? `${sismed.ventas} ventas con boleta` : undefined} />
              <Fact icon={<Landmark />} title={result.venta ? `Depositó ${formatSoles(result.venta)} en ${usedDeposits.length} T6` : "No depositó este mes"} detail={result.regularizado ? `de eso, ${formatSoles(result.regularizado)} pagaron deudas de meses anteriores` : undefined} />
              <Fact
                icon={result.deuda.saldo > 0.004 ? <AlertTriangle /> : <CheckCircle2 />}
                title={result.deuda.saldo > 0.004 ? <span className="text-red-700">Falta depositar {formatSoles(result.deuda.saldo)}</span> : "No debe nada"}
                detail={result.deuda.pendientes.map((p) => `${periodLabel(p.period)}: ${formatSoles(p.amount)}`).join(" · ") || undefined}
              />
              {hadSales && boletas.rangos[0] && <Fact icon={<Receipt />} title={`Boletas ${boletas.rangos.map((r) => `serie ${r.serie}, de la ${r.del} a la ${r.al}`).join(" y ")}`} detail={`${ventasPorBoletas(boletas)} ventas`} />}
              <Fact icon={<ShoppingBag />} title={result.gastos ? `Gastó ${formatSoles(result.gastos)} del 10 %` : "No compró nada con el 10 %"} />
            </div>
          </Card>
          {allExplained.length > 0 && (
            <Card className="mb-4 border-amber-200 bg-amber-50/50">
              <p className="mb-2 text-[13px] font-black uppercase tracking-wider text-amber-700">Lo que explicó</p>
              <ul className="space-y-2">
                {allExplained.map((i) => (
                  <li key={i.code} className="text-[14px] text-slate-700">{issueFact(i)} <b className="text-slate-900">— {explanations[i.code]}</b></li>
                ))}
              </ul>
            </Card>
          )}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <p className="border-b border-slate-100 px-4 py-3 text-[14px] font-black text-slate-900">Cifras del Anexo 06</p>
            <ImeSummary result={result} />
          </div>
        </>
      )}

      <ModuleFooterPortal>
        <div className="flex items-center gap-3 border-t border-slate-200 bg-white px-4 py-3 md:px-6">
          {(current > 0 || !embedded) && (
            <button
              type="button"
              onClick={() => (current === 0 ? onBack?.() : setCurrent((c) => c - 1))}
              className="inline-flex h-12 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-[15px] font-bold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />{current === 0 ? "Salir" : "Atrás"}
            </button>
          )}
          {blocked && <p className="hidden min-w-0 flex-1 text-right text-[14px] font-semibold text-amber-700 sm:block">{blocked}</p>}
          <button
            type="button"
            disabled={Boolean(blocked) || saving}
            onClick={() => (step === "revisar" ? void save() : setCurrent((c) => c + 1))}
            className={`ml-auto inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-6 text-[16px] font-bold sm:flex-none ${
              blocked ? "bg-slate-200 text-slate-400" : "bg-teal-600 text-white hover:bg-teal-700"
            }`}
          >
            {step === "revisar"
              ? <>{saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}{saving ? "Guardando…" : editing ? "Guardar cambios" : "Guardar IME"}</>
              : <>Siguiente<ArrowRight className="h-5 w-5" /></>}
          </button>
        </div>
        {blocked && <p className="bg-amber-50 px-4 pb-2 text-center text-[13px] font-semibold text-amber-800 sm:hidden">{blocked}</p>}
      </ModuleFooterPortal>
    </div>
  );
};
