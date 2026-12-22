import { type PedidoDto, PedidoIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarCancelarPedidoHandler } from "./handler.ts";

export function registrarCancelarPedidoEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarCancelarPedidoHandler(deps);
  app.post("/api/v1/aquisicao/pedidos/:pedidoId/cancelar", async (c) => {
    const { pedidoId } = parseInput(PedidoIdParamsSchema, { pedidoId: c.req.param("pedidoId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const atualizado: PedidoDto = await mediator.send(
      handler,
      { pedidoId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(atualizado);
  });
}
