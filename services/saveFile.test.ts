import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseSaveFolder, chooseSaveTarget } from "./saveFile";

const global = globalThis as { showSaveFilePicker?: unknown; showDirectoryPicker?: unknown };

describe("Guardar como", () => {
  afterEach(() => { delete global.showSaveFilePicker; delete global.showDirectoryPicker; });

  it("sin la ventana del sistema (Firefox, Safari, celular), va a Descargas", async () => {
    expect((await chooseSaveTarget("Stock.xlsx"))?.via).toBe("download");
  });

  it("pregunta dónde y con qué nombre, y escribe ahí", async () => {
    const written: Blob[] = [];
    const picker = vi.fn(async () => ({ createWritable: async () => ({ write: async (b: Blob) => { written.push(b); }, close: async () => undefined }) }));
    global.showSaveFilePicker = picker;
    const target = await chooseSaveTarget("Stock_030S05_2026-11.xlsx");
    expect(target?.via).toBe("picker");
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: "Stock_030S05_2026-11.xlsx" }));
    await target!.write(new Blob(["x"]));
    expect(written).toHaveLength(1);
  });

  it("si se cancela no se guarda nada", async () => {
    global.showSaveFilePicker = async () => { throw new DOMException("cancelado", "AbortError"); };
    expect(await chooseSaveTarget("Stock.xlsx")).toBeNull();
  });

  it("si el navegador no deja abrirla, va a Descargas", async () => {
    global.showSaveFilePicker = async () => { throw new DOMException("sin clic", "SecurityError"); };
    expect((await chooseSaveTarget("Stock.xlsx"))?.via).toBe("download");
  });

  it("varios archivos: se elige la carpeta una vez y cada uno va con su nombre", async () => {
    const written: string[] = [];
    global.showDirectoryPicker = async () => ({
      name: "ICI noviembre",
      getFileHandle: async (name: string) => ({ createWritable: async () => ({ write: async () => { written.push(name); }, close: async () => undefined }) }),
    });
    const folder = await chooseSaveFolder();
    expect(folder?.via).toBe("folder");
    expect(folder?.name).toBe("ICI noviembre");
    await folder!.write("ICI_2026-11_06502F01.pdf", new Blob(["a"]));
    await folder!.write("ICI_2026-11_06502F02.pdf", new Blob(["b"]));
    expect(written).toEqual(["ICI_2026-11_06502F01.pdf", "ICI_2026-11_06502F02.pdf"]);
  });

  it("sin la ventana de carpeta, a Descargas; si se cancela, nada", async () => {
    expect((await chooseSaveFolder())?.via).toBe("download");
    global.showDirectoryPicker = async () => { throw new DOMException("cancelado", "AbortError"); };
    expect(await chooseSaveFolder()).toBeNull();
  });
});
