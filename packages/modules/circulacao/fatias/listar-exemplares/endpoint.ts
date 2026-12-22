import { ListarExemplaresQuerySchema, type PaginaDeExemplaresDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarListarExemplaresHandler } from "./handler.ts";

export function registrarListarExemplaresEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarListarExemplaresHandler(deps);
  app.get("/api/v1/circulacao/exemplares", async (c) => {
    const query = parseInput(ListarExemplaresQuerySchema, c.req.query());
    const page: PaginaDeExemplaresDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(page);
  });
}
