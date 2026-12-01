import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, ClipboardList, Download, Loader2, Package } from "lucide-react";

/**
 * Las dos descargas de Revisión de guías en un solo botón, cada una con lo que trae (2026-12-01,
 * pedido del usuario: «Excel de stock» y «Excel del establecimiento» no se entendían).
 * - **Revisión de guías**: lo enviado frente a lo ingresado (`buildGuidesReviewWorkbook`).
 * - **Stock e ICI del mes**: el stock, el ICI de cada lote y las guías valorizadas (`buildStockWorkbook`).
 * Es un menú que se despliega desde el botón, no otra ventana: también sirve dentro del detalle.
 */
export type ExcelChoice = "review" | "stock";

const OPTIONS: Array<{ id: ExcelChoice; title: string; description: string; icon: React.ElementType }> = [
  {
    id: "review",
    title: "Revisión de guías",
    description: "Lo enviado por el almacén frente a lo ingresado en el ICI: por producto, lotes y guías de salida.",
    icon: ClipboardList,
  },
  {
    id: "stock",
    title: "Stock e ICI del mes",
    description: "Stock por producto, el ICI de cada lote (saldo, ingresos, reingresos, salidas) y las guías valorizadas.",
    icon: Package,
  },
];

export const GuidesReviewExcelMenu: React.FC<{
  label: string;
  /** Hacia dónde se abre: arriba en el pie de una ventana, abajo en la cabecera. */
  up?: boolean;
  /** Qué se descargaría: «de los 34 de la lista» o «de este establecimiento». */
  scope: string;
  busy: ExcelChoice | null;
  disabled?: Partial<Record<ExcelChoice, string>>;
  onChoose: (choice: ExcelChoice) => void;
  className?: string;
}> = ({ label, up = false, scope, busy, disabled = {}, onChoose, className = "" }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={box} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy !== null}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        {busy ? "Preparando…" : label}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className={`absolute right-0 z-40 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl ${up ? "bottom-full mb-2" : "top-full mt-2"}`}>
          <p className="px-3 pb-1 pt-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Excel {scope}</p>
          {OPTIONS.map(({ id, title, description, icon: Icon }) => {
            const why = disabled[id];
            return (
              <button
                key={id}
                type="button"
                role="menuitem"
                disabled={Boolean(why)}
                onClick={() => { setOpen(false); onChoose(id); }}
                className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              >
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-700"><Icon className="h-4 w-4" /></span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-slate-900">{title}</span>
                  <span className="block text-[12.5px] leading-snug text-slate-500">{why || description}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
