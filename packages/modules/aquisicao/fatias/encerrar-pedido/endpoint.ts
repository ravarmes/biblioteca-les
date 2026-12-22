import { type PedidoDto, PedidoIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarEncerrarPedidoHandler } from "./handler.ts";

export function registrarEncerrarPedidoEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarEncerrarPedidoHandler(deps);
  app.post("/api/v1/aquisicao/pedidos/:pedidoId/encerrar", async (c) => {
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
