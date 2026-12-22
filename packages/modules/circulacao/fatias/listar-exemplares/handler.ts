// Caso de uso circulacao.listar-exemplares.
import type { ExemplarDto } from "@biblioteca/contract";
import type { PageResult, UseCase } from "@biblioteca/core";
import type { ExemplarProps } from "../../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE, type FiltroDeExemplares } from "../../dominio/ports.ts";
import { type CirculacaoDeps, paraExemplarDto, resolveRepoFactory } from "../compartilhado.ts";

export interface ListarExemplaresPreparado {
  readonly page: PageResult<ExemplarProps>;
  readonly titulos: ReadonlyMap<string, string>;
}

export function criarListarExemplaresHandler(
  deps: CirculacaoDeps,
): UseCase<FiltroDeExemplares, PageResult<ExemplarDto>, ListarExemplaresPreparado> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "circulacao.listar-exemplares",
    scope: CIRCULACAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    prepare: async ({ input, read }) => {
      const page = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).listarExemplares(input));
      const obras = await deps.acervo.buscarObrasPorIds(page.items.map((exemplar) => exemplar.obraId));
      const titulos = new Map<string, string>();
      for (const [id, resumo] of obras) {
        titulos.set(id, resumo.titulo);
      }
      return { page, titulos };
    },
    handle: async ({ prepared }) => ({
      items: prepared.page.items.map((exemplar) => paraExemplarDto(exemplar, prepared.titulos.get(exemplar.obraId) ?? "Obra não identificada")),
      nextCursor: prepared.page.nextCursor,
    }),
  };
}
