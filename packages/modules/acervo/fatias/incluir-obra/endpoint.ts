import { IncluirObraRequestSchema, type ObraDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import { criarIncluirObraHandler } from "./handler.ts";
import { paraObraDto } from "../compartilhado.ts";

export function registrarIncluirObraEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarIncluirObraHandler(),
): void {
  app.post("/api/v1/acervo/obras", async (c) => {
    const body = parseInput(IncluirObraRequestSchema, await readJsonBody(c));
    const salvo = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    const criado: ObraDto = paraObraDto(salvo);
    return c.json(criado, 201, {
      Location: `/api/v1/acervo/obras/${criado.id}`,
    });
  });
}
