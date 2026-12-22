import { ListarAvisosQuerySchema, type PaginaDeAvisosDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import { criarListarAvisosHandler } from "./handler.ts";

export function registrarListarAvisosEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarListarAvisosHandler(),
): void {
  app.get("/api/v1/avisos", async (c) => {
    const query = parseInput(ListarAvisosQuerySchema, c.req.query());
    const page: PaginaDeAvisosDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(page);
  });
}
