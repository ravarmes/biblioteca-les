import { type ReservaDto, IncluirReservaRequestSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarIncluirReservaHandler } from "./handler.ts";

export function registrarIncluirReservaEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarIncluirReservaHandler(deps);
  app.post("/api/v1/circulacao/reservas", async (c) => {
    const body = parseInput(IncluirReservaRequestSchema, await readJsonBody(c));
    const reserva: ReservaDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(reserva, 201, { Location: `/api/v1/circulacao/reservas/${reserva.id}` });
  });
}
