// Caso de uso aquisicao.incluir-pedido (spec 006 História 1 [1.1]-[1.5], RN-09).
import type { IncluirPedidoRequest, PedidoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Pedido } from "../../dominio/pedido.ts";
import { AQUISICAO_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import { type AquisicaoDeps, carregarTitulosDasObras, paraPedidoDto, resolveClock, resolveRepoFactory, type TitulosDasObras } from "../compartilhado.ts";

export function criarIncluirPedidoHandler(
  deps: AquisicaoDeps,
): UseCase<IncluirPedidoRequest, PedidoDto, TitulosDasObras> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "aquisicao.incluir-pedido",
    scope: AQUISICAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    // Toda obra do pedido já precisa estar catalogada (RN-09); a conferência é uma chamada ao Acervo, fora da transação.
    prepare: async ({ input }) => {
      const titulos = await carregarTitulosDasObras(
        deps,
        input.itens.map((item) => item.obraId),
      );
      const semObra = input.itens.find((item) => !titulos.has(item.obraId));
      if (semObra) {
        throw new ProblemError("not-found", { detail: `Obra '${semObra.obraId}' não encontrada no catálogo.` });
      }
      return titulos;
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const pedido = Pedido.abrir(input, clock.nowIso());
      await repositoryFor(trx).inserir(pedido);
      emit({
        action: "pedido.aberto",
        resourceType: "pedido",
        resourceId: pedido.props.id,
        changes: { situacao: pedido.props.situacao, quantidadeItens: pedido.props.itens.length, totalCentavos: pedido.total.centavos },
      });
      return paraPedidoDto(pedido, prepared);
    },
  };
}
