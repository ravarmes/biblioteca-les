// Caso de uso circulacao.inserir-exemplar (spec 003 [5.1], ADR-0006; atende a fila de reserva: spec 006 [9.1], ADR-0032).
import type { InserirExemplarRequest, ExemplarDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { inserirExemplarNovo, type CirculacaoDeps, paraExemplarDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface InserirExemplarPreparado {
  readonly tituloObra: string;
}

export function criarInserirExemplarHandler(
  deps: CirculacaoDeps,
): UseCase<InserirExemplarRequest, ExemplarDto, InserirExemplarPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.inserir-exemplar",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input }) => {
      const obra = await deps.acervo.buscarObra(input.obraId);
      if (!obra) {
        throw new ProblemError("not-found", {
          detail: "Obra não encontrada no catálogo para vincular exemplar.",
        });
      }
      return { tituloObra: obra.titulo };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      // Todo exemplar novo atende a fila: com reserva aguardando nasce reservado para a mais antiga (RN-13).
      const { exemplar, reservaAtendida } = await inserirExemplarNovo(
        { repo: repositoryFor(trx), avisos: deps.avisos, afterCommit },
        { obraId: input.obraId, codigoDeBarras: input.codigoDeBarras, tituloObra: prepared.tituloObra },
        clock.nowIso(),
      );
      emit({
        action: "exemplar.cadastrado",
        resourceType: "exemplar",
        resourceId: exemplar.id,
        changes: {
          obraId: exemplar.obraId,
          codigoDeBarras: exemplar.codigoDeBarras.valor,
          situacao: exemplar.situacao,
          reservaAtendidaId: reservaAtendida?.id ?? null,
        },
      });
      return paraExemplarDto(exemplar, prepared.tituloObra);
    },
  };
}
