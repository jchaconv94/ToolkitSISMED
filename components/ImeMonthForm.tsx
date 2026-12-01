import React, { useMemo, useState } from "react";
import { Banknote, Database, FileText, Plus, Receipt, RefreshCw, Trash2, Truck, Wallet } from "lucide-react";
import { imeMonth, periodLabel, previousPeriod, recetasPorDemanda, type ImeDeposit, type ImeExpense, type ImeFund } from "../services/imeCalc";
import type { ImeMockMonth } from "../services/imeMock";
import { formatSoles } from "../services/numberFormat";
import { ImeSummary } from "./ImeSummary";
import { CustomSelect } from "./ui/CustomSelect";
import { ModuleFooterPortal } from "./ui/ModuleHeaderSlot";
import { inputClass } from "./ui/kit";
import { useModuleHeaderOverride } from "../contexts/ModuleHeaderContext";

const cellInput = "h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20";

const Section: React.FC<{ title: string; icon: React.ReactNode; hint?: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, icon, hint, aside, children }) => (
  <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
    <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-700 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      <div className="min-w-0 flex-1 basis-[14rem]">
        <h3 className="text-[14px] font-black text-slate-900">{title}</h3>
        {hint && <p className="text-[12px] text-slate-500">{hint}</p>}
      </div>
      {aside && <div className="w-full sm:w-auto">{aside}</div>}
    </header>
    <div className="p-4">{children}</div>
  </section>
);

const Stat: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
    <p className="mt-0.5 text-[15px] font-black tabular-nums text-slate-900">{value}</p>
    {hint && <p className="text-[11.5px] text-slate-500">{hint}</p>}
  </div>
);

const AddButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button type="button" onClick={onClick} className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl border border-dashed border-teal-300 px-3 text-[13px] font-bold text-teal-700 hover:bg-teal-50">
    <Plus className="h-4 w-4" />{children}
  </button>
);

const RemoveButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} aria-label="Quitar" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600">
    <Trash2 className="h-4 w-4" />
  </button>
);

const numberValue = (value: string) => {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
};

export const ImeMonthForm: React.FC<{ month: ImeMockMonth; onBack: () => void }> = ({ month, onBack }) => {
  const [depositos, setDepositos] = useState<ImeDeposit[]>(month.inputs.depositos);
  const [noVenta, setNoVenta] = useState(month.sismed.venta === 0 && month.inputs.depositos.length === 0);
  const [boletas, setBoletas] = useState(month.boletas);
  const [gastos, setGastos] = useState<ImeExpense[]>(month.inputs.gastos);
  const [fondos, setFondos] = useState<ImeFund[]>(month.inputs.fondos);

  useModuleHeaderOverride({ title: `IME de ${periodLabel(month.period)}`, subtitle: month.site.name, onBack });

  const result = useMemo(
    () => imeMonth(month.prev, { ...month.inputs, depositos, gastos, fondos }),
    [month, depositos, gastos, fondos],
  );

  const regularizeOptions = useMemo(() => {
    const options = [{ value: "", label: "Este mes" }];
    let period = month.period;
    for (let i = 0; i < 6; i += 1) {
      period = previousPeriod(period);
      options.push({ value: period, label: periodLabel(period) });
    }
    return options;
  }, [month.period]);

  const setDeposit = (index: number, patch: Partial<ImeDeposit>) =>
    setDepositos((list) => list.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  const setExpense = (index: number, patch: Partial<ImeExpense>) =>
    setGastos((list) => list.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  const setFund = (index: number, patch: Partial<ImeFund>) =>
    setFondos((list) => list.map((f, i) => (i === index ? { ...f, ...patch } : f)));

  const recetasDemanda = recetasPorDemanda(boletas.del, boletas.al, boletas.anuladas);
  const guiasTotal = result.guias;

  return (
    <div className="space-y-4 pb-28 md:pb-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-[12px] font-bold uppercase tracking-wider text-slate-400">{month.site.microred}</p>
          <h2 className="text-lg font-black text-slate-900 md:text-xl">
            {month.site.name} <span className="ml-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] font-bold text-slate-600">{month.site.code}</span>
          </h2>
          <p className="text-[13px] text-slate-500">IME de {periodLabel(month.period)} · parte de los saldos de {periodLabel(previousPeriod(month.period))}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-4">
          <Section
            title="Del SISMED"
            icon={<Database />}
            hint="Se llena solo desde la carpeta DATOS del SISMED de la farmacia."
            aside={
              <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-[12px] font-bold text-slate-600 hover:bg-slate-50">
                <RefreshCw className="h-3.5 w-3.5 text-teal-600" />Volver a leer
              </button>
            }
          >
            <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
              <Stat label="Venta del mes" value={formatSoles(month.sismed.venta)} hint="venta × precio" />
              <Stat label="Consumo SIS" value={formatSoles(month.sismed.sis)} hint="SIS × precio" />
              <Stat label="Intervención" value={formatSoles(month.sismed.interv)} hint="interv. × precio" />
              <Stat label="Guías SISMED" value={formatSoles(guiasTotal)} hint={`${month.sismed.guias.length} guías`} />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
              <div className="rounded-xl border border-slate-100">
                <p className="border-b border-slate-100 px-3 py-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Recetas del mes</p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 px-3 py-2 text-[13px]">
                  <dt className="text-slate-500">Por demanda</dt><dd className="text-right font-bold tabular-nums">{month.sismed.recetas.demanda}</dd>
                  <dt className="text-slate-500">Por SIS</dt><dd className="text-right font-bold tabular-nums">{month.sismed.recetas.sis}</dd>
                  <dt className="text-slate-500">Intervención</dt><dd className="text-right font-bold tabular-nums">{month.sismed.recetas.interv}</dd>
                  <dt className="text-slate-500">Exoneraciones</dt><dd className="text-right font-bold tabular-nums">{month.sismed.recetas.exoneraciones}</dd>
                </dl>
              </div>
              <div className="rounded-xl border border-slate-100">
                <p className="border-b border-slate-100 px-3 py-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Guías SISMED del mes</p>
                <table className="w-full text-[13px]">
                  <tbody className="divide-y divide-slate-100">
                    {month.sismed.guias.map((g) => (
                      <tr key={g.numero}>
                        <td className="px-3 py-1.5 text-slate-500">{g.fecha.split("-").reverse().join("/")}</td>
                        <td className="px-3 py-1.5 font-mono text-[12px] font-bold text-slate-700">{g.numero}</td>
                        <td className="px-3 py-1.5 text-right font-bold tabular-nums">{formatSoles(g.importe)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Section>

          <Section
            title="Depósitos al banco (T6)"
            icon={<Banknote />}
            hint="Cada papeleta de depósito del mes. Si un depósito paga la venta de un mes anterior, elija el mes."
            aside={
              <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[12px] font-bold sm:inline-flex">
                <button type="button" onClick={() => setNoVenta(false)} className={`h-8 flex-1 whitespace-nowrap rounded-lg px-3 ${!noVenta ? "bg-white text-teal-700 shadow-sm" : "text-slate-500"}`}>Hubo venta</button>
                <button type="button" onClick={() => setNoVenta(true)} className={`h-8 flex-1 whitespace-nowrap rounded-lg px-3 ${noVenta ? "bg-white text-teal-700 shadow-sm" : "text-slate-500"}`}>No hubo venta</button>
              </div>
            }
          >
            {depositos.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-3 text-[13px] text-slate-500">
                {noVenta ? "Sin venta este mes. Si deposita la deuda de un mes anterior, agregue el T6." : "Aún no hay depósitos. Si no depositó la venta del mes, quedará como deuda."}
              </p>
            ) : (
              <div className="space-y-2">
                <div className="hidden grid-cols-[9.5rem_minmax(0,1fr)_8rem_11rem_2.5rem] gap-2 px-1 text-[11px] font-black uppercase tracking-wider text-slate-400 md:grid">
                  <span>Fecha</span><span>N° de T6</span><span className="text-right">Importe</span><span>Corresponde a</span><span />
                </div>
                {depositos.map((d, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 p-2 md:grid-cols-[9.5rem_minmax(0,1fr)_8rem_11rem_2.5rem] md:border-0 md:p-0">
                    <input type="date" aria-label="Fecha" value={d.fecha} onChange={(e) => setDeposit(i, { fecha: e.target.value })} className={cellInput} />
                    <input aria-label="N° de T6" value={d.numero} onChange={(e) => setDeposit(i, { numero: e.target.value })} placeholder="N° de T6" className={`${cellInput} font-mono`} />
                    <input aria-label="Importe" inputMode="decimal" value={String(d.importe).replace(".", ",")} onChange={(e) => setDeposit(i, { importe: numberValue(e.target.value) })} className={`${cellInput} text-right tabular-nums`} />
                    <CustomSelect size="sm" ariaLabel="Corresponde a" value={d.regulariza ?? ""} onChange={(v) => setDeposit(i, { regulariza: v || undefined })} options={regularizeOptions} />
                    <div className="col-span-2 flex justify-end md:col-span-1"><RemoveButton onClick={() => setDepositos((list) => list.filter((_, j) => j !== i))} /></div>
                  </div>
                ))}
              </div>
            )}
            <AddButton onClick={() => setDepositos((list) => [...list, { fecha: "", numero: "", importe: 0 }])}>Agregar depósito</AddButton>
          </Section>

          {!noVenta && (
            <Section title="Boletas de venta" icon={<Receipt />} hint="Las boletas que emitió la farmacia en el mes.">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {([["serie", "Serie"], ["del", "Del"], ["al", "Al"], ["anuladas", "Anuladas o exoneradas"]] as const).map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-[12px] font-bold text-slate-600">{label}</span>
                    <input
                      inputMode="numeric"
                      value={String(boletas[key])}
                      onChange={(e) => setBoletas((b) => ({ ...b, [key]: key === "serie" ? e.target.value : numberValue(e.target.value) }))}
                      className={`${inputClass} tabular-nums`}
                    />
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[12.5px] text-slate-500">
                {recetasDemanda} recetas por demanda{month.sismed.recetas.demanda !== recetasDemanda && <span className="font-semibold text-amber-700"> · el SISMED registra {month.sismed.recetas.demanda}</span>}
              </p>
            </Section>
          )}

          <Section title="Bienes y servicios (10 %)" icon={<Wallet />} hint="Lo comprado con el 10 % de las ventas: baja el saldo para gastos.">
            {gastos.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-3 text-[13px] text-slate-500">Ningún gasto este mes.</p>
            ) : (
              <div className="space-y-2">
                {gastos.map((g, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 p-2 md:grid-cols-[9.5rem_8rem_minmax(0,1fr)_10rem_8rem_2.5rem] md:border-0 md:p-0">
                    <input type="date" aria-label="Fecha" value={g.fecha} onChange={(e) => setExpense(i, { fecha: e.target.value })} className={cellInput} />
                    <input aria-label="Partida" value={g.partida} onChange={(e) => setExpense(i, { partida: e.target.value })} placeholder="Partida" className={cellInput} />
                    <input aria-label="Detalle" value={g.detalle} onChange={(e) => setExpense(i, { detalle: e.target.value })} placeholder="Detalle del gasto" className={`${cellInput} col-span-2 md:col-span-1`} />
                    <input aria-label="Documento" value={g.documento} onChange={(e) => setExpense(i, { documento: e.target.value })} placeholder="Documento" className={cellInput} />
                    <input aria-label="Importe" inputMode="decimal" value={String(g.importe).replace(".", ",")} onChange={(e) => setExpense(i, { importe: numberValue(e.target.value) })} className={`${cellInput} text-right tabular-nums`} />
                    <div className="col-span-2 flex justify-end md:col-span-1"><RemoveButton onClick={() => setGastos((list) => list.filter((_, j) => j !== i))} /></div>
                  </div>
                ))}
              </div>
            )}
            <AddButton onClick={() => setGastos((list) => [...list, { fecha: "", partida: "", detalle: "", documento: "", importe: 0 }])}>Agregar gasto</AddButton>
          </Section>

          <Section title="Fondos entregados por la DISA" icon={<Truck />} hint="Solo si la DISA acreditó dinero por SIS o intervención sanitaria.">
            {fondos.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-3 text-[13px] text-slate-500">Ninguno este mes.</p>
            ) : (
              <div className="space-y-2">
                {fondos.map((f, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 p-2 md:grid-cols-[9.5rem_minmax(0,1fr)_8rem_8rem_2.5rem] md:border-0 md:p-0">
                    <input type="date" aria-label="Fecha" value={f.fecha} onChange={(e) => setFund(i, { fecha: e.target.value })} className={cellInput} />
                    <input aria-label="Documento" value={f.documento} onChange={(e) => setFund(i, { documento: e.target.value })} placeholder="N° de documento" className={cellInput} />
                    <input aria-label="SIS" inputMode="decimal" value={String(f.sis).replace(".", ",")} onChange={(e) => setFund(i, { sis: numberValue(e.target.value) })} className={`${cellInput} text-right`} />
                    <input aria-label="Intervención" inputMode="decimal" value={String(f.interv).replace(".", ",")} onChange={(e) => setFund(i, { interv: numberValue(e.target.value) })} className={`${cellInput} text-right`} />
                    <div className="col-span-2 flex justify-end md:col-span-1"><RemoveButton onClick={() => setFondos((list) => list.filter((_, j) => j !== i))} /></div>
                  </div>
                ))}
              </div>
            )}
            <AddButton onClick={() => setFondos((list) => [...list, { fecha: "", documento: "", sis: 0, interv: 0 }])}>Agregar fondo</AddButton>
          </Section>
        </div>

        <aside className="self-start overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-4">
          <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <FileText className="h-4 w-4 text-teal-600" />
            <h3 className="text-[14px] font-black text-slate-900">Resumen del mes</h3>
            <span className="ml-auto text-[11.5px] text-slate-400">se calcula solo</span>
          </header>
          <ImeSummary result={result} />
        </aside>
      </div>

      <ModuleFooterPortal>
        <div className="flex items-center gap-3 border-t border-slate-200 bg-white px-4 py-3 md:px-6">
          <p className="hidden min-w-0 flex-1 text-[13px] text-slate-500 sm:block">
            {result.deuda.saldo > 0.004 ? <span className="font-bold text-red-600">Falta depositar {formatSoles(result.deuda.saldo)}</span> : "Todo lo vendido está depositado."}
          </p>
          <button type="button" onClick={onBack} className="h-11 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button type="button" className="h-11 flex-1 rounded-xl bg-teal-600 px-6 text-sm font-bold text-white hover:bg-teal-700 sm:flex-none">Guardar IME</button>
        </div>
      </ModuleFooterPortal>
    </div>
  );
};
