// Caso de uso acervo.buscar-obras (spec 002 [2.1]-[2.3], [2.5], ADR-0005).
import type { PageResult, UseCase } from "@biblioteca/core";
import type { ObraProps } from "../../dominio/obra.ts";
import { ACERVO_SCOPE, type FiltroDeObras } from "../../dominio/obra-repository.ts";
import { kyselyObraRepository, type ObraRepositoryFactory } from "../../infraestrutura/kysely-obra-repository.ts";

export function criarBuscarObrasHandler(
  repositoryFor: ObraRepositoryFactory = kyselyObraRepository,
): UseCase<FiltroDeObras, PageResult<ObraProps>> {
  return {
    name: "acervo.buscar-obras",
    scope: ACERVO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    handle: async ({ input, trx }) => repositoryFor(trx).buscar(input),
  };
}
