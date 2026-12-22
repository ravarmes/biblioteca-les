import type { ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { Email, Matricula } from "../dominio/objetos-de-valor.ts";
import { CalendarioConformistaClient, gerarDiasLetivos } from "./calendario-client.ts";
import { exigirAlunoComMatriculaAtiva, InMemorySecretaria, traduzirAlunoDaSecretaria } from "./tradutor-da-secretaria.ts";

describe("Integrações ACL (Secretaria) e Conformista (Calendário)", () => {
  test("[ACL] traduz campos brutos da Secretaria e bloqueia matrícula trancada", async () => {
    const traduzido = traduzirAlunoDaSecretaria({
      ra: " 2026-0099 ",
      nome_civil: " João Pereira ",
      sit_matricula: "CONCLUIDO",
      cod_curso: "EC-01",
      email_institucional: "JOAO@ALU.EDU.BR ",
    });
    expect(traduzido).toEqual({
      matricula: Matricula.de("2026-0099"),
      nome: "João Pereira",
      email: Email.de("joao@alu.edu.br"),
      situacaoMatricula: "inativa",
      situacaoBruta: "CONCLUIDO",
      codigoCurso: "EC-01",
    });

    // E-mail inválido vindo da Secretaria não entra no domínio: volta como falha da integração
    const emailInvalido = (() => {
      try {
        traduzirAlunoDaSecretaria({
          ra: "2026-0098",
          nome_civil: "Rita Souza",
          sit_matricula: "MATRICULADO",
          cod_curso: "EC-01",
          email_institucional: "rita@localhost",
        });
      } catch (err) {
        return err as ProblemError;
      }
      throw new Error("Esperava um ProblemError");
    })();
    expect(emailInvalido.code).toBe("internal-error");
    expect(emailInvalido.detail).toBe(
      "A Secretaria Acadêmica devolveu um e-mail institucional inválido para a matrícula '2026-0098'.",
    );

    const secretaria = new InMemorySecretaria();
    const ana = await exigirAlunoComMatriculaAtiva(secretaria, Matricula.de("2026-0001"));
    expect(ana.situacaoMatricula).toBe("ativa");

    await expect(exigirAlunoComMatriculaAtiva(secretaria, Matricula.de("2026-0003"))).rejects.toMatchObject({
      code: "matricula-inativa",
    });
    await expect(exigirAlunoComMatriculaAtiva(secretaria, Matricula.de("2026-9999"))).rejects.toMatchObject({
      code: "not-found",
    });
  });

  test("[Conformista] Calendário consome dias_letivos diretamente e pula feriados/fins de semana", async () => {
    const client = new CalendarioConformistaClient({
      dias_letivos: gerarDiasLetivos(2026, 2026),
    });
    const calendario = await client.obterCalendario();
    expect(calendario.dias).not.toContain("2026-11-15");
    expect(calendario.calcularDataPrevista("2026-11-10")).toBe("2026-12-01");
  });
});
