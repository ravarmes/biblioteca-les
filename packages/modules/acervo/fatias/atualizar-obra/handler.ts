// Caso de uso acervo.atualizar-obra (spec 002 [1.5]).
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Obra, type ObraProps } from "../../dominio/obra.ts";
import { ACERVO_SCOPE } from "../../dominio/obra-repository.ts";
import { kyselyObraRepository, type ObraRepositoryFactory } from "../../infraestrutura/kysely-obra-repository.ts";

export interface AtualizarObraCommand {
  readonly obraId: string;
  readonly versao: number;
  readonly titulo?: string;
  readonly autores?: readonly string[];
  readonly assunto?: string;
  readonly isbn?: string | null;
}

export function criarAtualizarObraHandler(
  repositoryFor: ObraRepositoryFactory = kyselyObraRepository,
): UseCase<AtualizarObraCommand, ObraProps> {
  return {
    name: "acervo.atualizar-obra",
    scope: ACERVO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx, emit }) => {
      const repo = repositoryFor(trx);
      const atual = await repo.buscarPorId(input.obraId);
      if (!atual) {
        throw new ProblemError("not-found", { detail: "Obra não encontrada." });
      }
      const { obra, mudou, mudancas } = Obra.reconstituir(atual).editar(
        {
          titulo: input.titulo,
          autores: input.autores,
          assunto: input.assunto,
          isbn: input.isbn,
        },
        input.versao,
      );
      if (!mudou) {
        return atual;
      }
      const salvo = await repo.atualizarComVersao(obra.props, input.versao);
      emit({
        action: "obra.atualizada",
        resourceType: "obra",
        resourceId: salvo.id,
        changes: mudancas,
      });
      return salvo;
    },
  };
}
