import React from "react";
import type { ImeResult } from "../services/imeCalc";
import { formatSoles } from "../services/numberFormat";

/**
 * Las cifras calculadas de un IME, en el orden del Anexo 06: venta y deuda, saldo para compra de
 * medicamentos (90 %), saldo para gastos (10 %) y reembolso SIS. Se usa al lado del formulario
 * (se actualiza mientras se escribe) y en el detalle de un mes.
 */
const Line: React.FC<{ label: string; value: number; sign?: "+" | "−"; strong?: boolean; tone?: "danger" | "success" }> = ({ label, value, sign, strong, tone }) => (
  <div className={`flex items-baseline justify-between gap-3 py-1 ${strong ? "border-t border-slate-200 pt-2 font-black text-slate-900" : "text-slate-600"}`}>
    <span className="min-w-0 text-[12.5px]">
      {sign && <span className="mr-1 inline-block w-3 font-bold text-slate-400">{sign}</span>}
      {label}
    </span>
    <span className={`shrink-0 text-[13px] tabular-nums ${strong ? "" : "font-semibold"} ${tone === "danger" ? "text-red-600" : tone === "success" ? "text-emerald-700" : ""}`}>{formatSoles(value)}</span>
  </div>
);

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-t border-slate-100 px-4 py-3 first:border-t-0">
    <h4 className="mb-1 text-[10.5px] font-black uppercase tracking-wider text-slate-400">{title}</h4>
    {children}
  </section>
);

export const ImeSummary: React.FC<{ result: ImeResult; compact?: boolean }> = ({ result: r }) => {
  const deuda = r.deuda.saldo;
  return (
    <div className="text-sm">
      <Block title="Venta del mes">
        {r.deuda.ventaSismed !== null && <Line label="Venta según el SISMED" value={r.deuda.ventaSismed} />}
        <Line label="Depositado (T6)" value={r.venta} />
        {r.regularizado > 0 && <p className="pl-4 text-[11.5px] text-slate-500">incluye {formatSoles(r.regularizado)} de meses anteriores</p>}
        {r.deuda.anterior !== 0 && <Line label="Deuda del mes anterior" value={r.deuda.anterior} />}
        <div className={`mt-2 flex items-center justify-between rounded-xl px-3 py-2 ${deuda > 0.004 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
          <span className="text-[12px] font-bold">{deuda > 0.004 ? "Falta depositar" : deuda < -0.004 ? "Depositado de más" : "Todo depositado"}</span>
          <span className="text-[14px] font-black tabular-nums">{formatSoles(Math.abs(deuda))}</span>
        </div>
      </Block>
      <Block title="Saldo para compra de medicamentos (90 %)">
        <Line label="Saldo del mes anterior" value={r.bloque90.anterior} />
        <Line sign="+" label="90 % de lo depositado" value={r.bloque90.demanda} />
        {r.bloque90.fondoSis + r.bloque90.fondoInterv > 0 && <Line sign="+" label="90 % de fondos de la DISA" value={r.bloque90.fondoSis + r.bloque90.fondoInterv} />}
        <Line strong label="Saldo" value={r.bloque90.saldo} />
      </Block>
      <Block title="Saldo para gastos (10 %)">
        <Line label="Saldo del mes anterior" value={r.bloque10.anterior} />
        <Line sign="+" label="10 % de lo depositado" value={r.bloque10.demanda} />
        {r.bloque10.fondoSis + r.bloque10.fondoInterv > 0 && <Line sign="+" label="10 % de fondos de la DISA" value={r.bloque10.fondoSis + r.bloque10.fondoInterv} />}
        <Line sign="−" label="Bienes y servicios" value={r.bloque10.resta} />
        <Line strong label="Saldo" value={r.bloque10.saldo} />
      </Block>
      <Block title="Reembolso SIS pendiente">
        <Line label="Pendiente del mes anterior" value={r.reembolsoSis.anterior} />
        <Line sign="+" label="Consumo SIS valorizado" value={r.reembolsoSis.consumo} />
        <Line sign="−" label="Guías SISMED del mes" value={r.reembolsoSis.entregado} />
        <Line strong label="Pendiente" value={r.reembolsoSis.saldo} />
      </Block>
      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3">
        <span className="text-[12px] font-black uppercase tracking-wider text-slate-500">Saldo total (100 %)</span>
        <span className="text-[15px] font-black tabular-nums text-slate-900">{formatSoles(r.saldoTotal)}</span>
      </div>
    </div>
  );
};
