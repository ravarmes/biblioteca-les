import { type ReservaDto, ReservarObraRequestSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarReservarObraHandler } from "./handler.ts";

export function registrarReservarObraEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarReservarObraHandler(deps);
  app.post("/api/v1/circulacao/reservas", async (c) => {
    const body = parseInput(ReservarObraRequestSchema, await readJsonBody(c));
    const reserva: ReservaDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(reserva, 201, { Location: `/api/v1/circulacao/reservas/${reserva.id}` });
  });
}
