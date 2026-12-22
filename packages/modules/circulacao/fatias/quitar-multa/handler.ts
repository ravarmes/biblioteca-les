// Caso de uso circulacao.quitar-multa (spec 003 História 5 [5.3], RN-03).
import type { MultaDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Multa } from "../../dominio/multa.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { type CirculacaoDeps, paraMultaDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface QuitarMultaCommand {
  readonly multaId: string;
  readonly versao: number;
}

export function criarQuitarMultaHandler(deps: CirculacaoDeps): UseCase<QuitarMultaCommand, MultaDto> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.quitar-multa",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx, emit }) => {
      const repo = repositoryFor(trx);
      const atual = await repo.buscarMultaPorId(input.multaId);
      if (!atual) {
        throw new ProblemError("not-found", { detail: "Multa não encontrada." });
      }
      const quitada = Multa.reconstituir(atual).quitar(input.versao, clock.nowIso());
      const salvo = await repo.atualizarMultaComVersao(quitada.props, input.versao);

      emit({
        action: "multa.quitada",
        resourceType: "multa",
        resourceId: salvo.id,
        changes: {
          valorCentavos: salvo.valor.centavos,
          situacao: { antes: atual.situacao, depois: salvo.situacao },
        },
      });

      return paraMultaDto(salvo);
    },
  };
}
