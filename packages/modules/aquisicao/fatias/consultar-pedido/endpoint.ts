import { type PedidoDto, PedidoIdParamsSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarConsultarPedidoHandler } from "./handler.ts";

export function registrarConsultarPedidoEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarConsultarPedidoHandler(deps);
  app.get("/api/v1/aquisicao/pedidos/:pedidoId", async (c) => {
    const { pedidoId } = parseInput(PedidoIdParamsSchema, { pedidoId: c.req.param("pedidoId") });
    const pedido: PedidoDto = await mediator.send(handler, { pedidoId }, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(pedido);
  });
}
