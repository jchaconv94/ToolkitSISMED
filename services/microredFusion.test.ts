import { describe, expect, it } from "vitest";
import { fusedMicrored, fusionProblem, type MicroredFusion } from "./microredFusion";

const fusions: MicroredFusion[] = [{ name: "Bellavista 2", unget: "BELLAVISTA", microredes: ["Bellavista", "Huingoyacu"] }];

describe("Fusión de microredes de prueba", () => {
  it("los establecimientos de las microredes fusionadas van con el nombre de la fusión, solo en su UNGET", () => {
    expect(fusedMicrored(fusions, "BELLAVISTA", "Huingoyacu")).toBe("Bellavista 2");
    expect(fusedMicrored(fusions, "BELLAVISTA", "San Rafael")).toBe("San Rafael");
    expect(fusedMicrored(fusions, "JUANJUI", "Bellavista")).toBe("Bellavista");
  });

  it("pide dos o más microredes y un nombre que no choque con otra microred u otra fusión", () => {
    const all = ["Alto Biavo", "Bellavista", "Huingoyacu", "San Rafael"];
    expect(fusionProblem("Juntas", ["San Rafael"], all, fusions, "BELLAVISTA")).toBe("Elija dos o más microredes.");
    expect(fusionProblem("  ", ["Alto Biavo", "San Rafael"], all, fusions, "BELLAVISTA")).toBe("Escriba el nombre de la fusión.");
    expect(fusionProblem("alto biavo", ["Huingoyacu", "San Rafael"], all, [], "BELLAVISTA")).toMatch(/ese nombre/);
    expect(fusionProblem("BELLAVISTA 2", ["Alto Biavo", "San Rafael"], all, fusions, "BELLAVISTA")).toMatch(/ese nombre/);
    // Puede llevar el nombre de una de las que se fusionan.
    expect(fusionProblem("San Rafael", ["Alto Biavo", "San Rafael"], all, fusions, "BELLAVISTA")).toBeNull();
  });
});
