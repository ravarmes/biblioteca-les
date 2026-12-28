// Caso de uso circulacao.atualizar-tabela-de-multa (spec 003 História 7 [7.2]-[7.4], ADR-0007, ADR-0035).
import type { UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { TABELA_DE_MULTA_PADRAO_ID, TabelaDeMulta, type TabelaDeMultaProps } from "../../dominio/tabela-de-multa.ts";
import { type CirculacaoDeps, resolveClock, resolveTabelaDeMultaRepoFactory } from "../compartilhado.ts";

export interface AtualizarTabelaDeMultaCommand {
  readonly valorDiarioCentavos: number;
  readonly versao: number;
}

export function criarAtualizarTabelaDeMultaHandler(
  deps: CirculacaoDeps,
): UseCase<AtualizarTabelaDeMultaCommand, TabelaDeMultaProps> {
  const repositoryFor = resolveTabelaDeMultaRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.atualizar-tabela-de-multa",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx, emit }) => {
      const repo = repositoryFor(trx);
      const atual = await repo.obterAtual();
      const { tabelaDeMulta, mudou, antes, depois } = TabelaDeMulta.reconstituir(atual).atualizarValorDiario(
        input.valorDiarioCentavos,
        input.versao,
        clock.nowIso(),
      );
      if (!mudou) return atual;
      const salvo = await repo.atualizarComVersao(tabelaDeMulta.props, input.versao);
      emit({
        action: "tabela_de_multa.atualizada",
        resourceType: "tabela_de_multa",
        resourceId: TABELA_DE_MULTA_PADRAO_ID,
        changes: { valorDiarioCentavos: { antes, depois } },
      });
      return salvo;
    },
  };
}
