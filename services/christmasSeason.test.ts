import { describe, expect, it } from "vitest";
import { christmasIntroYear, fireworksYear, isSeasonOn, limaIsoDate, seasonGreeting, seasonUntil } from "./christmasSeason";

// Mediodía en Lima (UTC-5) para que la fecha no dependa de la zona del equipo de pruebas.
const at = (iso: string) => new Date(`${iso}T17:00:00Z`);

describe("Temporada navideña", () => {
  it("la fecha se toma en hora de Perú", () => {
    expect(limaIsoDate(new Date("2027-01-07T03:00:00Z"))).toBe("2027-01-06"); // 10 p. m. del 6 en Lima
  });

  it("al encenderla dura hasta el 6 de enero que viene", () => {
    expect(seasonUntil(at("2026-12-22"))).toBe("2027-01-06");
    expect(seasonUntil(at("2026-11-15"))).toBe("2027-01-06");
    expect(seasonUntil(at("2027-01-03"))).toBe("2027-01-06");
  });

  it("se apaga sola el 7 de enero aunque el interruptor siga encendido", () => {
    const s = { enabled: true, until: "2027-01-06" };
    expect(isSeasonOn(s, at("2026-12-24"))).toBe(true);
    expect(isSeasonOn(s, at("2027-01-06"))).toBe(true);
    expect(isSeasonOn(s, at("2027-01-07"))).toBe(false);
    // Y no vuelve sola en la Navidad siguiente.
    expect(isSeasonOn(s, at("2027-12-01"))).toBe(false);
    expect(isSeasonOn({ enabled: false, until: "2027-01-06" }, at("2026-12-24"))).toBe(false);
  });

  it("saluda por Navidad hasta el 25 y por Año Nuevo desde el 26", () => {
    expect(seasonGreeting(at("2026-12-25"))).toBe("¡Feliz Navidad");
    expect(seasonGreeting(at("2026-12-26"))).toBe("¡Feliz Año Nuevo");
    expect(seasonGreeting(at("2027-01-04"))).toBe("¡Feliz Año Nuevo");
  });

  it("fuegos artificiales: del 31 de diciembre al 6 de enero, del año que empieza", () => {
    expect(christmasIntroYear(at("2026-11-30"))).toBeNull();
    expect(christmasIntroYear(at("2026-12-01"))).toBe(2026);
    expect(christmasIntroYear(at("2026-12-30"))).toBe(2026);
    expect(christmasIntroYear(at("2026-12-31"))).toBeNull();
    expect(christmasIntroYear(at("2027-01-02"))).toBeNull();
    expect(christmasIntroYear(at("2027-12-24"))).toBe(2027);
    expect(fireworksYear(at("2026-12-30"))).toBeNull();
    expect(fireworksYear(at("2026-12-31"))).toBe(2027);
    expect(fireworksYear(at("2027-01-01"))).toBe(2027);
    expect(fireworksYear(at("2027-01-05"))).toBe(2027);
    expect(fireworksYear(at("2027-01-07"))).toBeNull();
  });
});
