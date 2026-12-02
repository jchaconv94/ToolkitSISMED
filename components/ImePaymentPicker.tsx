import React from "react";
import { CheckCircle2 } from "lucide-react";
import { paymentPeriods, setPaymentAmount, togglePayment, type ImeDeposit, type ImePayOption, type ImePeriod } from "../services/imeCalc";
import { formatSoles } from "../services/numberFormat";
import { DecimalInput } from "./ui/kit";

/**
 * «¿Qué pagó con este T6?»: la venta del mes y las deudas de meses anteriores, para marcar. Con
 * varias marcadas se escribe cuánto va a cada una. Lo usan el asistente del responsable y la
 * revisión de la UNGET (decisión del usuario del 2026-12-01: cada T6 dice qué paga).
 */
export interface ImePayChoice extends ImePayOption {
  label: string;
}

export const ImePaymentPicker: React.FC<{
  deposit: ImeDeposit;
  period: ImePeriod;
  options: ImePayChoice[];
  onChange: (deposit: ImeDeposit) => void;
}> = ({ deposit, period, options, onChange }) => {
  const selected = paymentPeriods(deposit, period);
  const multi = selected.length > 1;
  return (
    <div className="space-y-2">
      {options.map((o) => {
        const checked = selected.includes(o.period);
        const amount = deposit.paga?.find((p) => p.period === o.period)?.amount ?? 0;
        return (
          <div key={o.period} className={`flex flex-wrap items-center gap-3 rounded-xl border-2 px-3 py-2 ${checked ? "border-teal-600 bg-teal-50/60" : "border-slate-200"}`}>
            <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(togglePayment(deposit, o.period, period, options))} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left">
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${checked ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 bg-white"}`}>{checked && <CheckCircle2 className="h-4 w-4" />}</span>
              <span className="min-w-0">
                <span className={`block text-[15px] font-bold ${o.current ? "text-slate-900" : "text-red-700"}`}>{o.label}</span>
                <span className="block text-[13px] text-slate-500">{o.current ? `vendió ${formatSoles(o.owed)}` : `debe ${formatSoles(o.owed)}`}</span>
              </span>
            </button>
            {checked && multi && (
              <span className="relative block w-full sm:w-36">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] font-bold text-slate-400">S/</span>
                <DecimalInput
                  aria-label={`Cuánto pagó de ${o.label}`}
                  value={amount}
                  onChange={(value) => onChange(setPaymentAmount(deposit, o.period, value))}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-right text-[15px] font-bold outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15"
                />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
