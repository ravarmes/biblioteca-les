// Caso de uso circulacao.dar-baixa-em-exemplar (spec 003 [5.2]).
import type { ExemplarDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Exemplar } from "../../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { type CirculacaoDeps, paraExemplarDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface DarBaixaEmExemplarCommand {
  readonly exemplarId: string;
  readonly versao: number;
}

export interface DarBaixaEmExemplarPreparado {
  readonly tituloObra: string;
}

export function criarDarBaixaEmExemplarHandler(
  deps: CirculacaoDeps,
): UseCase<DarBaixaEmExemplarCommand, ExemplarDto, DarBaixaEmExemplarPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.dar-baixa-em-exemplar",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const existente = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarExemplarPorId(input.exemplarId));
      if (!existente) {
        throw new ProblemError("not-found", { detail: "Exemplar não encontrado." });
      }
      const obra = await deps.acervo.buscarObra(existente.obraId);
      return { tituloObra: obra?.titulo ?? "Obra não identificada" };
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const atual = await repo.buscarExemplarPorId(input.exemplarId);
      if (!atual) {
        throw new ProblemError("not-found", { detail: "Exemplar não encontrado." });
      }
      const baixado = Exemplar.reconstituir(atual).darBaixa(input.versao, clock.nowIso());
      const salvo = await repo.atualizarExemplarComVersao(baixado.props, input.versao);
      emit({
        action: "exemplar.baixado",
        resourceType: "exemplar",
        resourceId: salvo.id,
        changes: {
          codigoDeBarras: salvo.codigoDeBarras.valor,
          situacao: { antes: atual.situacao, depois: salvo.situacao },
        },
      });
      return paraExemplarDto(salvo, prepared.tituloObra);
    },
  };
}
