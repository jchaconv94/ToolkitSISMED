import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Hand, MousePointerClick, Volume2, VolumeX, X } from "lucide-react";
import { christmasIntroYear, seasonApi } from "../services/christmasSeason";
import { isOnline } from "../services/connectivity";
import { introReplay, useChristmas } from "./ChristmasDecor";
import { createChristmasSound, type ChristmasSound } from "./christmasSound";

/**
 * Animación navideña de bienvenida (2026-12-22, ideas del usuario tras varias versiones):
 *   1. Al entrar a Inicio aparece sola, en el centro y sin oscurecer la página, una caja de regalo
 *      que salta (pum, pum, pum) con «¡Ábreme!» y el ícono de clic (el usuario rechazó un texto
 *      largo). Una capa transparente
 *      no deja tocar nada más de la página y la caja solo se abre con el clic: el navegador solo
 *      deja sonar la música después de un clic, y si se podía seguir usando la página, nadie la
 *      abría (pedido del usuario: «yo les conozco a los usuarios como son»). Abierta, se puede
 *      cerrar con la X de arriba a la derecha o Esc. Antes se abría sola a los 7 s.
 *   2. Al abrirse, la noche nevada sale de la caja y cubre la pantalla: el arbolito se arma solo
 *      (la animación que más le gustó al usuario), llega Papá Noel con su arbolito en la mano y dice
 *      «¡Jo, jo, jo!», y aparece el muñeco de nieve saludando (entero: armándose por partes no le
 *      gustó al usuario).
 *   3. El trineo con los renos pasa por detrás, a la altura del título, y «Feliz Navidad» se va
 *      escribiendo detrás de él a medida que avanza (idea del usuario). Sin recuadro (el usuario
 *      no quería «un cuadrado»). Luego salen el nombre, el mensaje y «¡Gracias!».
 *   4. Con música (pedido del usuario), sola y limpia: `components/christmasSound.ts`.
 * Una sola vez por usuario y por Navidad, guardado en Supabase al abrirse la caja
 * (`seasonApi.introSeen` / `markIntroSeen`: si sale de Inicio sin abrirla, la verá la próxima vez),
 * con la temporada encendida y hasta el 30 de diciembre (desde el 31 sale la bienvenida de Año Nuevo).
 *
 * El usuario rechazó los dibujos hechos a mano y los movimientos armados en código sobre
 * personajes sueltos («horrible»): todos los movimientos de los personajes son de sus animadores.
 * Son animaciones Lottie de LottieFiles, gratuitas con la Lottie Simple License (uso comercial
 * permitido), elegidas por el usuario:
 *   - Arbolito: «Christmas Tree», de JAStudio (lottiefiles.com/animations/christmas-tree-KqKDiHYvKJ),
 *     sin su círculo gris de fondo ni el piso. Se arma en los cuadros 0 a 80; luego repite sus brillos.
 *   - Trineo: «Santa Claus Sleigh Ride», de MJ Mograph
 *     (lottiefiles.com/animations/santa-claus-sleigh-ride-i7jdZYVSCd); el cruce del cielo va en CSS.
 *   - Papá Noel: «Santa», de Ника Зенкевич (lottiefiles.com/animations/santa-iXJLgPeDai), sin su fondo.
 *   - Muñeco de nieve: «Snowman», de Nieldan (lottiefiles.com/animations/snowman-vIpoa2Z9s0): solo
 *     su saludo (cuadros 124 a 165); los cuadros anteriores, donde se arma, no se usan.
 *   - Caja de regalo: «Birthday Gift», de Isaree Sook, pasada a rojo con moño dorado y sin su
 *     confeti: se abre en los cuadros 29 a 64 (salta la tapa y cae adelante) y se queda abierta.
 *   - Lo que sale de la caja: los adornos de «Xmas Gift», de Saad Ali Naseer
 *     (lottiefiles.com/free-animation/xmas-gift-animation-AgWG2Eynkf), sin su caja: un arbolito, una
 *     esfera, una campana y un bastón suben con su luz (cuadros 30 a 57) y flotan (57 a 135).
 *     El usuario eligió así la caja: «la 2, pero con el estilo de la 3».
 * El texto usa Great Vibes (OFL). Todo va dentro de la app, así que funciona sin internet, y se
 * carga solo cuando la animación va a salir.
 */

type LottieData = Record<string, unknown>;
interface Cast { lottie: typeof import("lottie-web").default; tree: LottieData; sleigh: LottieData; santa: LottieData; snowman: LottieData; gift: LottieData; ornaments: LottieData }

const loadCast = async (): Promise<Cast> => {
  const [player, tree, sleigh, santa, snowman, gift, ornaments] = await Promise.all([
    import("lottie-web/build/player/lottie_light"),
    import("../assets/navidad/arbol.json"),
    import("../assets/navidad/trineo.json"),
    import("../assets/navidad/papa-noel.json"),
    import("../assets/navidad/muneco.json"),
    import("../assets/navidad/regalo.json"),
    import("../assets/navidad/adornos.json"),
    import("@fontsource/great-vibes/latin-400.css"),
  ]);
  try { await document.fonts?.load('400 64px "Great Vibes"'); } catch { /* sigue con la letra de respaldo */ }
  return { lottie: player.default, tree: tree.default, sleigh: sleigh.default, santa: santa.default, snowman: snowman.default, gift: gift.default, ornaments: ornaments.default };
};

const useReducedMotion = () => {
  const [reduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  return reduced;
};

/** Recorte de cada dibujo dentro de su lienzo (x y ancho alto). */
const TREE_BOX = "110 -10 770 910";
const SANTA_BOX = "80 30 435 440";
const SNOWMAN_BOX = "180 150 670 770";
const SLEIGH_BOX = "100 120 590 310";
const GIFT_BOX = "300 60 2400 2840";
const ORNAMENTS_BOX = "0 0 300 300";
/** Cuadros de cada animación: lo que pasa una vez y lo que se repite después. */
const TREE_BUILD: [number, number] = [0, 80];
const TREE_LOOP: [number, number] = [80, 450];
const SNOWMAN_LOOP: [number, number] = [124, 165];
const GIFT_OPEN: [number, number] = [29, 64];
const ORNAMENTS_RISE: [number, number] = [30, 57];
const ORNAMENTS_FLOAT: [number, number] = [57, 135];
/** La caja salta cada 2,2 s y toca la nieve en estos momentos (los de `xi-gift-hop` en index.css). */
const HOP_CYCLE_MS = 2200;
const HOP_LANDINGS_MS = [418, 682, 990];
/** Lo que tarda el trineo en cruzar (`xi-sleigh` en index.css). */
const SLEIGH_MS = 5200;

type Anim = ReturnType<Cast["lottie"]["loadAnimation"]>;

/**
 * Un personaje. Quieto en `stopAt` hasta que `play` se enciende; entonces hace `intro` una vez y
 * repite `loop` (o toda la animación); con `hold`, se queda en el último cuadro de `intro`.
 * Con `still` (menos movimiento) queda quieto en `stillAt`.
 */
const Character: React.FC<{
  cast: Cast; data: LottieData; viewBox: string; play: boolean; still: boolean;
  intro?: [number, number]; loop?: [number, number]; hold?: boolean; stopAt?: number; stillAt?: number;
  animRef?: React.MutableRefObject<Anim | null>; className?: string;
}> = ({ cast, data, viewBox, play, still, intro, loop, hold, stopAt = 0, stillAt, animRef, className }) => {
  const ref = useRef<HTMLDivElement>(null);
  const anim = useRef<Anim | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const a = cast.lottie.loadAnimation({
      container: ref.current,
      renderer: "svg",
      loop: false,
      autoplay: false,
      animationData: data,
      rendererSettings: { viewBoxSize: viewBox, preserveAspectRatio: "xMidYMax meet", progressiveLoad: false },
    });
    a.goToAndStop(still ? (stillAt ?? stopAt) : stopAt, true);
    anim.current = a;
    if (animRef) animRef.current = a;
    return () => {
      anim.current = null;
      if (animRef) animRef.current = null;
      a.destroy();
    };
  }, [cast, data, viewBox, still, stopAt, stillAt, animRef]);
  useEffect(() => {
    const a = anim.current;
    if (!a || !play || still) return;
    const repeat = () => {
      a.loop = true;
      if (loop) a.playSegments(loop, true);
      else a.goToAndPlay(0, true);
    };
    if (intro) {
      let pending = true;
      const done = () => {
        if (!pending) return;
        pending = false;
        if (!hold) repeat();
      };
      a.addEventListener("complete", done);
      a.playSegments(intro, true);
      // Al desmontar, la animación ya puede estar destruida: basta con no hacer caso del aviso.
      return () => { pending = false; };
    }
    repeat();
  }, [play, still, intro, loop, hold]);
  return <div ref={ref} aria-hidden="true" className={className} />;
};

/** Chispas sobre un lienzo: estallidos y estelas. */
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

/** Colinas y pinos del fondo, para dar profundidad (se dibujan en un SVG que se estira a lo ancho). */
const PINES_FAR: Array<[number, number]> = [[40, 18], [95, 24], [150, 16], [690, 20], [760, 26], [830, 18], [900, 22], [960, 15]];
const PINES_NEAR: Array<[number, number]> = [[20, 34], [80, 28], [870, 30], [940, 38]];
const pine = (x: number, base: number, h: number) =>
  `M${x},${base - h} L${x - h * 0.32},${base - h * 0.45} L${x - h * 0.16},${base - h * 0.45} L${x - h * 0.42},${base} L${x + h * 0.42},${base} L${x + h * 0.16},${base - h * 0.45} L${x + h * 0.32},${base - h * 0.45} Z`;

/**
 * 0 la caja salta sola en Inicio · 1 se abre · 2 sale la noche: se arma el árbol, llegan Papá Noel
 * y el muñeco · 3 pasa el trineo escribiendo «Feliz Navidad» · 4 mensaje.
 */
type Phase = 0 | 1 | 2 | 3 | 4;
const LAST: Phase = 4;

/**
 * `auto`: sale sola (en Inicio) si este usuario no la vio esta Navidad. Con el botón flotante
 * «Ver la animación navideña» (`ChristmasControls`) sale otra vez en cualquier pantalla.
 */
export const ChristmasIntro: React.FC<{ username: string; firstName: string; auto: boolean }> = ({ username, firstName, auto }) => {
  const on = useChristmas();
  const still = useReducedMotion();
  /** Pantalla táctil: ícono de mano en vez del de clic. */
  const [touch] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
  const year = christmasIntroYear();
  const [cast, setCast] = useState<Cast | null>(null);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>(0);
  /** La tapa ya saltó: desde ahí suben los adornos. */
  const [lidUp, setLidUp] = useState(false);
  /** El árbol se arma recién cuando la luz que sale de la caja llega a la nieve. */
  const [treeOn, setTreeOn] = useState(false);
  const treeRef = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(false);
  /** Ya salió en esta visita: no vuelve a salir aunque no se haya podido marcar como vista. */
  const shown = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const santaRef = useRef<HTMLDivElement>(null);
  const snowmanRef = useRef<HTMLDivElement>(null);
  const sleighRef = useRef<HTMLDivElement>(null);
  const giftRef = useRef<HTMLButtonElement>(null);
  const giftSpot = useRef<{ x: number; y: number } | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const engine = useRef<ReturnType<typeof sparkEngine> | null>(null);
  const sound = useRef<ChristmasSound | null>(null);

  /** Empieza desde la caja, con todo en su lugar inicial. */
  const start = useCallback((loaded: Cast) => {
    shown.current = true;
    setCast(loaded);
    setLidUp(false);
    setTreeOn(false);
    setMuted(false);
    setPhase(still ? LAST : 0);
    setOpen(true);
  }, [still]);

  useEffect(() => {
    // Sin marca de «ya pregunté»: si la pantalla se vuelve a dibujar a mitad de la consulta, la
    // consulta anterior se descarta y esta la repite (preguntar no marca nada).
    if (!auto || !on || !year || !username || open || shown.current || !isOnline()) return;
    let alive = true;
    (async () => {
      if ((await seasonApi.introSeen(year)) || !alive) return;
      let loaded: Cast;
      try { loaded = await loadCast(); } catch { return; }
      if (!alive) return;
      start(loaded);
    })();
    return () => { alive = false; };
  }, [auto, on, year, username, still, open, start]);

  // Volver a verla con el botón flotante, desde el principio (la caja que salta).
  const replay = useSyncExternalStore(introReplay.subscribe, introReplay.get, introReplay.get);
  const lastReplay = useRef(replay);
  useEffect(() => {
    if (replay === lastReplay.current) return;
    lastReplay.current = replay;
    if (!on || open) return;
    let alive = true;
    loadCast().then((loaded) => { if (alive) start(loaded); }, () => { /* sin la animación, no sale */ });
    return () => { alive = false; };
  }, [replay, on, open, start]);

  const close = useCallback(() => setOpen(false), []);
  /** Abrir la caja. Con el clic el navegador ya deja sonar; si se abre sola, se intenta igual. */
  const openGift = useCallback(() => {
    sound.current?.unlock();
    setPhase((p) => (p === 0 ? 1 : p));
  }, []);
  const toggleMute = useCallback(() => {
    setMuted((m) => {
      sound.current?.unlock();
      sound.current?.setMuted(!m);
      return !m;
    });
  }, []);

  // Sonido mientras está abierta; se apaga al cerrar.
  useEffect(() => {
    if (!open || still) return;
    const s = createChristmasSound();
    sound.current = s;
    // Si el usuario ya hizo clic en la página (al iniciar sesión), el navegador deja sonar desde ya.
    s.unlock();
    return () => {
      s.stop();
      sound.current = null;
    };
  }, [open, still]);

  // Tecla Esc (cuando ya está abierta) y chispas.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase > 0) close();
      // Con la caja cerrada, el teclado tampoco sale de ella.
      if (e.key === "Tab" && phase === 0) {
        e.preventDefault();
        giftRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, phase, close]);
  useEffect(() => {
    if (!open || still || !canvasRef.current) return;
    engine.current = sparkEngine(canvasRef.current);
    return () => {
      engine.current?.stop();
      engine.current = null;
    };
  }, [open, still]);

  // El guion: cada fase lanza la siguiente.
  useEffect(() => {
    if (!open || still) return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    let raf = 0;
    let interval = 0;

    if (phase === 0) {
      // Un golpecito cada vez que la caja cae en la nieve.
      const hop = () => HOP_LANDINGS_MS.forEach((ms) => later(ms, () => sound.current?.thump()));
      hop();
      interval = window.setInterval(hop, HOP_CYCLE_MS);
      // Solo se abre con el clic: el foco va a la caja para que también se abra con Intro.
      later(60, () => giftRef.current?.focus({ preventScroll: true }));
    }

    if (phase === 1) {
      // ¡Se abre! Desde aquí cuenta como vista. Salta la tapa en un estallido de luz.
      if (year) void seasonApi.markIntroSeen(year);
      const r = giftRef.current?.getBoundingClientRect();
      giftSpot.current = r ? { x: r.left + r.width / 2, y: r.top + r.height * 0.45 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      // La música empieza con la caja (su arpa acompaña la apertura).
      sound.current?.melody();
      // La tapa salta hacia el cuadro 38 (unos 0,3 s): suben los adornos y, a la vez, llega la
      // noche y sale el árbol (el usuario: «inmediatamente el árbol tiene que salir juntamente
      // con los regalos de la caja»).
      later(260, () => {
        const p = giftSpot.current!;
        setLidUp(true);
        engine.current?.burst(p.x, p.y, 70, 7, [48, 55, 0, 140, 200, 330]);
        engine.current?.burst(p.x, p.y, 50, 2.4, [50]);
        setPhase(2);
      });
    }

    if (phase === 2) {
      // De la caja abierta baja un cometa hasta la nieve y ahí se arma el árbol, mientras los
      // adornos siguen subiendo; luego la caja se deshace en luz (`xi-gift-gone`): no queda
      // encima del árbol.
      const from = giftSpot.current!;
      const COMET_MS = 650;
      later(60, () => {
        const start = performance.now();
        const fly = (now: number) => {
          const r = treeRef.current?.getBoundingClientRect();
          const to = r ? { x: r.left + r.width / 2, y: r.top + r.height * 0.82 } : { x: from.x, y: window.innerHeight * 0.8 };
          const t = Math.min(1, (now - start) / COMET_MS);
          const e = t * t * (3 - 2 * t);
          // Un arco suave: sale hacia arriba y cae sobre la nieve.
          const x = from.x + (to.x - from.x) * e;
          const y = from.y + (to.y - from.y) * e - Math.sin(Math.PI * t) * 60;
          engine.current?.trail(x, y);
          engine.current?.trail(x, y);
          engine.current?.burst(x, y, 3, 0.7, [48, 55]);
          if (t < 1) raf = requestAnimationFrame(fly);
          else {
            engine.current?.burst(to.x, to.y, 70, 4.5, [48, 55, 0, 140]);
            setTreeOn(true);
          }
        };
        raf = requestAnimationFrame(fly);
      });
      // Llegan Papá Noel y el muñeco en un destello.
      const flash = (el: HTMLElement | null) => {
        const r = el?.getBoundingClientRect();
        if (r) engine.current?.burst(r.left + r.width / 2, r.top + r.height * 0.55, 80, 4.2, [48, 0, 50, 200]);
      };
      later(1500, () => flash(santaRef.current));
      later(2100, () => flash(snowmanRef.current));
      later(3700, () => setPhase(3));
    }

    if (phase === 3) {
      // El trineo pasa a la altura del título y «Feliz Navidad» se escribe detrás de él.
      const title = titleRef.current;
      const sleigh = sleighRef.current;
      if (title && sleigh) {
        const t = title.getBoundingClientRect();
        sleigh.style.top = `${t.top + t.height * 0.5 - sleigh.offsetHeight * 0.62}px`;
      }
      const step = () => {
        const r = sleighRef.current?.getBoundingClientRect();
        const tr = titleRef.current?.getBoundingClientRect();
        if (r && tr && titleRef.current) {
          // Lo escrito llega hasta la parte de atrás del trineo.
          const edge = r.left + r.width * 0.16;
          const frac = Math.max(0, Math.min(1, (edge - tr.left) / tr.width));
          titleRef.current.style.clipPath = `inset(-30% ${((1 - frac) * 100).toFixed(2)}% -30% -5%)`;
          if (frac > 0 && frac < 1) engine.current?.trail(edge, tr.top + tr.height * (0.4 + 0.25 * Math.random()));
          if (r.right > 0 && r.left < window.innerWidth) engine.current?.trail(r.left + r.width * 0.12, r.top + r.height * 0.72);
        }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      later(SLEIGH_MS + 150, () => setPhase(4));
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      window.clearInterval(interval);
      cancelAnimationFrame(raf);
    };
  }, [open, still, phase, openGift, year]);

  useEffect(() => { if (phase === LAST) buttonRef.current?.focus(); }, [phase]);

  if (!open || !cast) return null;
  const night = still || phase >= 2;
  const cast3 = still || phase >= 2;
  const spot = giftSpot.current;
  const reveal = spot ? `${spot.x}px ${spot.y}px` : "50% 50%";

  return createPortal(
    <div
      // Capa transparente: mientras dura no se puede tocar nada de la página, solo la caja.
      className="fixed inset-0 z-[2147483647] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby={night ? "xmas-intro-title" : undefined}
      aria-label={night ? undefined : "Regalo de Navidad"}
    >
      {/* La noche sale de la caja y cubre toda la pantalla. */}
      <div
        className="absolute inset-0"
        style={{ clipPath: night ? `circle(150% at ${reveal})` : `circle(0% at ${reveal})`, transition: still ? undefined : "clip-path 1.1s cubic-bezier(.65, 0, .35, 1)" }}
      >
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,#1f3a7a_0%,#0e1d4a_45%,#050b24_100%)]" />
        <div aria-hidden="true" className={`absolute inset-0 bg-[radial-gradient(ellipse_at_50%_72%,rgba(253,224,71,0.2)_0%,rgba(253,224,71,0)_50%)] transition-opacity duration-[2000ms] ${night ? "opacity-100" : "opacity-0"}`} />
        <div aria-hidden="true" className="absolute inset-0">
          {STARS.map((s, i) => (
            <span key={i} className="xmas-intro-star absolute rounded-full bg-white" style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s` }} />
          ))}
          <span className="absolute right-[8%] top-[46%] h-10 w-10 rounded-full bg-[radial-gradient(circle_at_40%_40%,#fffbea_0%,#fde68a_55%,#f59e0b_100%)] opacity-90 shadow-[0_0_60px_20px_rgba(253,230,138,0.22)] sm:right-[9%] sm:top-[9%] sm:h-20 sm:w-20" />
        </div>

        {/* Colinas lejanas con pinos y el suelo nevado. */}
        <svg aria-hidden="true" viewBox="0 0 1000 200" preserveAspectRatio="none" className="absolute inset-x-0 bottom-[14vh] h-[22vh] w-full">
          <path d="M0,120 C140,70 260,90 380,110 C520,135 640,60 780,80 C880,95 940,110 1000,100 L1000,200 L0,200 Z" fill="#20366b" opacity=".85" />
          {PINES_FAR.map(([x, h], i) => <path key={i} d={pine(x, x < 500 ? 112 - (x / 40) : 88 + (x - 680) / 20, h * 1.6)} fill="#18295a" />)}
          <path d="M0,150 C180,115 330,130 500,150 C650,168 820,120 1000,135 L1000,200 L0,200 Z" fill="#2c4a86" opacity=".9" />
          {PINES_NEAR.map(([x, h], i) => <path key={i} d={pine(x, 148 - (x > 500 ? 10 : 0), h * 1.8)} fill="#1b3163" />)}
        </svg>
        <div aria-hidden="true" className="absolute inset-x-[-10%] bottom-[-14vh] h-[34vh] rounded-[50%] bg-[radial-gradient(ellipse_at_50%_20%,#ffffff_0%,#e2ecf9_55%,#b9cde8_100%)] shadow-[0_-10px_60px_rgba(186,230,253,0.25)]" />

        {/* El trineo con los renos cruza el cielo. */}
        {!still && phase === 3 && (
          <div ref={sleighRef} aria-hidden="true" className="xi-sleigh absolute left-0 top-[6vh] w-[48vw] max-w-[460px] md:w-[30vw]">
            <Character cast={cast} data={cast.sleigh} viewBox={SLEIGH_BOX} play still={false} className="aspect-[59/31] w-full" />
          </div>
        )}

        {/* Personajes en la nieve. */}
        {/* El árbol va al centro exacto de la pantalla, alineado con el título y «¡Gracias!» (pedido del usuario). */}
        <div aria-hidden="true" className="absolute inset-x-0 bottom-[11vh] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-[1vw] px-2">
          <div ref={snowmanRef} className={`relative justify-self-end -mr-[2vw] md:mr-0 ${still ? "" : cast3 ? "xi-pop xi-pop-late" : "opacity-0"}`}>
            {/* Su sombra en la nieve, del mismo color y forma que la de Papá Noel (pedido del usuario). */}
            <span aria-hidden="true" className="absolute bottom-[-3%] left-[28.5%] h-[8.8%] w-[60%] rounded-[50%] bg-[#7599af]" />
            <Character cast={cast} data={cast.snowman} viewBox={SNOWMAN_BOX} play={cast3} still={still} loop={SNOWMAN_LOOP} stopAt={SNOWMAN_LOOP[0]} className="relative h-[34vw] w-[30vw] max-h-[320px] max-w-[280px] md:h-[30vh] md:w-[26vh]" />
          </div>
          <div ref={treeRef} className={night ? "" : "opacity-0"}>
            <Character cast={cast} data={cast.tree} viewBox={TREE_BOX} play={still || treeOn} still={still} intro={TREE_BUILD} loop={TREE_LOOP} stillAt={TREE_BUILD[1]} className="h-[58vw] w-[49vw] max-h-[520px] max-w-[440px] md:h-[50vh] md:w-[42vh]" />
          </div>
          <div ref={santaRef} className={`relative justify-self-start ${still ? "" : cast3 ? "xi-pop" : "opacity-0"}`}>
            <Character cast={cast} data={cast.santa} viewBox={SANTA_BOX} play={cast3} still={still} className="-ml-[2vw] h-[34vw] w-[34vw] max-h-[380px] max-w-[380px] md:ml-0 md:h-[35vh] md:w-[35vh]" />
            {cast3 && (
              <span className="xi-bubble absolute -top-[6%] left-[-6%] whitespace-nowrap rounded-2xl bg-white px-3 py-1.5 text-[15px] font-black text-rose-600 shadow-lg sm:text-[17px]">
                ¡Jo, jo, jo!
                <span className="absolute -bottom-1.5 right-6 h-3 w-3 rotate-45 bg-white" />
              </span>
            )}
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

        {/* El saludo, escrito en el cielo. */}
        <div className="absolute inset-x-0 top-[6vh] flex flex-col items-center px-4 text-center sm:top-[7vh]">
          <h2
            id="xmas-intro-title"
            ref={titleRef}
            className={`xi-title ${phase >= LAST ? "xi-title-done" : ""}`}
            style={{ fontFamily: '"Great Vibes", "Brush Script MT", cursive' }}
          >
            Feliz Navidad
          </h2>
          <div className={`transition-all duration-700 ${phase >= LAST ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}>
            {firstName && <p className="mt-1 text-[15px] font-bold uppercase tracking-[0.35em] text-amber-100 sm:text-[17px]">{firstName}</p>}
            <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-slate-100 [text-shadow:0_2px_12px_rgba(2,6,23,0.9)] sm:text-[16px]">
              Gracias por su trabajo de cada día. Que esta Navidad llegue con paz, salud y alegría para usted.
            </p>
          </div>
        </div>

        {/* «¡Gracias!» va abajo, sobre la nieve: debajo del mensaje tapaba la estrella del árbol. */}
        <div
          className={`absolute inset-x-0 flex justify-center transition-all duration-700 ${phase >= LAST ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
          style={{ bottom: "calc(3vh + env(safe-area-inset-bottom))" }}
        >
          <button
            ref={buttonRef}
            type="button"
            onClick={close}
            tabIndex={phase >= LAST ? 0 : -1}
            className="inline-flex h-11 items-center justify-center rounded-full bg-teal-600 px-9 text-sm font-bold text-white shadow-[0_8px_30px_rgba(20,184,166,0.45)] transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-300/50"
          >
            ¡Gracias!
          </button>
        </div>

        {/* Sonido. */}
        {!still && phase >= 1 && (
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Activar el sonido" : "Silenciar"}
            title={muted ? "Activar el sonido" : "Silenciar"}
            className="absolute left-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white ring-1 ring-white/25 backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
          >
            {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
        )}

        {/* Cerrar (pedido del usuario: una X arriba a la derecha), desde que se abre la caja. */}
        {phase >= 2 && (
          <button
            type="button"
            onClick={close}
            aria-label="Cerrar"
            title="Cerrar"
            className="absolute right-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white ring-1 ring-white/25 backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* La caja de regalo, sola en el centro de Inicio. Se abre al tocarla o sola. */}
      {!still && phase < 3 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <button
            ref={giftRef}
            type="button"
            onClick={openGift}
            aria-label="Abrir el regalo"
            className={`group pointer-events-auto relative flex flex-col items-center focus-visible:outline-none ${phase === 0 ? "xi-gift-hop cursor-pointer" : ""} ${phase >= 2 ? "xi-gift-gone" : ""}`}
          >
            <span aria-hidden="true" className="absolute inset-x-[12%] bottom-[16%] top-[34%] rounded-full bg-amber-300/70 blur-2xl" />
            <div className="relative h-[46vw] w-[43vw] max-h-[300px] max-w-[280px] transition-transform group-hover:scale-105 md:h-[32vh] md:w-[30vh]">
              {/* Lo que sale de la caja va detrás de ella: la luz y los adornos suben desde su boca. */}
              {lidUp && (
                <Character
                  cast={cast}
                  data={cast.ornaments}
                  viewBox={ORNAMENTS_BOX}
                  play
                  still={false}
                  stopAt={ORNAMENTS_RISE[0]}
                  intro={ORNAMENTS_RISE}
                  loop={ORNAMENTS_FLOAT}
                  className="absolute left-1/2 top-[47%] aspect-square h-[150%] -translate-x-1/2 -translate-y-1/2 [&_svg]:!overflow-visible"
                />
              )}
              <Character
                cast={cast}
                data={cast.gift}
                viewBox={GIFT_BOX}
                play={phase >= 1}
                still={false}
                stopAt={0}
                intro={GIFT_OPEN}
                hold
                className="relative h-full w-full drop-shadow-[0_18px_24px_rgba(15,23,42,0.35)] [&_svg]:!overflow-visible"
              />
            </div>
            <span aria-hidden="true" className="xi-gift-shadow mt-[-6px] h-3 w-[55%] rounded-[50%] bg-slate-900/25 blur-[2px]" />
            {phase === 0 && (
              <span className="xi-cta mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-4 py-1.5 text-[13px] font-bold text-rose-600 shadow-lg ring-1 ring-rose-100">
                {touch ? <Hand className="h-4 w-4" aria-hidden="true" /> : <MousePointerClick className="h-4 w-4" aria-hidden="true" />}
                ¡Ábreme!
              </span>
            )}
          </button>
        </div>
      )}

      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
    </div>,
    document.body,
  );
};
