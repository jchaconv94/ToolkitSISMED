import { loadIciStock, loadSourceData, type SourceRequest, type StockRequest } from "./guidesReviewLoad";

/**
 * Lee los DBF del SISMED fuera de la pantalla: un TFORMDET de varios meses pesa cientos de MB
 * y leerlo en la página la congelaría.
 */
const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage: (message: unknown) => void };

ctx.onmessage = async (e: MessageEvent<SourceRequest | StockRequest>) => {
  try {
    const result = "stockMonth" in e.data ? await loadIciStock(e.data) : await loadSourceData(e.data);
    ctx.postMessage({ ok: true, result });
  } catch (err) {
    ctx.postMessage({ ok: false, message: (err as Error)?.message || "No se pudieron leer los archivos del SISMED." });
  }
};
