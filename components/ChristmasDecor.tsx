import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Snowflake } from "lucide-react";
import { fireworksSeen, fireworksYear, isSeasonOn, markFireworksSeen, seasonStore } from "../services/christmasSeason";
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
  const count = isDesktop ? 56 : 22;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[900] overflow-hidden">
      {Array.from({ length: count }, (_, i) => {
        // Valores fijos por copo (no al azar), para que no salten al volver a dibujar la pantalla.
        const left = (i * 37 + 11) % 100;
        const crystal = i % 3 === 0; // uno de cada tres, con forma de copo de nieve
        const size = crystal ? 15 + ((i * 7) % 9) : 6 + ((i * 7) % 7);
        const duration = 12 + ((i * 5) % 12);
        const delay = -((i * 3.7) % duration);
        const drift = ((i % 5) - 2) * 22;
        return (
          <span
            key={i}
            className={crystal ? "xmas-flake xmas-flake--crystal" : "xmas-flake"}
            style={{
              left: `${left}%`,
              width: size,
              height: size,
              animationDuration: `${duration}s`,
              animationDelay: `${delay}s`,
              opacity: 0.75 + ((i * 13) % 25) / 100,
              ["--xmas-drift" as string]: `${drift}px`,
            }}
          >
            {crystal && <Snowflake className="h-full w-full" strokeWidth={2.4} />}
          </span>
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
          width={size * 0.62}
          height={size * 0.62 * (40 / 48)}
          className="pointer-events-none absolute"
          // Sentado sobre el cuadro de arriba a la izquierda, con la punta caída hacia la izquierda.
          style={{ left: -size * 0.08, top: -size * 0.29, transform: "rotate(-8deg)" }}
        >
          <path d="M11 30 C12 18 18 6 28 5 C36 5 40 16 40 30 Z" fill="#dc2626" />
          <path d="M32 6 C37 9 40 18 40 30 L35 30 C35 19 34 11 30 7 Z" fill="#b91c1c" />
          <path d="M28 5 C19 3 10 7 7 15 L11.5 16.5 C13 11 19 9 26 10 Z" fill="#dc2626" />
          <rect x="7" y="26" width="37" height="9" rx="4.5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
          <circle cx="7.5" cy="16" r="5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
        </svg>
      )}
    </span>
  );
};

const FIREWORK_COLORS = ["#ef4444", "#f59e0b", "#facc15", "#22c55e", "#38bdf8", "#a855f7", "#ec4899", "#14b8a6"];
/** Cuándo sale cada cohete (segundos desde el inicio). */
const LAUNCHES = [0, 0.45, 0.9, 1.3, 1.75, 2.2, 2.6, 3.1, 3.5];
const FIREWORKS_SECONDS = 6;

type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };
type Rocket = { x: number; y: number; vy: number; targetY: number; color: string; done: boolean };

/**
 * Fuegos artificiales de Año Nuevo en Inicio (pedido del usuario del 2026-12-22): unos segundos,
 * la primera vez que cada usuario entra desde el 31 de diciembre hasta que acaba la temporada, para
 * que no se los pierda quien entra recién el 2 o el 5. Se recuerda en este equipo que ya los vio.
 * No tapan nada (`pointer-events: none`) y no salen si el equipo pide menos movimiento.
 */
export const NewYearFireworks: React.FC<{ username: string }> = ({ username }) => {
  const on = useChristmas();
  const reduced = useReducedMotion();
  const year = fireworksYear();
  const [show, setShow] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!on || reduced || !year || !username || fireworksSeen(username, year)) return;
    markFireworksSeen(username, year);
    setShow(true);
  }, [on, reduced, year, username]);

  useEffect(() => {
    if (!show) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) { setShow(false); return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const w = () => window.innerWidth, h = () => window.innerHeight;
    const scale = Math.min(1, w() / 900) * 0.6 + 0.4; // más pequeños en el celular
    const rockets: Rocket[] = [];
    const particles: Particle[] = [];
    let launched = 0;
    const start = performance.now();
    let frame = 0;
    const burst = (r: Rocket) => {
      const count = Math.round(70 * scale);
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.2;
        const speed = (1.6 + Math.random() * 2.8) * scale;
        const color = Math.random() < 0.7 ? r.color : FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
        particles.push({ x: r.x, y: r.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color });
      }
    };
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      while (launched < LAUNCHES.length && t >= LAUNCHES[launched]) {
        rockets.push({
          x: w() * (0.15 + Math.random() * 0.7),
          y: h(),
          vy: -(9 + Math.random() * 3) * (h() / 800),
          targetY: h() * (0.15 + Math.random() * 0.3),
          color: FIREWORK_COLORS[launched % FIREWORK_COLORS.length],
          done: false,
        });
        launched++;
      }
      ctx.clearRect(0, 0, w(), h());
      for (const r of rockets) {
        if (r.done) continue;
        r.y += r.vy;
        r.vy *= 0.985;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        if (r.y <= r.targetY || r.vy > -1.5) { r.done = true; burst(r); }
      }
      for (const p of particles) {
        if (p.life <= 0) continue;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.045;
        p.life -= 0.011;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2 * scale + 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      const alive = rockets.some((r) => !r.done) || particles.some((p) => p.life > 0);
      if (t < FIREWORKS_SECONDS || alive) frame = requestAnimationFrame(tick);
      else setShow(false);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [show]);

  if (!show) return null;
  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[950] h-full w-full" />;
};
