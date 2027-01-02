import { type DisponibilidadeDaObraDto, ObraIdParamsSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarVisualizarDisponibilidadeDaObraHandler } from "./handler.ts";

export function registrarVisualizarDisponibilidadeDaObraEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarVisualizarDisponibilidadeDaObraHandler(deps);
  app.get("/api/v1/circulacao/obras/:obraId/disponibilidade", async (c) => {
    const { obraId } = parseInput(ObraIdParamsSchema, { obraId: c.req.param("obraId") });
    const disponibilidade: DisponibilidadeDaObraDto = await mediator.send(
      handler,
      { obraId },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(disponibilidade);
  });
}
