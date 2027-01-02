// Caso de uso circulacao.visualizar-tabela-de-multa (spec 003 História 7 [7.1]).
import type { UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import type { TabelaDeMultaProps } from "../../dominio/tabela-de-multa.ts";
import { type CirculacaoDeps, resolveTabelaDeMultaRepoFactory } from "../compartilhado.ts";

export function criarVisualizarTabelaDeMultaHandler(
  deps: CirculacaoDeps,
): UseCase<Record<string, never>, TabelaDeMultaProps> {
  const repositoryFor = resolveTabelaDeMultaRepoFactory(deps);

  return {
    name: "circulacao.visualizar-tabela-de-multa",
    scope: CIRCULACAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    handle: async ({ trx }) => repositoryFor(trx).obterAtual(),
  };
}
