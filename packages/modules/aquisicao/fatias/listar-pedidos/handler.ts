// Caso de uso aquisicao.listar-pedidos (spec 006 [7.1], ADR-0020). Molde: circulacao.listar-exemplares.
import type { PaginaDePedidosDto } from "@biblioteca/contract";
import type { PageResult, UseCase } from "@biblioteca/core";
import type { Pedido } from "../../dominio/pedido.ts";
import type { FiltroDePedidos } from "../../dominio/ports.ts";
import { AQUISICAO_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import { type AquisicaoDeps, carregarTitulosDasObras, paraPedidoDto, resolveRepoFactory, type TitulosDasObras } from "../compartilhado.ts";

export interface ListarPedidosPreparado {
  readonly page: PageResult<Pedido>;
  readonly titulos: TitulosDasObras;
}

export function criarListarPedidosHandler(
  deps: AquisicaoDeps,
): UseCase<FiltroDePedidos, PaginaDePedidosDto, ListarPedidosPreparado> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "aquisicao.listar-pedidos",
    scope: AQUISICAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria"],
    // A página e os títulos são lidos no prepare, um depois do outro: a fachada do Acervo abre a própria transação.
    prepare: async ({ input, read }) => {
      const page = await read(AQUISICAO_SCOPE, (trx) => repositoryFor(trx).listar(input));
      const titulos = await carregarTitulosDasObras(
        deps,
        page.items.flatMap((pedido) => pedido.props.itens.map((item) => item.props.obraId)),
      );
      return { page, titulos };
    },
    handle: async ({ prepared }) => ({
      items: prepared.page.items.map((pedido) => paraPedidoDto(pedido, prepared.titulos)),
      nextCursor: prepared.page.nextCursor,
    }),
  };
}
