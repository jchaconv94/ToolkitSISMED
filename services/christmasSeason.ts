/**
 * Temporada navideña (2026-12-22, pedido del usuario): nieve suave, gorrito en el logo, guirnalda
 * en la cabecera y saludo en Inicio. La enciende el administrador en Parámetros del Sistema y se
 * apaga sola el 7 de enero, por si nadie se acuerda de apagarla: al encenderla se guarda hasta
 * cuándo dura (el 6 de enero siguiente).
 *
 * Vive en su propia tabla (`supabase/SUPABASE_TEMPORADA_NAVIDENA.sql`), como los parámetros de la
 * campanita: la lee cualquier sesión y solo el administrador la cambia. Sin ese script la web
 * funciona igual, sin adornos.
 */
import { callSendKeysRpc } from "./sendKeys";

const SQL = "SUPABASE_TEMPORADA_NAVIDENA.sql";
const INTRO_SQL = "SUPABASE_TEMPORADA_NAVIDENA_ANIMACION.sql";
const CACHE_KEY = "aura_christmas_season";

export interface SeasonSetting {
  enabled: boolean;
  /** Último día con adornos (`AAAA-MM-DD`, hora de Perú). */
  until: string | null;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export const SEASON_OFF: SeasonSetting = { enabled: false, until: null };

/** La fecha de hoy en Perú, `AAAA-MM-DD`. */
export const limaIsoDate = (date: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

/** Hasta cuándo dura si se enciende hoy: el 6 de enero que viene (o el de este año, si aún no pasó). */
export const seasonUntil = (date: Date = new Date()): string => {
  const today = limaIsoDate(date);
  const year = Number(today.slice(0, 4));
  return today.slice(5) <= "01-06" ? `${year}-01-06` : `${year + 1}-01-06`;
};

/** ¿Se ven los adornos hoy? Encendida y sin pasar su fecha. */
export const isSeasonOn = (s: SeasonSetting | null | undefined, date: Date = new Date()): boolean =>
  !!s?.enabled && !!s.until && limaIsoDate(date) <= s.until;

/** Hasta el 25 de diciembre, Navidad; del 26 en adelante, Año Nuevo. */
export const seasonGreeting = (date: Date = new Date()): string => {
  const md = limaIsoDate(date).slice(5);
  return md >= "12-26" || md <= "01-06" ? "¡Feliz Año Nuevo" : "¡Feliz Navidad";
};

/**
 * Año nuevo de los fuegos artificiales (pedido del usuario del 2026-12-22): desde el 31 de
 * diciembre hasta el 6 de enero se muestran la primera vez que cada usuario entra, para que no se
 * los pierda quien entra recién el 2 o el 5. Fuera de esas fechas, `null`.
 */
export const fireworksYear = (date: Date = new Date()): number | null => {
  const today = limaIsoDate(date);
  const year = Number(today.slice(0, 4));
  const md = today.slice(5);
  if (md === "12-31") return year + 1;
  if (md <= "01-06") return year;
  return null;
};

/**
 * Animación navideña de bienvenida (pedido del usuario del 2026-12-22): una sola vez por usuario y
 * por Navidad, guardado en Supabase (`SUPABASE_TEMPORADA_NAVIDENA_ANIMACION.sql`) para que no
 * vuelva a salir en otra PC o en el celular. Sale en diciembre hasta el 30: desde el 31 le toca a
 * la bienvenida de Año Nuevo. Fuera de esas fechas, `null`.
 */
export const christmasIntroYear = (date: Date = new Date()): number | null => {
  const today = limaIsoDate(date);
  const md = today.slice(5);
  return md >= "12-01" && md <= "12-30" ? Number(today.slice(0, 4)) : null;
};

const fireworksKey = (username: string, year: number) => `aura_fireworks_${username.toLowerCase()}_${year}`;

/** ¿Ya los vio este usuario en este equipo? Si no se puede leer el almacenamiento, se dan por vistos. */
export const fireworksSeen = (username: string, year: number): boolean => {
  try { return localStorage.getItem(fireworksKey(username, year)) === "1"; } catch { return true; }
};

export const markFireworksSeen = (username: string, year: number) => {
  try { localStorage.setItem(fireworksKey(username, year), "1"); } catch { /* sin almacenamiento */ }
};

/* ------------------------------------------------------------ Lo leído, para toda la app */

const readCache = (): SeasonSetting => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const s = raw ? JSON.parse(raw) : null;
    return s && typeof s.enabled === "boolean" ? { enabled: s.enabled, until: s.until ?? null } : SEASON_OFF;
  } catch {
    return SEASON_OFF;
  }
};

let current: SeasonSetting = readCache();
const listeners = new Set<() => void>();

export const seasonStore = {
  get: () => current,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  set: (s: SeasonSetting) => {
    current = s;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ enabled: s.enabled, until: s.until })); } catch { /* sin almacenamiento */ }
    listeners.forEach((l) => l());
  },
};

export const seasonApi = {
  /** Lanza error si no se pudo leer (para que Parámetros del Sistema lo diga). */
  get: async (): Promise<SeasonSetting> => {
    const data = await callSendKeysRpc<Partial<SeasonSetting> | null>("app_season_get", {}, SQL);
    return { enabled: !!data?.enabled, until: data?.until ?? null, updatedBy: data?.updatedBy ?? null, updatedAt: data?.updatedAt ?? null };
  },
  /** Al iniciar sesión: si no se puede leer (sin internet, sin el SQL), se queda con lo último leído. */
  refresh: async () => {
    try { seasonStore.set(await seasonApi.get()); } catch { /* se queda con la copia */ }
  },
  /**
   * ¿Ya vio este año la animación de bienvenida? Sin internet o sin el SQL, `true`: mejor no
   * mostrarla que mostrarla en cada ingreso.
   */
  introSeen: async (year: number): Promise<boolean> => {
    try {
      return (await callSendKeysRpc<boolean>("app_season_intro_seen", { p_year: year }, INTRO_SQL)) !== false;
    } catch {
      return true;
    }
  },
  /** La marca como vista (al abrirse la caja: si el usuario sale de Inicio antes, la verá la próxima vez). */
  markIntroSeen: async (year: number): Promise<void> => {
    try { await callSendKeysRpc<boolean>("app_season_intro_claim", { p_year: year }, INTRO_SQL); } catch { /* se intentará la próxima vez */ }
  },
  save: async (enabled: boolean): Promise<SeasonSetting> => {
    const until = enabled ? seasonUntil() : null;
    await callSendKeysRpc<void>("app_season_save", { p_enabled: enabled, p_until: until }, SQL);
    const next = { enabled, until };
    seasonStore.set(next);
    return next;
  },
};
