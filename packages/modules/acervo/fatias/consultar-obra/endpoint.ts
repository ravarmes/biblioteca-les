import { type ObraDto, ObraIdParamsSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import { criarConsultarObraHandler } from "./handler.ts";
import { paraObraDto } from "../compartilhado.ts";

export function registrarConsultarObraEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarConsultarObraHandler(),
): void {
  app.get("/api/v1/acervo/obras/:obraId", async (c) => {
    const { obraId } = parseInput(ObraIdParamsSchema, c.req.param());
    const encontrado = await mediator.send(
      handler,
      { obraId },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    const obra: ObraDto = paraObraDto(encontrado);
    return c.json(obra);
  });
}
