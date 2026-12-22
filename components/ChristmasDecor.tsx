import React, { useEffect, useState, useSyncExternalStore } from "react";
import { isSeasonOn, seasonStore } from "../services/christmasSeason";
import { useIsDesktop } from "./ui/useIsDesktop";

/**
 * Adornos de la temporada navideña (2026-12-22, pedido del usuario: «algo que pueda activar y
 * desactivar cuando acabe la época navideña»): nieve suave, gorrito en el logo, guirnalda en la
 * cabecera y el saludo de Inicio. Se encienden en Parámetros del Sistema (`services/christmasSeason.ts`).
 * Nada de esto se puede tocar ni tapa botones: todo va con `pointer-events: none`.
 */

/** ¿Están encendidos los adornos hoy? */
export const useChristmas = (): boolean => {
  const setting = useSyncExternalStore(seasonStore.subscribe, seasonStore.get, seasonStore.get);
  return isSeasonOn(setting);
};

const useReducedMotion = () => {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setReduced(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return reduced;
};

/** Copos que caen despacio por toda la pantalla. Menos en el celular; ninguno si el equipo pide menos movimiento. */
export const ChristmasSnow: React.FC = () => {
  const on = useChristmas();
  const isDesktop = useIsDesktop();
  const reduced = useReducedMotion();
  if (!on || reduced) return null;
  const count = isDesktop ? 28 : 12;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[900] overflow-hidden">
      {Array.from({ length: count }, (_, i) => {
        // Valores fijos por copo (no al azar), para que no salten al volver a dibujar la pantalla.
        const left = (i * 37 + 11) % 100;
        const size = 4 + ((i * 7) % 6);
        const duration = 14 + ((i * 5) % 12);
        const delay = -((i * 3.7) % duration);
        const drift = ((i % 5) - 2) * 18;
        return (
          <span
            key={i}
            className="xmas-flake"
            style={{
              left: `${left}%`,
              width: size,
              height: size,
              animationDuration: `${duration}s`,
              animationDelay: `${delay}s`,
              opacity: 0.55 + ((i * 13) % 35) / 100,
              ["--xmas-drift" as string]: `${drift}px`,
            }}
          />
        );
      })}
    </div>
  );
};

const BULB_COLORS = ["#ef4444", "#f59e0b", "#16a34a", "#3b82f6"];

/** Guirnalda fina de luces colgando bajo la cabecera. */
export const ChristmasGarland: React.FC = () => {
  const on = useChristmas();
  if (!on) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[11px] h-[12px]">
      <svg className="absolute inset-x-0 top-0 h-[6px] w-full" viewBox="0 0 120 6" preserveAspectRatio="none">
        <path d="M0 1 Q3 5 6 1 T12 1 T18 1 T24 1 T30 1 T36 1 T42 1 T48 1 T54 1 T60 1 T66 1 T72 1 T78 1 T84 1 T90 1 T96 1 T102 1 T108 1 T114 1 T120 1" fill="none" stroke="#94a3b8" strokeWidth="0.35" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="absolute inset-x-0 top-[2px] flex justify-around">
        {Array.from({ length: 40 }, (_, i) => (
          <span
            key={i}
            className={`xmas-bulb ${i % 2 ? "max-md:hidden" : ""}`}
            style={{ backgroundColor: BULB_COLORS[i % BULB_COLORS.length], animationDelay: `${(i % 4) * 0.6}s` }}
          />
        ))}
      </div>
    </div>
  );
};

/** Pone un gorrito navideño sobre el símbolo del logo. `size` es el alto del símbolo en píxeles. */
export const WithSantaHat: React.FC<{ size: number; children: React.ReactNode }> = ({ size, children }) => {
  const on = useChristmas();
  return (
    <span className="relative inline-flex">
      {children}
      {on && (
        <svg
          aria-hidden="true"
          viewBox="0 0 48 40"
          width={size * 0.78}
          height={size * 0.65}
          className="pointer-events-none absolute"
          style={{ left: -size * 0.24, top: -size * 0.42, transform: "scaleX(-1) rotate(-20deg)" }}
        >
          <path d="M7 30 C10 15 21 5 37 7 C33 13 31 21 33 30 Z" fill="#dc2626" />
          <path d="M37 7 C33 13 31 21 33 30 L28 30 C28 20 31 12 37 7 Z" fill="#b91c1c" />
          <rect x="3" y="26" width="34" height="9" rx="4.5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
          <circle cx="39" cy="7" r="5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
        </svg>
      )}
    </span>
  );
};
