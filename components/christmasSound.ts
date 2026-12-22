import musicUrl from "../assets/navidad/musica.mp3";

/**
 * Sonido de la animación navideña (2026-12-22, pedido del usuario: «que tenga sonido»).
 *
 *   - `thump`: el golpecito de la caja al caer en cada salto (antes de abrirla), generado aquí.
 *   - `melody`: la música, `assets/navidad/musica.mp3` (unos 30 s que se apagan solos). Es
 *     «We Wish You a Merry Christmas» (villancico inglés tradicional, dominio público) arreglado
 *     para la app con celesta, flauta, oboe, cuerdas, arpa, cornos y cascabeles, y tocado con los
 *     instrumentos grabados de MuseScore General (licencia MIT). El usuario la eligió entre cinco
 *     («la A está chévere»); rechazó la cajita musical generada aquí y dos grabaciones de bandas.
 *
 * La música suena sola y a su volumen: el usuario rechazó las campanas, cascabeles y destellos
 * generados que sonaban encima («no suena limpio… no te pedí otra música encima»).
 *
 * Los navegadores no dejan sonar una página hasta que el usuario hace clic en ella: el contexto
 * se crea o se reanuda con el clic en la caja. Si la caja se abre sola y el navegador no lo
 * permite, la animación sigue en silencio.
 */

type Ctx = AudioContext;

/** La música se descarga una sola vez por visita (va dentro de la app: también sin internet). */
let musicBytes: Promise<ArrayBuffer | null> | null = null;
const loadMusic = () => {
  musicBytes ??= fetch(musicUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  return musicBytes;
};

export interface ChristmasSound {
  /** Llamar dentro de un clic: crea o reanuda el audio. */
  unlock: () => void;
  thump: () => void;
  melody: () => void;
  setMuted: (muted: boolean) => void;
  stop: () => void;
}

export const createChristmasSound = (): ChristmasSound => {
  let ctx: Ctx | null = null;
  let master: GainNode | null = null;
  let muted = false;
  let music: AudioBufferSourceNode | null = null;
  let musicBuffer: Promise<AudioBuffer | null> | null = null;
  /** Se decodifica apenas hay audio, para que suene a tiempo. */
  const decodeMusic = (c: Ctx) => {
    musicBuffer ??= loadMusic().then((bytes) => (bytes ? c.decodeAudioData(bytes.slice(0)) : null)).catch(() => null);
    return musicBuffer;
  };
  void loadMusic();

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
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    return ctx;
  };

  /** ¿Se puede sonar ya? (contexto creado y no suspendido por el navegador). */
  const ready = () => !!ctx && ctx.state === "running" && !!master;

  return {
    unlock: () => {
      const c = ensure();
      if (!c) return;
      if (c.state === "suspended") void c.resume().catch(() => undefined);
      void decodeMusic(c);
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
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(g);
      g.connect(master!);
      osc.start(t);
      osc.stop(t + 0.2);
    },
    melody: () => {
      const c = ctx;
      if (!c || music) return;
      void decodeMusic(c).then((buffer) => {
        // Si se cerró mientras se preparaba, ya no suena.
        if (!buffer || ctx !== c || !master || music) return;
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.connect(master);
        src.start(c.currentTime + 0.02);
        music = src;
      });
    },
    setMuted: (value: boolean) => {
      muted = value;
      if (master && ctx) master.gain.setTargetAtTime(value ? 0 : 1, ctx.currentTime, 0.05);
    },
    stop: () => {
      // La música se apaga suave en vez de cortarse de golpe.
      const c = ctx;
      if (c && master) {
        master.gain.cancelScheduledValues(c.currentTime);
        master.gain.setTargetAtTime(0, c.currentTime, 0.12);
        window.setTimeout(() => void c.close().catch(() => undefined), 600);
      } else if (c) void c.close().catch(() => undefined);
      ctx = null;
      master = null;
      music = null;
    },
  };
};
