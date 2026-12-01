/**
 * PROTOTIPO: datos de ejemplo del IME para mostrar la pantalla antes de construirla con Supabase.
 * Cifras inventadas. Vive solo en la rama de trabajo: no se une a main hasta que se apruebe el diseño
 * (y entonces se borra).
 */
import type { ImeBalances, ImeGuide, ImeInputs, ImePeriod } from "./imeCalc";
import type { ImeRecipes } from "./imeBook";

export type ImeStatus = "falta" | "registrado" | "revisado" | "libro";

export interface ImeMockSite {
  code: string;
  name: string;
  microred: string;
}

export interface ImeMockMonth {
  site: ImeMockSite;
  period: ImePeriod;
  status: ImeStatus;
  prev: ImeBalances;
  /** Lo que la web leyó del SISMED del establecimiento. */
  sismed: { venta: number; sis: number; interv: number; recetas: ImeRecipes; guias: ImeGuide[]; leidoEl: string };
  inputs: ImeInputs;
  boletas: { serie: string; del: number; al: number; anuladas: number };
  registradoPor?: string;
  revisadoPor?: string;
}

export const IME_MOCK_SITES: ImeMockSite[] = [
  { code: "06524", name: "C.S. BARRANCA", microred: "MR ALTO BIAVO" },
  { code: "06525", name: "P.S. CUZCO", microred: "MR ALTO BIAVO" },
  { code: "06526", name: "P.S. INCAICO", microred: "MR ALTO BIAVO" },
  { code: "06527", name: "P.S. JOSE OLAYA", microred: "MR ALTO BIAVO" },
  { code: "06528", name: "P.S. NUEVA ARICA", microred: "MR ALTO BIAVO" },
  { code: "06519", name: "C.S. NUEVO LIMA", microred: "MR BAJO BIAVO" },
  { code: "06520", name: "P.S. NUEVO TARAPOTO", microred: "MR BAJO BIAVO" },
  { code: "06521", name: "P.S. DOS UNIDOS", microred: "MR BAJO BIAVO" },
  { code: "06522", name: "P.S. LA UNION", microred: "MR BAJO BIAVO" },
  { code: "06523", name: "P.S. SANTA ELENA", microred: "MR BAJO BIAVO" },
  { code: "06502", name: "HOSPITAL BELLAVISTA", microred: "MR BELLAVISTA" },
  { code: "06503", name: "P.S. BUENOS AIRES", microred: "MR BELLAVISTA" },
];

const recipes = (demanda: number, sis: number, interv: number): ImeRecipes => ({ demanda, sis, interv, exoneraciones: 0, donaciones: 0 });

const guides = (seed: number): ImeGuide[] => [
  { fecha: "2027-01-08", numero: `000${2100 + seed}`, importe: 1800 + seed * 137.35, referencia: "SISMED" },
  { fecha: "2027-01-19", numero: `000${2140 + seed}`, importe: 950 + seed * 61.2, referencia: "SISMED" },
];

const STATUS: ImeStatus[] = ["registrado", "revisado", "registrado", "falta", "registrado", "revisado", "registrado", "falta", "registrado", "registrado", "revisado", "falta"];

/** Enero 2027: el primer mes en la web; diciembre 2026 viene del libro. */
export const imeMockMonth = (site: ImeMockSite, i: number): ImeMockMonth => {
  const venta = [312.4, 128.9, 0, 845.2, 57.4, 1204.6, 96.3, 210, 0, 388.1, 4210.5, 143.7][i] ?? 100;
  const deudaPrev = [0, 31.5, 0, 0, 57.4, 0, 0, 12.8, 0, 0, 0, 0][i] ?? 0;
  const status = STATUS[i] ?? "registrado";
  const depositado = status === "falta" ? 0 : i === 4 ? 57.4 : i === 7 ? 0 : venta;
  return {
    site,
    period: "2027-01",
    status,
    prev: {
      saldo90: 18000 + i * 2734.55,
      saldo10: 4200 + i * 611.4,
      reembolsoSis: 42000 + i * 5120.8,
      reembolsoInterv: 0,
      deuda: deudaPrev,
    },
    sismed: {
      venta,
      sis: 3100 + i * 812.27,
      interv: 0,
      recetas: recipes(i === 2 || i === 8 ? 0 : 6 + i * 3, 180 + i * 41, 40 + i * 9),
      guias: guides(i),
      leidoEl: "2027-02-04T09:12:00",
    },
    inputs: {
      depositos: depositado
        ? [
            { fecha: "2027-01-31", numero: `2700${10450 + i}`, importe: i === 4 ? 0 : depositado },
            ...(deudaPrev ? [{ fecha: "2027-01-12", numero: `2700${10300 + i}`, importe: deudaPrev, regulariza: "2026-12" }] : []),
          ].filter((d) => d.importe)
        : [],
      ventaSismed: venta,
      consumoSis: 3100 + i * 812.27,
      consumoInterv: 0,
      exoneracion90: 0,
      exoneracion10: 0,
      guias: guides(i),
      gastos: i === 0 ? [{ fecha: "2027-01-20", partida: "2.3.1 5.1 2", detalle: "Papel bond y tóner para la farmacia", documento: "Boleta B001-4521", importe: 86.5 }] : [],
      fondos: [],
    },
    boletas: { serie: String(100 + i), del: 13600 + i * 10, al: 13600 + i * 10 + (6 + i * 3) - 1, anuladas: 0 },
    registradoPor: status !== "falta" ? "Responsable de farmacia" : undefined,
    revisadoPor: status === "revisado" ? "UNGET Bellavista" : undefined,
  };
};

export const IME_MOCK_MONTHS = IME_MOCK_SITES.map(imeMockMonth);

/** Historial de un establecimiento: los meses del libro y enero 2027 en la web. */
export const imeMockHistory = (site: ImeMockSite) => {
  const periods = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  return periods.map((period, i) => ({
    period,
    status: "libro" as ImeStatus,
    venta: [404.6, 779.6, 0, 0, 312.9, 288.4][i],
    deuda: [0, 0, 238.3, 57.4, 0, 0][i],
    saldo90: 17200 + i * 160.5,
    saldo10: 4100 + i * 17.8,
    reembolsoSis: 40100 + i * 380.25,
    site,
  }));
};
