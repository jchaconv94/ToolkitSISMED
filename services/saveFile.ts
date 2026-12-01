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

/** Una carpeta donde guardar varios archivos (`write(nombre, blob)`). */
export interface FolderTarget {
  write: (name: string, blob: Blob) => Promise<void>;
  /** «folder»: el usuario eligió la carpeta (`name` es su nombre); «download»: van a Descargas. */
  via: "folder" | "download";
  name?: string;
}

type DirectoryHandle = { name: string; getFileHandle: (name: string, options: { create: boolean }) => Promise<FileHandle> };
type DirectoryPicker = (options?: { id?: string; mode?: "read" | "readwrite" }) => Promise<DirectoryHandle>;

/**
 * Para guardar varios archivos de una vez (el ICI en PDF de cada farmacia, 2026-12-01): se pide
 * la carpeta una sola vez (`showDirectoryPicker`, Chrome y Edge) y cada archivo se guarda ahí con
 * su nombre. Sin esa ventana, cada archivo va a Descargas. `null` si el usuario canceló. Como
 * `chooseSaveTarget`, se pide antes de armar los archivos.
 */
export const chooseSaveFolder = async (): Promise<FolderTarget | null> => {
  const picker = (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  const downloads: FolderTarget = { via: "download", write: async (name, blob) => saveAs(blob, name) };
  if (typeof picker !== "function") return downloads;
  try {
    const folder = await picker({ id: "toolkit-sismed-guardar", mode: "readwrite" });
    return {
      via: "folder",
      name: folder.name,
      write: async (name, blob) => {
        const stream = await (await folder.getFileHandle(name, { create: true })).createWritable();
        await stream.write(blob);
        await stream.close();
      },
    };
  } catch (err) {
    if ((err as DOMException)?.name === "AbortError") return null;
    return downloads;
  }
};

/** Blob de un libro de Excel (`workbook.xlsx.writeBuffer()`). */
export const xlsxBlob = (buffer: ArrayBuffer | Uint8Array) => new Blob([buffer as ArrayBuffer], { type: XLSX_TYPE });
