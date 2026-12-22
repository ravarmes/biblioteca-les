// Caso de uso acervo.consultar-obra (spec 002 [2.4]).
import { ProblemError, type UseCase } from "@biblioteca/core";
import type { ObraProps } from "../../dominio/obra.ts";
import { ACERVO_SCOPE } from "../../dominio/obra-repository.ts";
import { kyselyObraRepository, type ObraRepositoryFactory } from "../../infraestrutura/kysely-obra-repository.ts";

export interface ConsultarObraQuery {
  readonly obraId: string;
}

export function criarConsultarObraHandler(
  repositoryFor: ObraRepositoryFactory = kyselyObraRepository,
): UseCase<ConsultarObraQuery, ObraProps> {
  return {
    name: "acervo.consultar-obra",
    scope: ACERVO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    handle: async ({ input, trx }) => {
      const encontrado = await repositoryFor(trx).buscarPorId(input.obraId);
      if (!encontrado) {
        throw new ProblemError("not-found", { detail: "Obra não encontrada no catálogo." });
      }
      return encontrado;
    },
  };
}
