import { type ExpirarReservaResultadoDto, ReservaIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarExpirarReservaHandler } from "./handler.ts";

export function registrarExpirarReservaEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarExpirarReservaHandler(deps);
  app.post("/api/v1/circulacao/reservas/:reservaId/expirar", async (c) => {
    const { reservaId } = parseInput(ReservaIdParamsSchema, { reservaId: c.req.param("reservaId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const result: ExpirarReservaResultadoDto = await mediator.send(
      handler,
      { reservaId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(result);
  });
}
