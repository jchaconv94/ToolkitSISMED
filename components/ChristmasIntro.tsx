import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { christmasIntroYear, seasonApi } from "../services/christmasSeason";
import { isOnline } from "../services/connectivity";
import { useChristmas } from "./ChristmasDecor";

/**
 * Animación navideña de bienvenida (2026-12-22, pedido del usuario: «que aparezca de la nada el
 * Papá Noel… y haga alguna acción… ponga la estrella en el árbol… o prenda sus foquitos»). Es una
 * escena corta:
 *   1. De noche, con nieve, cae un regalo que rebota en la nieve (pum, pum, pum) y se abre: sale
 *      Papá Noel (idea del usuario: «se rebota el regalo… y pum, sale Papá Noel»).
 *   2. El arbolito se dibuja de abajo arriba, todavía apagado.
 *   3. Papá Noel lanza una estrella que vuela dejando chispas y se posa en la punta del árbol.
 *   4. El árbol se enciende (la estrella brilla, salen los adornos, se prenden los foquitos) y el
 *      muñeco de nieve sale de la nieve al costado.
 *   5. «Feliz Navidad» se escribe en el cielo, sin recuadro (el usuario no quería «un cuadrado»),
 *      con el nombre, el mensaje y «¡Gracias!».
 * Una sola vez por usuario y por Navidad, guardado en Supabase (`seasonApi.claimIntro`), con la
 * temporada encendida y hasta el 30 de diciembre (desde el 31 sale la bienvenida de Año Nuevo).
 *
 * Los personajes son animaciones Lottie de LottieFiles, gratuitas con la Lottie Simple License
 * (uso comercial permitido), elegidas por el usuario:
 *   - Papá Noel: «Santa pop-up», de Carol Poon
 *     (lottiefiles.com/free-animation/santa-pop-up-RjxPVWtANn): sale del regalo; aquí se abre una
 *     vez (cuadros 0 a 24) y se queda afuera saludando (24 a 70, en bucle).
 *   - Arbolito: «Christmas tree», de Christina Bublyk
 *     (lottiefiles.com/free-animation/christmas-tree-nJPrnGcGZd). A sus capas se les puso una
 *     clase (`xi-star`, `xi-orn`, `xi-cord`) para apagarlas y encenderlas desde `index.css`.
 *   - Muñeco de nieve: «snowman», de _Kevin_Manuel_
 *     (lottiefiles.com/free-animation/snowman-dy7wxoGr3g). En su dibujo la mejilla derecha tapaba
 *     la nariz (lo notó el usuario); en `assets/navidad/muneco.json` las mejillas van debajo.
 * El texto usa Great Vibes (OFL). Todo va dentro de la app, así que funciona sin internet, y se
 * carga solo cuando la animación va a salir.
 */

type LottieData = Record<string, unknown>;
interface Cast { lottie: typeof import("lottie-web").default; santa: LottieData; tree: LottieData; snowman: LottieData }

const loadCast = async (): Promise<Cast> => {
  const [player, santa, tree, snowman] = await Promise.all([
    import("lottie-web/build/player/lottie_light"),
    import("../assets/navidad/papa-noel.json"),
    import("../assets/navidad/arbol.json"),
    import("../assets/navidad/muneco.json"),
    import("@fontsource/great-vibes/latin-400.css"),
  ]);
  try { await document.fonts?.load('400 64px "Great Vibes"'); } catch { /* sigue con la letra de respaldo */ }
  return { lottie: player.default, santa: santa.default, tree: tree.default, snowman: snowman.default };
};

const useReducedMotion = () => {
  const [reduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  return reduced;
};

/** Recorte de cada dibujo dentro de su lienzo (x, y, ancho, alto). */
const TREE_BOX = [78, 32, 434, 514] as const;
const SANTA_BOX = "150 130 400 570";
const SNOWMAN_BOX = "245 245 302 362";
/** Papá Noel: se abre el regalo (0 a 24) y luego se queda afuera saludando (24 a 70). */
const SANTA_POP: [number, number] = [0, 24];
const SANTA_WAVE: [number, number] = [24, 70];
/** Punta del árbol (donde va la estrella), en coordenadas de su lienzo. */
const TREE_TOP = [335, 82] as const;
/** Foquitos a lo largo de las guirnaldas del árbol, de arriba abajo. */
const BULBS: Array<[number, number]> = [
  [262, 168], [290, 212], [330, 236], [372, 230], [398, 196],
  [205, 292], [232, 330], [282, 360], [338, 368], [392, 350], [428, 316],
  [128, 402], [146, 450], [196, 470], [262, 474], [322, 462], [380, 448], [430, 432], [456, 404],
];
const BULB_COLORS = ["#fde047", "#f87171", "#7dd3fc", "#fdba74", "#f9a8d4", "#86efac"];

type Anim = ReturnType<Cast["lottie"]["loadAnimation"]>;

/** Un personaje. `stopAt` lo deja quieto en ese cuadro (y `animRef` permite moverlo después). */
const Character: React.FC<{ cast: Cast; data: LottieData; viewBox: string; still: boolean; stopAt?: number; animRef?: React.MutableRefObject<Anim | null>; speed?: number; className?: string }> = ({ cast, data, viewBox, still, stopAt, animRef, speed = 1, className }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const anim = cast.lottie.loadAnimation({
      container: ref.current,
      renderer: "svg",
      loop: stopAt === undefined,
      autoplay: !still && stopAt === undefined,
      animationData: data,
      rendererSettings: { viewBoxSize: viewBox, preserveAspectRatio: "xMidYMax meet", progressiveLoad: false },
    });
    anim.setSpeed(speed);
    if (stopAt !== undefined) anim.goToAndStop(stopAt, true);
    else if (still) anim.goToAndStop(Math.floor(anim.totalFrames / 2), true);
    if (animRef) animRef.current = anim;
    return () => {
      if (animRef) animRef.current = null;
      anim.destroy();
    };
  }, [cast, data, viewBox, still, stopAt, animRef, speed]);
  return <div ref={ref} aria-hidden="true" className={className} />;
};

/** Chispas sobre un lienzo: estallidos y la estela de la estrella. */
interface Spark { x: number; y: number; vx: number; vy: number; life: number; decay: number; size: number; hue: number; light: number; gravity: number; glint: boolean }
const sparkEngine = (canvas: HTMLCanvasElement) => {
  const ctx = canvas.getContext("2d");
  const sparks: Spark[] = [];
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);
  let frame = 0;
  const tick = () => {
    if (ctx) {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.globalCompositeOperation = "lighter";
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.life -= p.decay;
        if (p.life <= 0) { sparks.splice(i, 1); continue; }
        const a = Math.min(1, p.life * 1.3);
        const color = `hsla(${p.hue}, 100%, ${p.light}%, ${a})`;
        ctx.fillStyle = `hsla(${p.hue}, 100%, ${p.light}%, ${a * 0.25})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        if (p.glint) {
          // Destello en cruz, como una estrellita.
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          const r = p.size * 4 * a;
          ctx.beginPath();
          ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x + r, p.y);
          ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x, p.y + r);
          ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = "source-over";
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  const add = (s: Partial<Spark> & { x: number; y: number }) =>
    sparks.push({ vx: 0, vy: 0, life: 1, decay: 0.02, size: 2, hue: 45, light: 70, gravity: 0.03, glint: false, ...s });
  return {
    burst: (x: number, y: number, n: number, power: number, hues: number[]) => {
      for (let i = 0; i < n; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (0.4 + Math.random()) * power;
        add({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, hue: hues[i % hues.length], light: 65 + Math.random() * 25, size: 1 + Math.random() * 2.2, decay: 0.012 + Math.random() * 0.014, glint: Math.random() < 0.25 });
      }
    },
    trail: (x: number, y: number) => {
      for (let i = 0; i < 3; i++) {
        add({ x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 0.8, vy: Math.random() * 0.6, hue: 40 + Math.random() * 20, light: 70 + Math.random() * 25, size: 0.8 + Math.random() * 1.8, decay: 0.018 + Math.random() * 0.02, glint: Math.random() < 0.2 });
      }
    },
    stop: () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    },
  };
};

/** Dónde queda un punto del lienzo del árbol en la pantalla (el dibujo va abajo y centrado). */
const treePoint = (el: HTMLElement, x: number, y: number) => {
  const r = el.getBoundingClientRect();
  const [bx, by, bw, bh] = TREE_BOX;
  const scale = Math.min(r.width / bw, r.height / bh);
  const offsetX = (r.width - bw * scale) / 2;
  const offsetY = r.height - bh * scale;
  return { x: r.left + offsetX + (x - bx) * scale, y: r.top + offsetY + (y - by) * scale };
};

const FLAKES = Array.from({ length: 46 }, (_, i) => ({
  left: (i * 37 + 7) % 100,
  size: 3 + ((i * 7) % 6),
  duration: 7 + ((i * 5) % 8),
  delay: -((i * 2.3) % 10),
  drift: ((i % 5) - 2) * 18,
  opacity: 0.5 + ((i * 13) % 45) / 100,
}));

const STARS = Array.from({ length: 40 }, (_, i) => ({
  left: (i * 53 + 11) % 100,
  top: (i * 29 + 5) % 60,
  size: 1 + (i % 3),
  delay: (i * 0.37) % 3,
}));

/**
 * 0 noche · 1 cae el regalo y rebota · 2 sale Papá Noel · 3 se dibuja el árbol · 4 vuela la estrella
 * · 5 se enciende el árbol y sale el muñeco · 6 «Feliz Navidad» · 7 mensaje.
 */
type Phase = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
const LAST: Phase = 7;
/** El regalo cae en 1,8 s y toca la nieve en estos momentos (los de `xi-gift-drop` en index.css). */
const GIFT_DROP_MS = 1800;
const GIFT_BOUNCES = [0.42, 0.66, 0.84];

export const ChristmasIntro: React.FC<{ username: string; firstName: string }> = ({ username, firstName }) => {
  const on = useChristmas();
  const still = useReducedMotion();
  const year = christmasIntroYear();
  const [cast, setCast] = useState<Cast | null>(null);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>(0);
  const asked = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const santaRef = useRef<HTMLDivElement>(null);
  const santaAnim = useRef<Anim | null>(null);
  const starRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const engine = useRef<ReturnType<typeof sparkEngine> | null>(null);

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
      setPhase(still ? LAST : 0);
      setOpen(true);
    })();
    return () => { alive = false; };
  }, [on, year, username, still]);

  const close = useCallback(() => setOpen(false), []);

  // Chispas y tecla Esc mientras está abierta.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    if (!still && canvasRef.current) engine.current = sparkEngine(canvasRef.current);
    return () => {
      window.removeEventListener("keydown", onKey);
      engine.current?.stop();
      engine.current = null;
    };
  }, [open, still, close]);

  // El guion: cada fase lanza la siguiente.
  useEffect(() => {
    if (!open || still) return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    let raf = 0;
    const santaBox = () => santaRef.current?.getBoundingClientRect();

    if (phase === 0) later(700, () => setPhase(1));

    if (phase === 1) {
      // Nieve que salta cada vez que el regalo toca el suelo.
      GIFT_BOUNCES.forEach((at, i) => later(GIFT_DROP_MS * at, () => {
        const r = santaBox();
        if (r) engine.current?.burst(r.left + r.width / 2, r.bottom - 4, 26 - i * 7, 2.6 - i * 0.6, [205, 200, 210]);
      }));
      later(GIFT_DROP_MS + 150, () => setPhase(2));
    }

    if (phase === 2) {
      // ¡Pum! Se abre el regalo y sale Papá Noel; después se queda afuera saludando.
      const anim = santaAnim.current;
      if (anim) {
        const wave = () => {
          anim.removeEventListener("complete", wave);
          anim.loop = true;
          anim.playSegments(SANTA_WAVE, true);
        };
        anim.addEventListener("complete", wave);
        anim.playSegments(SANTA_POP, true);
      }
      later(250, () => {
        const r = santaBox();
        if (r) {
          engine.current?.burst(r.left + r.width / 2, r.top + r.height * 0.35, 90, 5, [45, 50, 0, 140, 200]);
          engine.current?.burst(r.left + r.width / 2, r.top + r.height * 0.35, 30, 2, [50]);
        }
      });
      later(1300, () => setPhase(3));
    }

    if (phase === 3) {
      // El árbol se dibuja de abajo arriba; una línea de chispas sube con él.
      const tree = treeRef.current;
      if (tree) {
        const duration = 1400;
        const t0 = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / duration);
          const y = TREE_BOX[1] + TREE_BOX[3] * (1 - t);
          const half = 0.42 * TREE_BOX[2] * (0.25 + 0.75 * (1 - t));
          for (let k = 0; k < 2; k++) {
            const x = TREE_TOP[0] - half + Math.random() * half * 2;
            const p = treePoint(tree, x, y);
            engine.current?.trail(p.x, p.y);
          }
          if (t < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      }
      later(1550, () => setPhase(4));
    }

    if (phase === 4) {
      // Papá Noel lanza la estrella: vuela en arco hasta la punta del árbol.
      const s = santaBox();
      const star = starRef.current;
      if (s && star && treeRef.current) {
        const from = { x: s.left + s.width * 0.5, y: s.top + s.height * 0.3 };
        const to = treePoint(treeRef.current, TREE_TOP[0], TREE_TOP[1]);
        const ctrl = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - window.innerHeight * 0.22 };
        const duration = 1400;
        const t0 = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / duration);
          const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          const x = (1 - e) * (1 - e) * from.x + 2 * (1 - e) * e * ctrl.x + e * e * to.x;
          const y = (1 - e) * (1 - e) * from.y + 2 * (1 - e) * e * ctrl.y + e * e * to.y;
          star.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${e * 540}deg) scale(${0.8 + 0.6 * Math.sin(Math.PI * t)})`;
          star.style.opacity = "1";
          engine.current?.trail(x, y);
          if (t < 1) raf = requestAnimationFrame(step);
          else {
            star.style.opacity = "0";
            engine.current?.burst(to.x, to.y, 120, 5.5, [48, 55, 40, 0]);
            setPhase(5);
          }
        };
        raf = requestAnimationFrame(step);
      } else later(300, () => setPhase(5));
    }

    if (phase === 5) {
      // Chispitas en cada foquito cuando se prende.
      const tree = treeRef.current;
      if (tree) {
        BULBS.forEach(([bx, by], i) => later(500 + i * 95, () => {
          const p = treePoint(tree, bx, by);
          engine.current?.burst(p.x, p.y, 8, 1.6, [48, 0, 200]);
        }));
      }
      later(2500, () => setPhase(6));
    }

    if (phase === 6) {
      // La pluma de chispas recorre «Feliz Navidad» mientras se escribe.
      const r = titleRef.current?.getBoundingClientRect();
      if (r) {
        const duration = 1900;
        const t0 = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / duration);
          const x = r.left + r.width * t;
          const y = r.top + r.height * (0.45 + 0.18 * Math.sin(t * Math.PI * 6));
          engine.current?.trail(x, y);
          if (t < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      }
      later(2000, () => setPhase(7));
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      cancelAnimationFrame(raf);
    };
  }, [open, still, phase]);

  useEffect(() => { if (phase === LAST) buttonRef.current?.focus(); }, [phase]);

  if (!open || !cast) return null;
  const lit = phase >= 5;

  return createPortal(
    <div className="fixed inset-0 z-[2147483647] overflow-hidden animate-in fade-in duration-700" role="dialog" aria-modal="true" aria-labelledby="xmas-intro-title">
      {/* Noche con estrellas; se aclara un poco cuando se enciende el árbol. */}
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,#1f3a7a_0%,#0e1d4a_45%,#050b24_100%)]" />
      <div aria-hidden="true" className={`absolute inset-0 bg-[radial-gradient(ellipse_at_50%_70%,rgba(253,224,71,0.18)_0%,rgba(253,224,71,0)_55%)] transition-opacity duration-[1600ms] ${lit ? "opacity-100" : "opacity-0"}`} />
      <div aria-hidden="true" className="absolute inset-0">
        {STARS.map((s, i) => (
          <span key={i} className="xmas-intro-star absolute rounded-full bg-white" style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s` }} />
        ))}
      </div>

      {/* Suelo nevado. */}
      <div aria-hidden="true" className="absolute inset-x-[-10%] bottom-[-14vh] h-[34vh] rounded-[50%] bg-[radial-gradient(ellipse_at_50%_20%,#ffffff_0%,#e2ecf9_55%,#b9cde8_100%)] shadow-[0_-10px_60px_rgba(186,230,253,0.25)]" />

      {/* Personajes. */}
      <div aria-hidden="true" className="absolute inset-x-0 bottom-[11vh] flex items-end justify-center gap-[1vw] px-2">
        <div className={still || lit ? "xi-snowman-in" : "opacity-0"}>
          <Character cast={cast} data={cast.snowman} viewBox={SNOWMAN_BOX} still={still} className="-mr-[2vw] h-[31vw] w-[26vw] max-h-[300px] max-w-[250px] md:mr-0 md:h-[29vh] md:w-[24vh]" />
        </div>
        <div ref={treeRef} className={`xi-tree relative h-[54vw] w-[46vw] max-h-[470px] max-w-[400px] md:h-[45vh] md:w-[38vh] ${still || phase >= 3 ? "xi-drawn" : ""} ${lit ? "xi-lit" : ""}`}>
          <Character cast={cast} data={cast.tree} viewBox={TREE_BOX.join(" ")} still={still} className="xi-tree-art absolute inset-0" />
          {/* Foquitos encima del árbol, en sus mismas coordenadas. */}
          <svg viewBox={TREE_BOX.join(" ")} preserveAspectRatio="xMidYMax meet" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            {BULBS.map(([x, y], i) => (
              <circle
                key={i}
                cx={x}
                cy={y}
                r={7}
                className="xi-bulb"
                fill={BULB_COLORS[i % BULB_COLORS.length]}
                style={{ ["--xi-delay" as string]: `${0.5 + i * 0.095}s`, ["--xi-twinkle" as string]: `${(i * 0.31) % 1.4}s`, color: BULB_COLORS[i % BULB_COLORS.length] }}
              />
            ))}
          </svg>
        </div>
        <div ref={santaRef} className={still ? "" : phase >= 1 ? "xi-gift-drop" : "opacity-0"}>
          <Character cast={cast} data={cast.santa} viewBox={SANTA_BOX} still={still} stopAt={still ? 40 : 0} animRef={santaAnim} className="-ml-[2vw] h-[36vw] w-[26vw] max-h-[330px] max-w-[240px] md:ml-0 md:h-[33vh] md:w-[24vh]" />
        </div>
      </div>

      {/* Nieve y chispas. */}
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
      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      {/* La estrella que lanza Papá Noel. */}
      <div ref={starRef} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 opacity-0" style={{ filter: "drop-shadow(0 0 10px #fde68a) drop-shadow(0 0 24px #f59e0b)" }}>
        <svg viewBox="-12 -12 24 24" className="h-9 w-9">
          <polygon points="0,-11 3,-3.5 11,-3.4 4.8,1.6 7,9.6 0,5 -7,9.6 -4.8,1.6 -11,-3.4 -3,-3.5" fill="#fde047" stroke="#f59e0b" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      </div>

      {/* Saltar, hasta que aparece el mensaje. */}
      {phase < LAST && (
        <button type="button" onClick={close} className="absolute right-4 top-4 z-10 h-10 rounded-xl bg-white/10 px-4 text-sm font-bold text-white ring-1 ring-white/25 backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40">
          Saltar
        </button>
      )}

      {/* El saludo, escrito en el cielo. */}
      <div className="absolute inset-x-0 top-[6vh] flex flex-col items-center px-4 text-center sm:top-[7vh]">
        <h2
          id="xmas-intro-title"
          ref={titleRef}
          className={`xi-title ${phase >= 6 ? "xi-title-in" : ""}`}
          style={{ fontFamily: '"Great Vibes", "Brush Script MT", cursive' }}
        >
          Feliz Navidad
        </h2>
        <div className={`transition-all duration-700 ${phase >= LAST ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}>
          {firstName && <p className="mt-1 text-[15px] font-bold uppercase tracking-[0.35em] text-amber-100 sm:text-[17px]">{firstName}</p>}
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-slate-100 [text-shadow:0_2px_12px_rgba(2,6,23,0.9)] sm:text-[16px]">
            Gracias por su trabajo de cada día. Que esta Navidad llegue con paz, salud y alegría para usted.
          </p>
          <button
            ref={buttonRef}
            type="button"
            onClick={close}
            tabIndex={phase >= LAST ? 0 : -1}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-teal-600 px-9 text-sm font-bold text-white shadow-[0_8px_30px_rgba(20,184,166,0.45)] transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-300/50"
          >
            ¡Gracias!
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
