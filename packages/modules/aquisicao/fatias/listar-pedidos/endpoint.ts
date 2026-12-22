import { ListarPedidosQuerySchema, type PaginaDePedidosDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarListarPedidosHandler } from "./handler.ts";

export function registrarListarPedidosEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarListarPedidosHandler(deps);
  app.get("/api/v1/aquisicao/pedidos", async (c) => {
    const query = parseInput(ListarPedidosQuerySchema, c.req.query());
    const page: PaginaDePedidosDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(page);
  });
}
