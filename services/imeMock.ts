/**
 * PROTOTIPO: datos de ejemplo del IME para mostrar la pantalla antes de construirla con Supabase.
 * Cifras inventadas. Vive solo en la rama de trabajo: no se une a main hasta que se apruebe el diseño
 * (y entonces se borra).
 */
import type { ImeBalances, ImeBoletas, ImeDebt, ImeExpense, ImeGuide, ImeDeposit, ImeLastBoleta, ImePeriod } from "./imeCalc";
import type { ImeRecipes } from "./imeBook";

export type ImeStatus = "falta" | "enviado" | "observado" | "aprobado" | "libro";

export interface ImeMockSite {
  code: string;
  name: string;
  microred: string;
}

/** Lo que la web lee del SISMED del establecimiento (todas sus farmacias y puestos sumados). */
export interface ImeSismedData {
  venta: number;
  ventas: number;
  sis: number;
  interv: number;
  recetas: ImeRecipes;
  guias: ImeGuide[];
  leidoEl: string;
}

export interface ImeMockMonth {
  site: ImeMockSite;
  period: ImePeriod;
  status: ImeStatus;
  prev: ImeBalances;
  lastBoleta: ImeLastBoleta | null;
  sismed: ImeSismedData;
  boletas: ImeBoletas;
  depositos: ImeDeposit[];
  gastos: ImeExpense[];
  explicaciones: { message: string; reason: string }[];
  observacion?: string;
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

const STATUS: ImeStatus[] = ["enviado", "aprobado", "enviado", "falta", "enviado", "aprobado", "observado", "falta", "enviado", "enviado", "aprobado", "falta"];
const VENTA = [312.4, 128.9, 0, 845.2, 57.4, 1204.6, 96.3, 210, 0, 388.1, 4210.5, 143.7];
const VENTAS = [6, 3, 0, 15, 2, 21, 2, 4, 0, 7, 88, 3];
const DEUDAS: ImeDebt[][] = [
  [], [{ period: "2026-12", amount: 31.5 }], [], [{ period: "2026-11", amount: 57.4 }, { period: "2026-12", amount: 31.5 }], [{ period: "2026-10", amount: 57.4 }, { period: "2026-11", amount: 64.2 }, { period: "2026-12", amount: 48.9 }],
  [], [], [{ period: "2026-12", amount: 12.8 }], [], [], [], [],
];
const PAID = [312.4, 160.4, 0, 0, 0, 1204.6, 96.3, 0, 0, 380, 4210.5, 0];

/** Enero 2027: el primer mes en la web; diciembre 2026 viene del libro. */
export const imeMockMonth = (site: ImeMockSite, i: number): ImeMockMonth => {
  const status = STATUS[i] ?? "enviado";
  const ventas = VENTAS[i] ?? 3;
  const del = 13600 + i * 40;
  return {
    site,
    period: "2027-01",
    status,
    prev: {
      saldo90: 18000 + i * 2734.55,
      saldo10: 4200 + i * 611.4,
      reembolsoSis: 42000 + i * 5120.8,
      reembolsoInterv: 0,
      deudas: DEUDAS[i] ?? [],
    },
    lastBoleta: { serie: String(100 + i), al: del - 1 },
    sismed: {
      venta: VENTA[i] ?? 100,
      ventas,
      sis: 3100 + i * 812.27,
      interv: 0,
      recetas: recipes(ventas, 180 + i * 41, 40 + i * 9),
      guias: guides(i),
      leidoEl: "2027-02-04T09:12:00",
    },
    boletas: status === "falta" ? { rangos: [], anuladas: 0 } : { rangos: [{ serie: String(100 + i), del, al: del + ventas - 1 }], anuladas: 0 },
    depositos: status === "falta" || !PAID[i] ? [] : [{ fecha: "2027-01-31", numero: `27001${String(10450 + i)}`, importe: PAID[i] }],
    gastos: i === 0 ? [{ fecha: "2027-01-20", partida: "2.3.1 5.1 2", detalle: "Papel bond y tóner para la farmacia", documento: "Boleta B001-4521", importe: 86.5 }] : [],
    explicaciones: i === 9
      ? [{ message: "Depositó S/ 380,00 de S/ 388,10: falta S/ 8,10.", reason: "Se depositará con el T6 de febrero" }]
      : i === 6
        ? [{ message: "Faltan las boletas 13840 a 13841.", reason: "Se perdió una boleta" }]
        : [],
    observacion: status === "observado" ? "Adjunte la foto del T6 del 31/01: el número no coincide con el del banco." : undefined,
  };
};

export const IME_MOCK_MONTHS = IME_MOCK_SITES.map(imeMockMonth);

/** Historial de un establecimiento: los meses del libro, que terminan en los saldos de `prev`. */
export const imeMockHistory = (prev: ImeBalances) => {
  const periods = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  return periods.map((period, i) => ({
    period,
    status: "libro" as ImeStatus,
    venta: [404.6, 779.6, 0, 0, 312.9, 288.4][i],
    depositado: [404.6, 779.6, 0, 0, 255.5, 256.9][i],
    saldo90: prev.saldo90 - (5 - i) * 160.5,
    saldo10: prev.saldo10 - (5 - i) * 17.8,
    reembolsoSis: prev.reembolsoSis - (5 - i) * 380.25,
  }));
};
