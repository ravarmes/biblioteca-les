import { AlterarObraRequestSchema, type ObraDto, ObraIdParamsSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import { criarAlterarObraHandler } from "./handler.ts";
import { paraObraDto } from "../compartilhado.ts";

export function registrarAlterarObraEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarAlterarObraHandler(),
): void {
  app.patch("/api/v1/acervo/obras/:obraId", async (c) => {
    const { obraId } = parseInput(ObraIdParamsSchema, c.req.param());
    const body = parseInput(AlterarObraRequestSchema, await readJsonBody(c));
    const salvo = await mediator.send(
      handler,
      { obraId, ...body },
      {
        principal: principalOf(c),
        requestId: c.get("requestId"),
      },
    );
    const atualizado: ObraDto = paraObraDto(salvo);
    return c.json(atualizado);
  });
}
