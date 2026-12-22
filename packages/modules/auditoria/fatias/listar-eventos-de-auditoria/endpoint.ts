import { ListarEventosDeAuditoriaQuerySchema, type PaginaDeEventosDeAuditoriaDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import { criarListarEventosDeAuditoriaHandler } from "./handler.ts";

export function registrarListarEventosDeAuditoriaEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarListarEventosDeAuditoriaHandler(),
): void {
  app.get("/api/v1/eventos-de-auditoria", async (c) => {
    const query = parseInput(ListarEventosDeAuditoriaQuerySchema, c.req.query());
    const page: PaginaDeEventosDeAuditoriaDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(page);
  });
}
