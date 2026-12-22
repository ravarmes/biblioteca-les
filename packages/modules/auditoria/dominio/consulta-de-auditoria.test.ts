import { ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { AUDITORIA_READER_SCOPE, normalizarFiltroDeAuditoria } from "./consulta-de-auditoria.ts";

describe("Regras de consulta à auditoria (domínio)", () => {
  test("define AUDITORIA_READER_SCOPE com papel auditoria_reader no schema auditoria", () => {
    expect(AUDITORIA_READER_SCOPE).toEqual({ role: "auditoria_reader", searchPath: "auditoria" });
  });

  test("[2.2] valida a janela de/ate só quando as duas são informadas, aceita fronteira única e limita página entre 1 e 100", () => {
    for (const bad of [
      { de: "2026-11-10T12:00:00.000Z", ate: "2026-11-10T12:00:00.000Z", limit: 20 },
      { de: "2026-11-10T14:00:00.000Z", ate: "2026-11-10T12:00:00.000Z", limit: 20 },
      { de: "data-invalida", ate: "2026-11-10T12:00:00.000Z", limit: 20 },
    ]) {
      try {
        normalizarFiltroDeAuditoria(bad);
        expect.fail("Deveria falhar na janela");
      } catch (err) {
        const p = err as ProblemError;
        expect(p).toBeInstanceOf(ProblemError);
        expect(p.code).toBe("validation-error");
        expect(p.detail).toBe("A janela informada para auditoria é inválida.");
        expect(p.errors).toEqual([{ field: "de", message: "parâmetro 'from' deve ser anterior a 'to'" }]);
      }
    }

    expect(normalizarFiltroDeAuditoria({ de: "2026-11-10T10:00:00.000Z", limit: 0 }).limit).toBe(1);
    expect(normalizarFiltroDeAuditoria({ ate: "2026-11-10T12:00:00.000Z", limit: 10 }).limit).toBe(10);

    const ok = normalizarFiltroDeAuditoria({
      de: "2026-11-10T10:00:00.000Z",
      ate: "2026-11-10T12:00:00.000Z",
      limit: 250,
    });
    expect(ok.limit).toBe(100);
  });
});
