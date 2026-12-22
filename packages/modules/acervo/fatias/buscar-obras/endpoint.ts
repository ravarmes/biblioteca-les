import { BuscarObrasQuerySchema, type PaginaDeObrasDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import { paraObraDto } from "../compartilhado.ts";
import { criarBuscarObrasHandler } from "./handler.ts";

export function registrarBuscarObrasEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarBuscarObrasHandler(),
): void {
  app.get("/api/v1/acervo/obras", async (c) => {
    const query = parseInput(BuscarObrasQuerySchema, c.req.query());
    const rawPage = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    const page: PaginaDeObrasDto = {
      items: rawPage.items.map(paraObraDto),
      nextCursor: rawPage.nextCursor,
    };
    return c.json(page);
  });
}
