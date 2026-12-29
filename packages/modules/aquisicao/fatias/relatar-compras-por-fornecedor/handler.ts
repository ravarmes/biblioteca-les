// Caso de uso aquisicao.relatar-compras-por-fornecedor (spec 006 História 10, ADR-0036).
import type { RelatorioDeComprasPorFornecedorDto } from "@biblioteca/contract";
import { sumColumn, type UseCase } from "@biblioteca/core";
import type { FiltroDeComprasPorFornecedor } from "../../dominio/ports.ts";
import { AQUISICAO_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import { type AquisicaoDeps, resolveRepoFactory } from "../compartilhado.ts";

export function criarRelatarComprasPorFornecedorHandler(
  deps: AquisicaoDeps,
): UseCase<FiltroDeComprasPorFornecedor, RelatorioDeComprasPorFornecedorDto> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "aquisicao.relatar-compras-por-fornecedor",
    scope: AQUISICAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx }) => {
      const compras = await repositoryFor(trx).somarComprasPorFornecedor(input);
      const linhas = compras.sort(
        (a, b) =>
          b.valorEncomendadoCentavos - a.valorEncomendadoCentavos || a.nomeFornecedor.localeCompare(b.nomeFornecedor, "pt-BR"),
      );
      return {
        dataInicio: input.dataInicio,
        dataTermino: input.dataTermino,
        situacao: input.situacao ?? null,
        linhas,
        totais: {
          pedidos: sumColumn(linhas, "pedidos"),
          exemplaresEncomendados: sumColumn(linhas, "exemplaresEncomendados"),
          exemplaresRecebidos: sumColumn(linhas, "exemplaresRecebidos"),
          valorEncomendadoCentavos: sumColumn(linhas, "valorEncomendadoCentavos"),
          valorRecebidoCentavos: sumColumn(linhas, "valorRecebidoCentavos"),
        },
      };
    },
  };
}
