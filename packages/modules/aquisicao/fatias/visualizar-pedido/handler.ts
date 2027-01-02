// Caso de uso aquisicao.visualizar-pedido (spec 006 [7.2]): o pedido com itens, títulos e recebimentos.
import type { PedidoDto } from "@biblioteca/contract";
import type { UseCase } from "@biblioteca/core";
import type { Pedido } from "../../dominio/pedido.ts";
import { AQUISICAO_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import { type AquisicaoDeps, carregarTitulosDasObras, lerPedido, paraPedidoDto, type TitulosDasObras } from "../compartilhado.ts";

export interface VisualizarPedidoPreparado {
  readonly pedido: Pedido;
  readonly titulos: TitulosDasObras;
}

export function criarVisualizarPedidoHandler(
  deps: AquisicaoDeps,
): UseCase<{ readonly pedidoId: string }, PedidoDto, VisualizarPedidoPreparado> {
  return {
    name: "aquisicao.visualizar-pedido",
    scope: AQUISICAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const pedido = await lerPedido(deps, read, input.pedidoId);
      const titulos = await carregarTitulosDasObras(
        deps,
        pedido.props.itens.map((item) => item.props.obraId),
      );
      return { pedido, titulos };
    },
    handle: async ({ prepared }) => paraPedidoDto(prepared.pedido, prepared.titulos),
  };
}
