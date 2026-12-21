import { describe, expect, test } from "vitest";
import { ProblemError } from "@biblioteca/core";
import { logAfterCommitError } from "./after-commit-log.ts";

describe("Registro das falhas do pós-commit (ADR-0031)", () => {
  const capture = (error: unknown): Record<string, string> => {
    const lines: string[] = [];
    logAfterCommitError("circulation.register-received-copies", error, (line) => lines.push(line));
    expect(lines).toHaveLength(1);
    return JSON.parse(lines[0]!) as Record<string, string>;
  };

  test("ProblemError: grava o caso de uso, o código do problema e a mensagem numa linha JSON", () => {
    const entry = capture(new ProblemError("version-conflict", { detail: "Reserva alterada em paralelo." }));
    expect(entry).toMatchObject({
      level: "error",
      useCase: "circulation.register-received-copies",
      errorCode: "version-conflict",
      errorMessage: "Reserva alterada em paralelo.",
    });
  });

  test("outro erro: grava o nome do erro e tira endereços de e-mail da mensagem", () => {
    const entry = capture(new TypeError("falha ao enviar para ana@alu.edu.br"));
    expect(entry.errorCode).toBe("TypeError");
    expect(entry.errorMessage).toBe("falha ao enviar para [e-mail omitido]");
  });

  test("valor lançado que não é Error: código unknown e mensagem genérica", () => {
    expect(capture("texto solto")).toMatchObject({ errorCode: "unknown", errorMessage: "Erro desconhecido." });
  });
});
