import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Las fuentes NotoSans de los PDF llegaron dañadas el 2026-08-02 (cada byte que no era UTF-8
 * válido cambiado por U+FFFD, al subirlas como texto) y durante cuatro meses los PDF cayeron a
 * Helvetica sin que nadie lo notara (2026-12-01). Esta prueba comprueba cada tabla de la fuente.
 */
const tableChecksumsOk = (bytes: Buffer) => {
  const tables = bytes.readUInt16BE(4);
  const bad: string[] = [];
  for (let i = 0; i < tables; i++) {
    const entry = 12 + 16 * i;
    const tag = bytes.toString("latin1", entry, entry + 4);
    const checksum = bytes.readUInt32BE(entry + 4);
    const offset = bytes.readUInt32BE(entry + 8);
    const length = bytes.readUInt32BE(entry + 12);
    if (tag === "head") continue; // su checksum incluye el ajuste de todo el archivo
    let sum = 0;
    for (let at = offset; at < offset + length; at += 4) {
      const word = [0, 1, 2, 3].reduce((w, k) => w * 256 + (at + k < offset + length ? bytes[at + k] : 0), 0);
      sum = (sum + word) >>> 0;
    }
    if (sum !== checksum) bad.push(tag);
  }
  return bad;
};

describe("Fuentes de los PDF", () => {
  it.each(["NotoSans-Regular.ttf", "NotoSans-Bold.ttf"])("%s es una fuente TrueType sana", (name) => {
    const bytes = readFileSync(new URL(`../assets/fonts/${name}`, import.meta.url));
    expect(bytes.readUInt32BE(0)).toBe(0x00010000);
    expect(bytes.includes(Buffer.from([0xef, 0xbf, 0xbd, 0xef, 0xbf, 0xbd]))).toBe(false);
    expect(tableChecksumsOk(bytes)).toEqual([]);
  });
});
