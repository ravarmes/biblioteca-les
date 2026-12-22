// Caso de uso circulacao.cadastrar-exemplar (spec 003 [5.1], ADR-0006; atende a fila de reserva: spec 006 [9.1], ADR-0032).
import type { CadastrarExemplarRequest, ExemplarDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { cadastrarExemplarNovo, type CirculacaoDeps, paraExemplarDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface CadastrarExemplarPreparado {
  readonly tituloObra: string;
}

export function criarCadastrarExemplarHandler(
  deps: CirculacaoDeps,
): UseCase<CadastrarExemplarRequest, ExemplarDto, CadastrarExemplarPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.cadastrar-exemplar",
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
      const { exemplar, reservaAtendida } = await cadastrarExemplarNovo(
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
