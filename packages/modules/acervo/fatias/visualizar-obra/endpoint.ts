import { type ObraDto, ObraIdParamsSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import { criarVisualizarObraHandler } from "./handler.ts";
import { paraObraDto } from "../compartilhado.ts";

export function registrarVisualizarObraEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  handler = criarVisualizarObraHandler(),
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
