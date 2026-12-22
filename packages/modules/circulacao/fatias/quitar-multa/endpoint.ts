import { type MultaDto, MultaIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarQuitarMultaHandler } from "./handler.ts";

export function registrarQuitarMultaEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarQuitarMultaHandler(deps);
  app.post("/api/v1/circulacao/multas/:multaId/quitar", async (c) => {
    const { multaId } = parseInput(MultaIdParamsSchema, { multaId: c.req.param("multaId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const multa: MultaDto = await mediator.send(
      handler,
      { multaId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(multa);
  });
}
