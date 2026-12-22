import { DevolverExemplarRequestSchema, type DevolverExemplarResultadoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarDevolverExemplarHandler } from "./handler.ts";

export function registrarDevolverExemplarEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarDevolverExemplarHandler(deps);
  app.post("/api/v1/circulacao/devolucoes", async (c) => {
    const body = parseInput(DevolverExemplarRequestSchema, await readJsonBody(c));
    const result: DevolverExemplarResultadoDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(result);
  });
}
