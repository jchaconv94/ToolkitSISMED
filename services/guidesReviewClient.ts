import { loadIciStock, loadSourceData, type SourceData, type SourceRequest, type StockRequest } from "./guidesReviewLoad";
import type { StockLot } from "./guidesReview";

/** Corre en un worker para no congelar la página; si el navegador no puede, aquí mismo. */
const inWorker = <T>(request: SourceRequest | StockRequest, here: () => Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./guidesReview.worker.ts", import.meta.url), { type: "module" });
    } catch {
      here().then(resolve, reject);
      return;
    }
    worker.onmessage = (e: MessageEvent<{ ok: true; result: T } | { ok: false; message: string }>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result);
      else reject(new Error(e.data.message));
    };
    worker.onerror = () => {
      worker.terminate();
      here().then(resolve, reject);
    };
    worker.postMessage(request);
  });

/** Lee los DBF de una de las dos carpetas. */
export const loadSource = (request: SourceRequest): Promise<SourceData> => inWorker(request, () => loadSourceData(request));

/** El ICI de un mes, lote por lote, para el Excel de stock de un mes que no está guardado. */
export const loadStockMonth = (request: StockRequest): Promise<StockLot[] | null> => inWorker(request, () => loadIciStock(request));
