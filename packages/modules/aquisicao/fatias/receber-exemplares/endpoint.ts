import { PedidoIdParamsSchema, ReceberExemplaresRequestSchema, type ReceberExemplaresResultadoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarReceberExemplaresHandler } from "./handler.ts";

export function registrarReceberExemplaresEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarReceberExemplaresHandler(deps);
  app.post("/api/v1/aquisicao/pedidos/:pedidoId/recebimentos", async (c) => {
    const { pedidoId } = parseInput(PedidoIdParamsSchema, { pedidoId: c.req.param("pedidoId") });
    const body = parseInput(ReceberExemplaresRequestSchema, await readJsonBody(c));
    const result: ReceberExemplaresResultadoDto = await mediator.send(
      handler,
      { pedidoId, ...body },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(result, 201);
  });
}
