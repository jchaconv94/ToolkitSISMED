import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TreePine } from "lucide-react";
import { christmasIntroYear, seasonApi } from "../services/christmasSeason";
import { isOnline } from "../services/connectivity";
import { useChristmas } from "./ChristmasDecor";

/**
 * Animación navideña de bienvenida (2026-12-22, pedido del usuario: «que la primera vez que un
 * usuario ingresa se muestre una animación navideña… y que al final sea un mensaje: Feliz
 * Navidad»). La noche se cubre de nieve, aparece el arbolito, entra el muñeco de nieve, llega Papá
 * Noel caminando con su saco y sale la tarjeta con el saludo. Una sola vez por usuario y por
 * Navidad, guardado en Supabase (`seasonApi.claimIntro`), con la temporada encendida y hasta el 30
 * de diciembre (desde el 31 sale la bienvenida de Año Nuevo).
 *
 * Los personajes son animaciones Lottie de LottieFiles, gratuitas con la Lottie Simple License
 * (uso comercial permitido), elegidas por el usuario entre varias opciones:
 *   - Papá Noel: «Papa Noel, Santa Claus animation», de Hassan Sadeghi
 *     (lottiefiles.com/free-animation/papa-noel-santa-claus-animation-JsjbRBKCcJ).
 *   - Arbolito: «Christmas tree», de Christina Bublyk
 *     (lottiefiles.com/free-animation/christmas-tree-nJPrnGcGZd).
 *   - Muñeco de nieve: «Happy snowman jumping and waving his hand», de Dmitry
 *     (lottiefiles.com/free-animation/happy-snowman-jumping-and-waving-his-hand-F7pByTPhll).
 * Van dentro de la app (`assets/navidad/`), así que funcionan sin internet; el reproductor y los
 * dibujos se cargan solo cuando la animación va a salir.
 */

type LottieData = Record<string, unknown>;
interface Cast { lottie: typeof import("lottie-web").default; santa: LottieData; tree: LottieData; snowman: LottieData }

const loadCast = async (): Promise<Cast> => {
  const [player, santa, tree, snowman] = await Promise.all([
    import("lottie-web/build/player/lottie_light"),
    import("../assets/navidad/papa-noel.json"),
    import("../assets/navidad/arbol.json"),
    import("../assets/navidad/muneco.json"),
  ]);
  return { lottie: player.default, santa: santa.default, tree: tree.default, snowman: snowman.default };
};

const useReducedMotion = () => {
  const [reduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  return reduced;
};

/** Un personaje: recorta el lienzo a su dibujo (`viewBox`) y lo apoya en el suelo. */
const Character: React.FC<{ cast: Cast; data: LottieData; viewBox: string; still: boolean; speed?: number; className?: string; style?: React.CSSProperties }> = ({ cast, data, viewBox, still, speed = 1, className, style }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const anim = cast.lottie.loadAnimation({
      container: ref.current,
      renderer: "svg",
      loop: true,
      autoplay: !still,
      animationData: data,
      rendererSettings: { viewBoxSize: viewBox, preserveAspectRatio: "xMidYMax meet", progressiveLoad: false },
    });
    anim.setSpeed(speed);
    if (still) anim.goToAndStop(Math.floor(anim.totalFrames / 2), true);
    return () => anim.destroy();
  }, [cast, data, viewBox, still, speed]);
  return <div ref={ref} aria-hidden="true" className={className} style={style} />;
};

const FLAKES = Array.from({ length: 46 }, (_, i) => ({
  left: (i * 37 + 7) % 100,
  size: 3 + ((i * 7) % 6),
  duration: 7 + ((i * 5) % 8),
  delay: -((i * 2.3) % 10),
  drift: ((i % 5) - 2) * 18,
  opacity: 0.55 + ((i * 13) % 45) / 100,
}));

const STARS = Array.from({ length: 34 }, (_, i) => ({
  left: (i * 53 + 11) % 100,
  top: (i * 29 + 5) % 55,
  size: 1 + (i % 3),
  delay: (i * 0.37) % 3,
}));

export const ChristmasIntro: React.FC<{ username: string; firstName: string }> = ({ username, firstName }) => {
  const on = useChristmas();
  const still = useReducedMotion();
  const year = christmasIntroYear();
  const [cast, setCast] = useState<Cast | null>(null);
  const [open, setOpen] = useState(false);
  const [cardIn, setCardIn] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (!on || !year || !username || asked.current || !isOnline()) return;
    asked.current = true;
    let alive = true;
    (async () => {
      // Primero se cargan los dibujos: si fallan, no se marca como vista.
      let loaded: Cast;
      try { loaded = await loadCast(); } catch { return; }
      if (!alive || !(await seasonApi.claimIntro(year)) || !alive) return;
      setCast(loaded);
      setOpen(true);
    })();
    return () => { alive = false; };
  }, [on, year, username]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    // La tarjeta llega cuando Papá Noel ya está junto al árbol.
    const timer = window.setTimeout(() => setCardIn(true), still ? 0 : 4200);
    return () => { window.removeEventListener("keydown", onKey); window.clearTimeout(timer); };
  }, [open, still]);

  useEffect(() => { if (cardIn) buttonRef.current?.focus(); }, [cardIn]);

  if (!open || !cast) return null;
  const close = () => setOpen(false);

  return createPortal(
    <div className="fixed inset-0 z-[2147483647] overflow-hidden animate-in fade-in duration-700" role="dialog" aria-modal="true" aria-labelledby="xmas-intro-title">
      {/* Noche con estrellas. */}
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,#1f3a7a_0%,#0e1d4a_45%,#050b24_100%)]" />
      <div aria-hidden="true" className="absolute inset-0">
        {STARS.map((s, i) => (
          <span key={i} className="xmas-intro-star absolute rounded-full bg-white" style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s` }} />
        ))}
        <span className="absolute right-[9%] top-[8%] h-16 w-16 rounded-full bg-[radial-gradient(circle_at_40%_40%,#fffbea_0%,#fde68a_55%,#f59e0b_100%)] opacity-90 shadow-[0_0_60px_20px_rgba(253,230,138,0.25)] sm:h-24 sm:w-24" />
      </div>

      {/* Suelo nevado. */}
      <div aria-hidden="true" className="absolute inset-x-[-10%] bottom-[-14vh] h-[34vh] rounded-[50%] bg-[radial-gradient(ellipse_at_50%_20%,#ffffff_0%,#e2ecf9_55%,#b9cde8_100%)] shadow-[0_-10px_60px_rgba(186,230,253,0.25)]" />

      {/* Personajes. */}
      <div aria-hidden="true" className="absolute inset-x-0 bottom-[11vh] flex items-end justify-center gap-[1vw] px-2">
        <div className={still ? "" : "xmas-intro-from-left"}>
          <Character cast={cast} data={cast.snowman} viewBox="540 160 840 820" still={still} className="-mr-[3vw] h-[31vw] w-[31vw] max-h-[300px] max-w-[300px] md:mr-0 md:h-[29vh] md:w-[29vh]" />
        </div>
        <div className={still ? "" : "xmas-intro-grow"}>
          <Character cast={cast} data={cast.tree} viewBox="78 32 434 514" still={still} className="h-[54vw] w-[46vw] max-h-[470px] max-w-[400px] md:h-[45vh] md:w-[38vh]" />
        </div>
        <div className={still ? "" : "xmas-intro-walk-in"}>
          <Character cast={cast} data={cast.santa} viewBox="79 61 361 387" still={still} speed={0.8} className="-ml-[3vw] h-[35vw] w-[33vw] max-h-[330px] max-w-[310px] md:ml-0 md:h-[32vh] md:w-[30vh]" />
        </div>
      </div>

      {/* Nieve. */}
      {!still && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {FLAKES.map((f, i) => (
            <span
              key={i}
              className="xmas-flake"
              style={{
                left: `${f.left}%`,
                width: f.size,
                height: f.size,
                background: "#fff",
                boxShadow: "0 0 6px rgba(255,255,255,0.8)",
                opacity: f.opacity,
                animationDuration: `${f.duration}s`,
                animationDelay: `${f.delay}s`,
                ["--xmas-drift" as string]: `${f.drift}px`,
              }}
            />
          ))}
        </div>
      )}

      {/* Saltar, hasta que llega la tarjeta. */}
      {!cardIn && (
        <button type="button" onClick={close} className="absolute right-4 top-4 z-10 h-10 rounded-xl bg-white/10 px-4 text-sm font-bold text-white ring-1 ring-white/25 backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40">
          Saltar
        </button>
      )}

      {/* Tarjeta con el saludo. */}
      <div className="absolute inset-x-0 top-[5vh] flex justify-center px-4 sm:top-[7vh]">
        {cardIn && (
          <div className="w-full max-w-md rounded-3xl border border-white/15 bg-slate-900/55 px-6 py-6 text-center text-white shadow-[0_30px_80px_rgba(0,0,0,0.5)] backdrop-blur-md animate-in fade-in slide-in-from-top-6 duration-700 sm:px-10 sm:py-7">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-lg">
              <TreePine className="h-6 w-6" />
            </span>
            <h2 id="xmas-intro-title" className="mt-4 bg-gradient-to-r from-amber-200 via-yellow-100 to-amber-300 bg-clip-text text-[30px] font-black leading-tight tracking-tight text-transparent sm:text-[36px]">
              ¡Feliz Navidad{firstName ? `, ${firstName}` : ""}!
            </h2>
            <p className="mx-auto mt-3 max-w-sm text-[14.5px] leading-relaxed text-slate-200">
              Gracias por su trabajo de cada día. Que esta Navidad llegue con paz, salud y alegría para usted.
            </p>
            <button
              ref={buttonRef}
              type="button"
              onClick={close}
              className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-teal-600 px-8 text-sm font-bold text-white shadow-lg transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-300/50"
            >
              ¡Gracias!
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
