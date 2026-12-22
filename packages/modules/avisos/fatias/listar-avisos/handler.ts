// Caso de uso avisos.listar-avisos (spec 004 [2.1], [2.2], ADR-0008).
import type { AvisoDto } from "@biblioteca/contract";
import type { PageResult, UseCase } from "@biblioteca/core";
import { AVISOS_SCOPE } from "../../dominio/aviso-ports.ts";
import { type AvisoRepositoryFactory, kyselyAvisoRepository } from "../../infraestrutura/aviso-adapters.ts";

export interface ListarAvisosInput {
  readonly matriculaAluno?: string;
  readonly limit: number;
  readonly cursor?: string;
}

export function criarListarAvisosHandler(
  repositoryFor: AvisoRepositoryFactory = kyselyAvisoRepository,
): UseCase<ListarAvisosInput, PageResult<AvisoDto>> {
  return {
    name: "avisos.listar-avisos",
    scope: AVISOS_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    authorize: (input, principal) => {
      if (principal.role === "bibliotecaria") return true;
      if (!principal.matriculaAluno) return false;
      return !input.matriculaAluno || input.matriculaAluno === principal.matriculaAluno;
    },
    handle: async ({ input, principal, trx }) => {
      const matriculaEfetiva =
        principal?.role === "aluno" ? (principal.matriculaAluno ?? undefined) : input.matriculaAluno;

      return repositoryFor(trx).listar({
        matriculaAluno: matriculaEfetiva,
        limit: input.limit,
        cursor: input.cursor,
      });
    },
  };
}
