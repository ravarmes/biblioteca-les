import { type AnyDatabase, runInUnitOfWork } from "@biblioteca/core";
import { CONFIGURACAO_SCOPE } from "../dominio/tabela-de-multa-repository.ts";
import { criarAtualizarTabelaDeMultaHandler } from "../fatias/atualizar-tabela-de-multa/handler.ts";
import { criarConsultarTabelaDeMultaHandler } from "../fatias/consultar-tabela-de-multa/handler.ts";
import { kyselyTabelaDeMultaRepository } from "../infraestrutura/tabela-de-multa-repository.ts";

export interface TabelaDeMultaFacade {
  valorDiarioAtualCentavos(): Promise<number>;
}

export function criarTabelaDeMultaFacadeEmProcesso(db: AnyDatabase): TabelaDeMultaFacade {
  return {
    async valorDiarioAtualCentavos(): Promise<number> {
      const atual = await runInUnitOfWork(
        db,
        CONFIGURACAO_SCOPE,
        (trx) => kyselyTabelaDeMultaRepository(trx).obterAtual(),
        { readOnly: true },
      );
      return atual.valorDiarioCentavos;
    },
  };
}

export function criarConfiguracaoHandlersEmProcesso() {
  return {
    consultarTabelaDeMulta: criarConsultarTabelaDeMultaHandler(),
    atualizarTabelaDeMulta: criarAtualizarTabelaDeMultaHandler(),
  };
}
