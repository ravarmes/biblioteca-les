import { type CancelarReservaResultadoDto, ReservaIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarCancelarReservaHandler } from "./handler.ts";

export function registrarCancelarReservaEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarCancelarReservaHandler(deps);
  app.post("/api/v1/circulacao/reservas/:reservaId/cancelar", async (c) => {
    const { reservaId } = parseInput(ReservaIdParamsSchema, { reservaId: c.req.param("reservaId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const result: CancelarReservaResultadoDto = await mediator.send(
      handler,
      { reservaId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(result);
  });
}
