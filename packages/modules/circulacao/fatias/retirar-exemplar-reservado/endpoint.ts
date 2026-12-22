import { ReservaIdParamsSchema, type RetirarExemplarReservadoResultadoDto, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarRetirarExemplarReservadoHandler } from "./handler.ts";

export function registrarRetirarExemplarReservadoEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  deps: CirculacaoDeps,
): void {
  const handler = criarRetirarExemplarReservadoHandler(deps);
  app.post("/api/v1/circulacao/reservas/:reservaId/retirar", async (c) => {
    const { reservaId } = parseInput(ReservaIdParamsSchema, { reservaId: c.req.param("reservaId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const result: RetirarExemplarReservadoResultadoDto = await mediator.send(
      handler,
      { reservaId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(result);
  });
}
