/**
 * Fusión de microredes de prueba en el Historial de disponibilidad (2026-12-21, pedido del
 * usuario: «solamente en el navegador… para ver cuánto sería el porcentaje de disponibilidad de
 * esas tres fusionadas»). No se guarda en ningún lado: el registro de Establecimientos y lo
 * guardado en el historial siguen por microred separada; solo cambia cómo se agrupan los
 * establecimientos en la pantalla mientras está abierta.
 */
export interface MicroredFusion {
  /** Nombre que se le da a la fusión («Bellavista 2»). */
  name: string;
  /** UNGET de las microredes fusionadas (solo se fusionan microredes de una misma UNGET). */
  unget: string;
  /** Microredes del registro que se juntan. */
  microredes: string[];
}

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** La microred con que se muestra un establecimiento: la fusión que la incluye o la suya. */
export const fusedMicrored = (fusions: MicroredFusion[], unget: string, microred: string): string =>
  fusions.find((f) => f.unget === unget && f.microredes.includes(microred))?.name ?? microred;

/**
 * Qué impide crear la fusión, o `null` si se puede: dos o más microredes, un nombre, y que el
 * nombre no sea el de otra microred que queda aparte ni el de otra fusión.
 */
export const fusionProblem = (name: string, picked: string[], microredesOfUnget: string[], fusions: MicroredFusion[], unget: string): string | null => {
  if (picked.length < 2) return "Elija dos o más microredes.";
  const n = fold(name);
  if (!n) return "Escriba el nombre de la fusión.";
  const taken = [
    ...microredesOfUnget.filter((m) => !picked.includes(m)),
    ...fusions.filter((f) => f.unget === unget).map((f) => f.name),
  ];
  if (taken.some((t) => fold(t) === n)) return "Ya hay una microred o una fusión con ese nombre.";
  return null;
};
