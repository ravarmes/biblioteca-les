// Caso de uso acervo.catalogar-obra (spec 002 [1.1]-[1.4]).
import type { UseCase } from "@biblioteca/core";
import { Obra, type ObraProps } from "../../dominio/obra.ts";
import { ACERVO_SCOPE } from "../../dominio/obra-repository.ts";
import { kyselyObraRepository, type ObraRepositoryFactory } from "../../infraestrutura/kysely-obra-repository.ts";

export interface CatalogarObraCommand {
  readonly titulo: string;
  readonly autores: readonly string[];
  readonly assunto: string;
  readonly isbn?: string | null;
}

export function criarCatalogarObraHandler(
  repositoryFor: ObraRepositoryFactory = kyselyObraRepository,
): UseCase<CatalogarObraCommand, ObraProps> {
  return {
    name: "acervo.catalogar-obra",
    scope: ACERVO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx, emit }) => {
      const obra = Obra.catalogar(input);
      const salvo = await repositoryFor(trx).inserir(obra.props);
      emit({
        action: "obra.catalogada",
        resourceType: "obra",
        resourceId: salvo.id,
        changes: {
          titulo: salvo.titulo.valor,
          autores: salvo.autores,
          assunto: salvo.assunto,
          isbn: salvo.isbn?.valor ?? null,
        },
      });
      return salvo;
    },
  };
}
