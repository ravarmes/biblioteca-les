import type { UseCase } from "@biblioteca/core";
import type { TabelaDeMultaProps } from "../../dominio/tabela-de-multa.ts";
import { CONFIGURACAO_SCOPE } from "../../dominio/tabela-de-multa-repository.ts";
import { kyselyTabelaDeMultaRepository, type TabelaDeMultaRepositoryFactory } from "../../infraestrutura/tabela-de-multa-repository.ts";

export function criarConsultarTabelaDeMultaHandler(
  repositoryFor: TabelaDeMultaRepositoryFactory = kyselyTabelaDeMultaRepository,
): UseCase<Record<string, never>, TabelaDeMultaProps> {
  return {
    name: "configuracao.consultar-tabela-de-multa",
    scope: CONFIGURACAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    handle: async ({ trx }) => repositoryFor(trx).obterAtual(),
  };
}
