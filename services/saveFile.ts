/**
 * Guardar un archivo preguntando dónde y con qué nombre (2026-12-01, pedido del usuario: «que no
 * se descargue de frente en la carpeta de descargas»).
 *
 * Chrome y Edge abren la ventana «Guardar como» del sistema (`showSaveFilePicker`) con el nombre
 * sugerido; Firefox, Safari y el celular no la tienen y el archivo va a Descargas como siempre.
 *
 * La ventana solo se abre en respuesta a un clic: se pide **antes** de armar el archivo (que puede
 * tardar segundos) y después se escribe en lo elegido.
 *
 *   const target = await chooseSaveTarget("Stock_030S05_2026-11.xlsx");
 *   if (!target) return; // canceló
 *   await target.write(blob);
 */
import { saveAs } from "file-saver";

export interface SaveTarget {
  write: (blob: Blob) => Promise<void>;
  /** «picker»: el usuario eligió carpeta y nombre; «download»: va a Descargas. */
  via: "picker" | "download";
}

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type FileHandle = { createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> };
type SavePicker = (options: {
  suggestedName: string;
  types?: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<FileHandle>;

const toDownloads = (name: string): SaveTarget => ({ via: "download", write: async (blob) => saveAs(blob, name) });

/** Dónde guardar `suggestedName`; `null` si el usuario canceló. */
export const chooseSaveTarget = async (suggestedName: string): Promise<SaveTarget | null> => {
  const picker = (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (typeof picker !== "function") return toDownloads(suggestedName);
  const extension = suggestedName.match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase();
  try {
    const handle = await picker({
      suggestedName,
      types: extension === ".xlsx" ? [{ description: "Libro de Excel", accept: { [XLSX_TYPE]: [".xlsx"] } }]
        : extension === ".pdf" ? [{ description: "Documento PDF", accept: { "application/pdf": [".pdf"] } }]
        : undefined,
    });
    return {
      via: "picker",
      write: async (blob) => {
        const stream = await handle.createWritable();
        await stream.write(blob);
        await stream.close();
      },
    };
  } catch (err) {
    if ((err as DOMException)?.name === "AbortError") return null;
    // Sin clic reciente o el navegador no deja abrirla (por ejemplo, dentro de un marco): Descargas.
    return toDownloads(suggestedName);
  }
};

/** Blob de un libro de Excel (`workbook.xlsx.writeBuffer()`). */
export const xlsxBlob = (buffer: ArrayBuffer | Uint8Array) => new Blob([buffer as ArrayBuffer], { type: XLSX_TYPE });
