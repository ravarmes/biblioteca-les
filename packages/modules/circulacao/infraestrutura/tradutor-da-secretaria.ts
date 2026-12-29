// Camada Anticorrupção (ACL) da Secretaria Acadêmica externa (ADR-0006, ADR-0023, spec 003).
import { ProblemError } from "@biblioteca/core";
import { Email, Matricula } from "../dominio/objetos-de-valor.ts";
import type { AlunoDaSecretaria, SecretariaPort } from "../dominio/ports.ts";

/** Formato bruto vindo do sistema legado da Secretaria Acadêmica (não vaza para o domínio). */
export interface RegistroBrutoDaSecretaria {
  readonly ra: string;
  readonly nome_civil: string;
  readonly sit_matricula: "MATRICULADO" | "TRANCADO" | "CANCELADO" | "CONCLUIDO" | string;
  readonly cod_curso: string;
  readonly email_institucional: string;
}

export function traduzirAlunoDaSecretaria(bruto: RegistroBrutoDaSecretaria): AlunoDaSecretaria {
  const situacaoNormalizada = bruto.sit_matricula.trim().toUpperCase();
  return {
    matricula: Matricula.de(bruto.ra),
    nome: bruto.nome_civil.trim(),
    email: traduzirEmail(bruto),
    situacaoMatricula: situacaoNormalizada === "MATRICULADO" ? "ativa" : "inativa",
    situacaoBruta: situacaoNormalizada,
    codigoCurso: bruto.cod_curso.trim(),
  };
}

/**
 * A Secretaria não padroniza maiúsculas no e-mail institucional: a tradução o grava todo em minúsculas, e o Email do
 * domínio confere o formato. E-mail inválido é defeito do sistema de fora, não do pedido: não entra no domínio e
 * volta como falha da integração, e não como erro de validação de um campo que o pedido nem tem.
 */
function traduzirEmail(bruto: RegistroBrutoDaSecretaria): Email {
  try {
    return Email.de(bruto.email_institucional.toLowerCase());
  } catch {
    throw new ProblemError("internal-error", {
      detail: `A Secretaria Acadêmica devolveu um e-mail institucional inválido para a matrícula '${bruto.ra.trim()}'.`,
    });
  }
}

export async function exigirAlunoComMatriculaAtiva(
  secretaria: SecretariaPort,
  matricula: Matricula,
): Promise<AlunoDaSecretaria> {
  const aluno = await secretaria.buscarPorMatricula(matricula);
  if (!aluno) {
    throw new ProblemError("not-found", {
      detail: `Matrícula '${matricula.valor}' não encontrada na Secretaria Acadêmica.`,
    });
  }
  if (aluno.situacaoMatricula !== "ativa") {
    throw new ProblemError("matricula-inativa", {
      detail: `Matrícula '${matricula.valor}' (${aluno.nome}) está com situação '${aluno.situacaoBruta}' na Secretaria.`,
    });
  }
  return aluno;
}

export const REGISTROS_PADRAO_DA_SECRETARIA: readonly RegistroBrutoDaSecretaria[] = [
  {
    ra: "2026-0001",
    nome_civil: "Ana Beatriz Silva",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "ana@alu.edu.br",
  },
  {
    ra: "2026-0002",
    nome_civil: "Bruno Costa Oliveira",
    sit_matricula: "MATRICULADO",
    cod_curso: "SI-02",
    email_institucional: "bruno@alu.edu.br",
  },
  {
    ra: "2026-0003",
    nome_civil: "Carla Mendes Souza",
    sit_matricula: "TRANCADO",
    cod_curso: "ES-03",
    email_institucional: "carla@alu.edu.br",
  },
  {
    ra: "2025-0107",
    nome_civil: "Daniela Rocha Lima",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "daniela@alu.edu.br",
  },
];

export class InMemorySecretaria implements SecretariaPort {
  readonly #registros = new Map<string, RegistroBrutoDaSecretaria>();

  constructor(registrosIniciais: readonly RegistroBrutoDaSecretaria[] = REGISTROS_PADRAO_DA_SECRETARIA) {
    for (const registro of registrosIniciais) {
      this.definirRegistroBruto(registro);
    }
  }

  definirRegistroBruto(bruto: RegistroBrutoDaSecretaria): void {
    this.#registros.set(Matricula.de(bruto.ra).valor, bruto);
  }

  async buscarPorMatricula(matricula: Matricula): Promise<AlunoDaSecretaria | null> {
    const bruto = this.#registros.get(matricula.valor);
    return bruto ? traduzirAlunoDaSecretaria(bruto) : null;
  }
}
