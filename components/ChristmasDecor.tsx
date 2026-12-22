import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Gift, PartyPopper, Snowflake } from "lucide-react";
import { createPortal } from "react-dom";
import { fireworksSeen, fireworksYear, isSeasonOn, markFireworksSeen, seasonStore } from "../services/christmasSeason";
import { useIsDesktop } from "./ui/useIsDesktop";
import { MODULE_FOOTER_SLOT_ID } from "./ui/ModuleHeaderSlot";
import { useAuth } from "../contexts/AuthContext";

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

/**
 * Nieve pausada (pedido del usuario: «si algunos no quieren la nieve, lo pueden pausar»).
 * Se recuerda por usuario en este equipo; en el inicio de sesión, sin usuario, siempre nieva.
 */
const snowKey = (username: string) => `xmas_snow_paused:${username}`;
const snowListeners = new Set<() => void>();
const readSnowPaused = (username: string) => {
  if (!username) return false;
  try { return localStorage.getItem(snowKey(username)) === "1"; } catch { return false; }
};
const setSnowPaused = (username: string, paused: boolean) => {
  try {
    if (paused) localStorage.setItem(snowKey(username), "1");
    else localStorage.removeItem(snowKey(username));
  } catch { /* sin almacenamiento, vale solo mientras la página siga abierta */ }
  memorySnow.set(username, paused);
  snowListeners.forEach((fn) => fn());
};
/** Respaldo si el navegador no deja guardar. */
const memorySnow = new Map<string, boolean>();
const subscribeSnow = (fn: () => void) => { snowListeners.add(fn); return () => { snowListeners.delete(fn); }; };
const useSnowPaused = (username: string) =>
  useSyncExternalStore(subscribeSnow, () => memorySnow.get(username) ?? readSnowPaused(username), () => false);

/** Volver a ver la animación navideña de bienvenida (`ChristmasIntro` escucha este aviso). */
const replayListeners = new Set<() => void>();
let replayCount = 0;
export const introReplay = {
  subscribe: (fn: () => void) => { replayListeners.add(fn); return () => { replayListeners.delete(fn); }; },
  get: () => replayCount,
  request: () => { replayCount += 1; replayListeners.forEach((fn) => fn()); },
};

/** Copos que caen despacio por toda la pantalla. Menos en el celular; ninguno si el equipo pide menos movimiento. */
export const ChristmasSnow: React.FC = () => {
  const on = useChristmas();
  const isDesktop = useIsDesktop();
  const reduced = useReducedMotion();
  const { user } = useAuth();
  const paused = useSnowPaused(user?.username || "");
  if (!on || reduced || paused) return null;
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

/* ---------------------------------------------------------------- Año Nuevo */

/** Tonos de los fuegos (HSL): rojo, naranja, dorado, verde, celeste, azul, violeta, rosado. */
const FIREWORK_HUES = [0, 28, 45, 130, 190, 215, 275, 320];

type Spark = {
  x: number; y: number; vx: number; vy: number;
  life: number; decay: number; hue: number; light: number;
  size: number; gravity: number; drag: number; flicker: boolean;
};
type Shell = { x: number; y: number; vx: number; vy: number; targetY: number; hue: number; kind: "peony" | "ring" | "willow" | "strobe" };

/**
 * Dibuja fuegos artificiales en un lienzo hasta que se llama a la función que devuelve. Cohetes que
 * suben dejando chispas y revientan de cuatro formas: esfera de color, anillo, lluvia dorada que cae
 * despacio y destellos blancos que titilan. Las chispas nacen blancas (calientes) y toman su color.
 */
const runFireworks = (canvas: HTMLCanvasElement, opts: { launchUntil: number }) => {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);
  const W = () => window.innerWidth, H = () => window.innerHeight;
  const k = Math.min(1.15, W() / 1000) * 0.55 + 0.5; // tamaño: más chico en el celular
  const shells: Shell[] = [];
  const sparks: Spark[] = [];
  const kinds: Shell["kind"][] = ["peony", "peony", "ring", "willow", "peony", "strobe", "ring", "willow"];
  let nextLaunch = 150;
  let launches = 0;
  const start = performance.now();
  let frame = 0;

  const launch = () => {
    // A los costados, donde no los tapa la tarjeta del saludo (y de vez en cuando arriba al centro).
    const side = launches % 5 === 4 ? 0.5 + (Math.random() - 0.5) * 0.2 : launches % 2 ? 0.08 + Math.random() * 0.28 : 0.64 + Math.random() * 0.28;
    const x = W() * side;
    shells.push({
      x, y: H() + 8,
      vx: (Math.random() - 0.5) * 0.8,
      vy: -(11 + Math.random() * 3.5) * Math.max(0.8, H() / 860),
      targetY: H() * (launches % 5 === 4 ? 0.08 + Math.random() * 0.06 : 0.14 + Math.random() * 0.34),
      hue: FIREWORK_HUES[Math.floor(Math.random() * FIREWORK_HUES.length)],
      kind: kinds[launches % kinds.length],
    });
    launches++;
  };

  const explode = (s: Shell) => {
    const add = (spark: Partial<Spark> & { vx: number; vy: number }) =>
      sparks.push({ x: s.x, y: s.y, life: 1, decay: 0.012, hue: s.hue, light: 60, size: 1.6 * k, gravity: 0.035, drag: 0.982, flicker: false, ...spark });
    if (s.kind === "ring") {
      const n = Math.round(64 * k + 16);
      const speed = 4.2 * k + 1;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        add({ vx: Math.cos(a) * speed, vy: Math.sin(a) * speed * 0.85, decay: 0.014 });
      }
      for (let i = 0; i < n / 2; i++) {
        const a = Math.random() * Math.PI * 2, sp = Math.random() * 1.4 * k;
        add({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, hue: (s.hue + 40) % 360, decay: 0.02 });
      }
    } else if (s.kind === "willow") {
      const n = Math.round(90 * k + 20);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = Math.sqrt(Math.random()) * 3.6 * k + 0.4;
        add({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, hue: 42, light: 62, decay: 0.0065 + Math.random() * 0.003, gravity: 0.045, drag: 0.972, size: 1.3 * k });
      }
    } else if (s.kind === "strobe") {
      const n = Math.round(70 * k + 16);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = Math.sqrt(Math.random()) * 4.4 * k + 0.6;
        add({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, hue: 0, light: 100, decay: 0.01, flicker: true, size: 1.5 * k });
      }
    } else {
      const n = Math.round(110 * k + 24);
      const second = (s.hue + 150) % 360;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = Math.sqrt(Math.random()) * 5 * k + 0.5;
        add({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, hue: Math.random() < 0.8 ? s.hue : second, decay: 0.011 + Math.random() * 0.006 });
      }
    }
    // Destello del estallido.
    sparks.push({ x: s.x, y: s.y, vx: 0, vy: 0, life: 0.8, decay: 0.12, hue: s.hue, light: 90, size: 6 * k, gravity: 0, drag: 1, flicker: false });
  };

  const tick = (now: number) => {
    const elapsed = now - start;
    if (elapsed < opts.launchUntil && elapsed >= nextLaunch) {
      launch();
      if (Math.random() < 0.3) launch(); // a veces salen dos juntos
      nextLaunch = elapsed + 320 + Math.random() * 420;
    }
    // Borra un poco el cuadro anterior: cada chispa deja su estela.
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(0, 0, W(), H());
    ctx.globalCompositeOperation = "lighter";

    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i];
      s.x += s.vx;
      s.y += s.vy;
      s.vy *= 0.984;
      // Chispas que deja el cohete al subir.
      sparks.push({ x: s.x + (Math.random() - 0.5) * 2, y: s.y + 4, vx: (Math.random() - 0.5) * 0.4, vy: 0.6 + Math.random() * 0.6, life: 0.7, decay: 0.045, hue: 38, light: 70, size: 1.1 * k, gravity: 0.02, drag: 0.96, flicker: false });
      ctx.globalAlpha = 1;
      ctx.fillStyle = "hsl(45, 100%, 88%)";
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.3 * k + 0.4, 0, Math.PI * 2);
      ctx.fill();
      if (s.y <= s.targetY || s.vy > -1.8) {
        explode(s);
        shells.splice(i, 1);
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.decay;
      if (p.life <= 0) { sparks.splice(i, 1); continue; }
      if (p.flicker && Math.random() < 0.45) continue;
      // Nace casi blanca y va tomando su color.
      const light = p.light >= 90 ? p.light : Math.min(95, p.light + (p.life > 0.85 ? (p.life - 0.85) * 220 : 0));
      const color = `hsl(${p.hue}, 100%, ${light}%)`;
      ctx.globalAlpha = Math.min(1, p.life * 1.2) * 0.28;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.min(1, p.life * 1.4);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
  };
};

/**
 * Bienvenida al año nuevo (pedido del usuario del 2026-12-22: «un modal dando la bienvenida al
 * 2027 con un mensaje y los fuegos artificiales»): la pantalla se pone de noche, salen fuegos
 * artificiales y al centro una tarjeta con el saludo y «¡Gracias!» para cerrarla. Se muestra la
 * primera vez que cada usuario entra desde el 31 de diciembre hasta que acaba la temporada (no solo
 * el 31 y el 1, para que no se la pierda quien entra el 2 o el 5); se recuerda en este equipo. Si el
 * equipo pide menos movimiento, sale la tarjeta sin fuegos.
 */
export const NewYearFireworks: React.FC<{ username: string; firstName: string }> = ({ username, firstName }) => {
  const on = useChristmas();
  const reduced = useReducedMotion();
  const year = fireworksYear();
  const [show, setShow] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!on || !year || !username || fireworksSeen(username, year)) return;
    markFireworksSeen(username, year);
    setShow(true);
  }, [on, year, username]);

  useEffect(() => {
    if (!show) return;
    buttonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShow(false); };
    window.addEventListener("keydown", onKey);
    // Los cohetes dejan de salir al minuto, para no gastar batería si la ventana queda abierta.
    const stop = !reduced && canvasRef.current ? runFireworks(canvasRef.current, { launchUntil: 60000 }) : () => {};
    return () => { stop(); window.removeEventListener("keydown", onKey); };
  }, [show, reduced]);

  if (!show) return null;
  return createPortal(
    <div className="fixed inset-0 z-[2147483647] flex items-center justify-center p-4 animate-in fade-in duration-500" onClick={() => setShow(false)}>
      {/* La noche: los fuegos se ven bien sobre un cielo oscuro. */}
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_25%,#1e2a5a_0%,#0b1130_45%,#020617_100%)] opacity-[0.94]" />
      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-year-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md rounded-3xl border border-white/15 bg-slate-900/60 px-6 py-8 text-center text-white shadow-[0_30px_80px_rgba(0,0,0,0.55)] backdrop-blur-md animate-in zoom-in-95 fade-in duration-700 sm:px-10"
      >
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber-300 to-orange-500 text-white shadow-lg">
          <PartyPopper className="h-7 w-7" />
        </span>
        <p className="mt-5 text-[13px] font-bold uppercase tracking-[0.2em] text-amber-200">Bienvenido</p>
        <h2 id="new-year-title" className="mt-1 bg-gradient-to-r from-amber-200 via-yellow-100 to-amber-300 bg-clip-text text-[52px] font-black leading-none tracking-tight text-transparent sm:text-[64px]">
          {year}
        </h2>
        <p className="mt-4 text-[20px] font-black leading-snug sm:text-[22px]">¡Feliz Año Nuevo{firstName ? `, ${firstName}` : ""}!</p>
        <p className="mx-auto mt-3 max-w-sm text-[14.5px] leading-relaxed text-slate-200">
          Gracias por su trabajo de cada día. Que este {year} llegue con salud, unión y muchos logros para usted.
        </p>
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setShow(false)}
          className="mt-7 inline-flex h-11 items-center justify-center rounded-xl bg-teal-600 px-8 text-sm font-bold text-white shadow-lg transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-300/50"
        >
          ¡Gracias!
        </button>
      </div>
    </div>,
    document.body,
  );
};

/** Alto del pie de la app (barras como «Cambios sin guardar»), para no tapar sus botones. */
const useFooterHeight = () => {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = document.getElementById(MODULE_FOOTER_SLOT_ID);
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    setHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, []);
  return height;
};

/**
 * Botones flotantes de la temporada (pedido del usuario, 2026-12-22): volver a ver la animación
 * navideña y pausar la nieve. Solo con la temporada encendida. En escritorio van abajo a la
 * derecha y en el celular abajo a la izquierda, sobre la barra de secciones (a la derecha va el
 * botón principal de cada módulo); suben si el módulo muestra una barra en el pie.
 */
export const ChristmasControls: React.FC = () => {
  const on = useChristmas();
  const isDesktop = useIsDesktop();
  const { user } = useAuth();
  const username = user?.username || "";
  const paused = useSnowPaused(username);
  const footer = useFooterHeight();
  if (!on || !username) return null;
  const bottom = isDesktop ? `calc(1.5rem + ${footer}px)` : `calc(5.25rem + ${footer}px + env(safe-area-inset-bottom))`;
  const buttons = [
    { key: "intro", label: "Ver la animación navideña", icon: <Gift className="h-5 w-5" />, onClick: introReplay.request, active: false },
    { key: "snow", label: paused ? "Reanudar la nieve" : "Pausar la nieve", icon: <Snowflake className="h-5 w-5" />, onClick: () => setSnowPaused(username, !paused), active: paused },
  ];
  return createPortal(
    <div className={`fixed z-[950] flex flex-col gap-2.5 ${isDesktop ? "right-6 items-end" : "left-4 items-start"}`} style={{ bottom }}>
      {buttons.map((b) => (
        <button
          key={b.key}
          type="button"
          onClick={b.onClick}
          aria-label={b.label}
          aria-pressed={b.key === "snow" ? paused : undefined}
          title={b.label}
          className={`group relative grid h-11 w-11 place-items-center rounded-full shadow-lg ring-1 transition active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/40 ${
            b.active ? "bg-slate-100 text-slate-400 ring-slate-200 hover:text-slate-600" : "bg-white text-rose-600 ring-rose-100 hover:bg-rose-50"
          }`}
        >
          {b.icon}
          {/* Tachado cuando la nieve está pausada. */}
          {b.active && <span aria-hidden="true" className="absolute h-0.5 w-6 rotate-45 rounded-full bg-slate-400" />}
          {isDesktop && (
            <span aria-hidden="true" className="pointer-events-none absolute right-full mr-2.5 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              {b.label}
            </span>
          )}
        </button>
      ))}
    </div>,
    document.body,
  );
};
