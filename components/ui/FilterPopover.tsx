import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { useIsDesktop } from "./useIsDesktop";

/**
 * Un solo botón de filtros que abre sus opciones (pedido del usuario del 2026-12-04: «un solo
 * filtro donde ahí se abran los filtros»). En escritorio, panel debajo del botón (en portal, para
 * que la tarjeta de la tabla no lo recorte); en el celular, panel inferior. El botón dice lo que
 * está elegido.
 */
export const FilterPopover: React.FC<{
  label: React.ReactNode;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  /** Ancho del panel en escritorio. */
  width?: number;
  className?: string;
}> = ({ label, title, open, onOpenChange, children, width = 340, className = "" }) => {
  const isDesktop = useIsDesktop();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !isDesktop) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      // Debajo del botón, o encima si abajo no cabe entero (como el menú de CustomSelect).
      const need = panelRef.current?.scrollHeight ?? 480;
      const below = window.innerHeight - rect.bottom - 18;
      const above = rect.top - 18;
      setPlace(below < need && above > below
        ? { left, bottom: window.innerHeight - rect.top + 6, maxHeight: above }
        : { left, top: rect.bottom + 6, maxHeight: below });
    };
    update();
    const frame = requestAnimationFrame(update); // ya con el panel dibujado, con su alto real
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, isDesktop, width]);

  useEffect(() => {
    if (!open || !isDesktop) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      // El menú de un CustomSelect de dentro va en su propio portal: tocarlo no es tocar afuera.
      if ((target as Element).closest?.('[role="listbox"]')) return;
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onOpenChange(false); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, isDesktop, onOpenChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={`flex h-10 min-w-0 items-center justify-between gap-2 rounded-xl border bg-white px-3 text-sm font-bold outline-none transition-all ${
          open ? "border-teal-500 text-slate-900 ring-4 ring-teal-100" : "border-slate-200 text-slate-700 hover:border-slate-300 focus-visible:border-teal-500 focus-visible:ring-4 focus-visible:ring-teal-100"
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2 text-left">
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-teal-700" />
          <span className="truncate">{label}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200 ${open ? "rotate-180 text-teal-600" : "text-slate-400"}`} />
      </button>
      {isDesktop
        ? open && place && createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={title}
            style={{ position: "fixed", left: place.left, top: place.top, bottom: place.bottom, width, maxHeight: place.maxHeight }}
            className="z-[9000] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
          >
            {children}
          </div>,
          document.body,
        )
        : <BottomSheet open={open} title={title} onClose={() => onOpenChange(false)}>{children}</BottomSheet>}
    </>
  );
};
