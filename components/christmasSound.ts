/**
 * Sonidos de la animación navideña (2026-12-22, pedido del usuario: «que tenga sonido»). Se
 * generan con Web Audio en el navegador, sin archivos: funcionan sin internet y no hay licencias.
 *
 *   - `thump`: el golpecito de la caja al caer en cada salto.
 *   - `chime`: el repique mágico al abrirse la caja.
 *   - `melody`: «Jingle Bells» (James Lord Pierpont, 1857, dominio público) como cajita musical.
 *   - `sleighBells`: cascabeles que cruzan de izquierda a derecha con el trineo.
 *   - `twinkle`: un destello suelto (cada letra que se escribe).
 *
 * Los navegadores no dejan sonar una página hasta que el usuario hace clic en ella: el contexto
 * se crea o se reanuda con el clic en la caja. Si la caja se abre sola y el navegador no lo
 * permite, la animación sigue en silencio.
 */

type Ctx = AudioContext;

const NOTE: Record<string, number> = {
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, C7: 2093,
  C4: 261.63, G4: 392, F4: 349.23, A4: 440,
};

/** Estribillo de «Jingle Bells»: nota y duración en tiempos. */
const JINGLE: Array<[string, number]> = [
  ["E5", 1], ["E5", 1], ["E5", 2],
  ["E5", 1], ["E5", 1], ["E5", 2],
  ["E5", 1], ["G5", 1], ["C5", 1.5], ["D5", 0.5], ["E5", 4],
  ["F5", 1], ["F5", 1], ["F5", 1.5], ["F5", 0.5],
  ["F5", 1], ["E5", 1], ["E5", 1], ["E5", 0.5], ["E5", 0.5],
  ["E5", 1], ["D5", 1], ["D5", 1], ["E5", 1], ["D5", 2], ["G5", 2],
];
/** Bajo sencillo, una nota por compás (4 tiempos). */
const BASS = ["C4", "C4", "C4", "C4", "F4", "C4", "G4", "C4"];

export interface ChristmasSound {
  /** Llamar dentro de un clic: crea o reanuda el audio. */
  unlock: () => void;
  thump: () => void;
  chime: () => void;
  melody: () => void;
  sleighBells: (seconds: number) => void;
  twinkle: () => void;
  setMuted: (muted: boolean) => void;
  stop: () => void;
}

export const createChristmasSound = (): ChristmasSound => {
  let ctx: Ctx | null = null;
  let master: GainNode | null = null;
  let wet: GainNode | null = null;
  let muted = false;

  const ensure = (): Ctx | null => {
    if (ctx) return ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    // Un poco de eco de sala para que las campanas no suenen secas.
    const reverb = ctx.createConvolver();
    const length = Math.floor(ctx.sampleRate * 2.2);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
    }
    reverb.buffer = impulse;
    wet = ctx.createGain();
    wet.gain.value = 0.32;
    wet.connect(reverb);
    reverb.connect(master);
    return ctx;
  };

  /** ¿Se puede sonar ya? (contexto creado y no suspendido por el navegador). */
  const ready = () => !!ctx && ctx.state === "running" && !!master;

  /** Una nota de campana: varios parciales con caída exponencial. */
  const bell = (freq: number, at: number, opts: { gain?: number; decay?: number; pan?: number; partials?: Array<[number, number]> } = {}) => {
    if (!ctx || !master || !wet) return;
    const { gain = 0.18, decay = 1.2, pan = 0, partials = [[1, 1], [2, 0.35], [3, 0.12], [4.2, 0.06]] } = opts;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, at);
    out.gain.exponentialRampToValueAtTime(gain, at + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    let node: AudioNode = out;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out.connect(p);
      node = p;
    }
    node.connect(master);
    node.connect(wet);
    for (const [ratio, level] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq * ratio;
      g.gain.value = level;
      osc.connect(g);
      g.connect(out);
      osc.start(at);
      osc.stop(at + decay + 0.05);
    }
  };

  return {
    unlock: () => {
      const c = ensure();
      if (c && c.state === "suspended") void c.resume().catch(() => undefined);
    },
    thump: () => {
      if (!ready()) return;
      const c = ctx!;
      const t = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(55, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(g);
      g.connect(master!);
      osc.start(t);
      osc.stop(t + 0.2);
    },
    chime: () => {
      if (!ready()) return;
      const t = ctx!.currentTime + 0.02;
      ["C6", "E6", "G6", "C7"].forEach((n, i) => bell(NOTE[n], t + i * 0.07, { gain: 0.14, decay: 1.6, pan: -0.4 + i * 0.27 }));
      for (let i = 0; i < 10; i++) bell(2400 + Math.random() * 2600, t + 0.25 + Math.random() * 0.7, { gain: 0.035, decay: 0.5, pan: Math.random() * 2 - 1, partials: [[1, 1]] });
    },
    melody: () => {
      if (!ready()) return;
      const beat = 0.27;
      const t0 = ctx!.currentTime + 0.05;
      let at = t0;
      JINGLE.forEach(([n, beats]) => {
        bell(NOTE[n], at, { gain: 0.15, decay: Math.max(0.6, beats * beat * 2.2) });
        at += beats * beat;
      });
      BASS.forEach((n, i) => bell(NOTE[n], t0 + i * 4 * beat, { gain: 0.07, decay: 4 * beat * 1.6, partials: [[1, 1], [2, 0.2]] }));
    },
    sleighBells: (seconds: number) => {
      if (!ready()) return;
      const c = ctx!;
      const start = c.currentTime + 0.05;
      const step = 0.11;
      const count = Math.floor(seconds / step);
      for (let i = 0; i < count; i++) {
        const at = start + i * step + (Math.random() - 0.5) * 0.02;
        const pan = -1 + (2 * i) / count;
        // Más fuerte en el medio, cuando el trineo pasa por delante.
        const swell = 0.4 + 0.6 * Math.sin((Math.PI * i) / count);
        const accent = i % 2 === 0 ? 1 : 0.6;
        for (let k = 0; k < 2; k++) {
          bell(3200 + Math.random() * 2600, at + k * 0.012, { gain: 0.045 * swell * accent, decay: 0.16, pan, partials: [[1, 1], [1.48, 0.5], [2.03, 0.25]] });
        }
      }
    },
    twinkle: () => {
      if (!ready()) return;
      const t = ctx!.currentTime;
      bell(1800 + Math.random() * 2200, t, { gain: 0.05, decay: 0.6, pan: Math.random() * 1.6 - 0.8, partials: [[1, 1], [2.7, 0.2]] });
    },
    setMuted: (value: boolean) => {
      muted = value;
      if (master && ctx) master.gain.setTargetAtTime(value ? 0 : 0.8, ctx.currentTime, 0.05);
    },
    stop: () => {
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
      master = null;
      wet = null;
    },
  };
};
