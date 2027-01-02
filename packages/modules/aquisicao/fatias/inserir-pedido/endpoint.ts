import { InserirPedidoRequestSchema, type PedidoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarInserirPedidoHandler } from "./handler.ts";

export function registrarInserirPedidoEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarInserirPedidoHandler(deps);
  app.post("/api/v1/aquisicao/pedidos", async (c) => {
    const body = parseInput(InserirPedidoRequestSchema, await readJsonBody(c));
    const criado: PedidoDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(criado, 201, { Location: `/api/v1/aquisicao/pedidos/${criado.id}` });
  });
}
