import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseSaveTarget } from "./saveFile";

const global = globalThis as { showSaveFilePicker?: unknown };

describe("Guardar como", () => {
  afterEach(() => { delete global.showSaveFilePicker; });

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
});
