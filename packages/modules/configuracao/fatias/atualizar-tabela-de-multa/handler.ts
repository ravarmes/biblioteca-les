import type { UseCase } from "@biblioteca/core";
import { TABELA_DE_MULTA_PADRAO_ID, TabelaDeMulta, type TabelaDeMultaProps } from "../../dominio/tabela-de-multa.ts";
import { CONFIGURACAO_SCOPE } from "../../dominio/tabela-de-multa-repository.ts";
import { kyselyTabelaDeMultaRepository, type TabelaDeMultaRepositoryFactory } from "../../infraestrutura/tabela-de-multa-repository.ts";

export interface AtualizarTabelaDeMultaCommand {
  readonly valorDiarioCentavos: number;
  readonly versao: number;
}

export function criarAtualizarTabelaDeMultaHandler(
  repositoryFor: TabelaDeMultaRepositoryFactory = kyselyTabelaDeMultaRepository,
): UseCase<AtualizarTabelaDeMultaCommand, TabelaDeMultaProps> {
  return {
    name: "configuracao.atualizar-tabela-de-multa",
    scope: CONFIGURACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx, emit }) => {
      const repo = repositoryFor(trx);
      const atual = await repo.obterAtual();
      const { tabelaDeMulta, mudou, antes, depois } = TabelaDeMulta.reconstituir(atual).atualizarValorDiario(
        input.valorDiarioCentavos,
        input.versao,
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
