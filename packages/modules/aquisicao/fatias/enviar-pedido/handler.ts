// Caso de uso aquisicao.enviar-pedido (spec 006 [2.1], RN-10).
import type { PedidoDto } from "@biblioteca/contract";
import type { UseCase } from "@biblioteca/core";
import { AQUISICAO_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import {
  type AcaoDoPedidoInput,
  type AquisicaoDeps,
  exigirPedido,
  paraPedidoDto,
  prepararTitulosDasObras,
  resolveClock,
  resolveRepoFactory,
  type TitulosDasObras,
} from "../compartilhado.ts";

export function criarEnviarPedidoHandler(
  deps: AquisicaoDeps,
): UseCase<AcaoDoPedidoInput, PedidoDto, TitulosDasObras> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "aquisicao.enviar-pedido",
    scope: AQUISICAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: ({ input, read }) => prepararTitulosDasObras(deps, read, input.pedidoId),
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const pedido = await exigirPedido(repo, input.pedidoId);
      const proximo = pedido.enviar(input.versao, clock.nowIso());
      await repo.salvar(proximo, input.versao);
      emit({
        action: "pedido.enviado",
        resourceType: "pedido",
        resourceId: proximo.props.id,
        changes: { situacao: proximo.props.situacao, versao: proximo.props.versao },
      });
      return paraPedidoDto(proximo, prepared);
    },
  };
}
