import { AbrirPedidoRequestSchema, type PedidoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarAbrirPedidoHandler } from "./handler.ts";

export function registrarAbrirPedidoEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarAbrirPedidoHandler(deps);
  app.post("/api/v1/aquisicao/pedidos", async (c) => {
    const body = parseInput(AbrirPedidoRequestSchema, await readJsonBody(c));
    const criado: PedidoDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(criado, 201, { Location: `/api/v1/aquisicao/pedidos/${criado.id}` });
  });
}
