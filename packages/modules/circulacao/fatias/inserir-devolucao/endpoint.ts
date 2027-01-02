import { InserirDevolucaoRequestSchema, type InserirDevolucaoResultadoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarInserirDevolucaoHandler } from "./handler.ts";

export function registrarInserirDevolucaoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarInserirDevolucaoHandler(deps);
  app.post("/api/v1/circulacao/devolucoes", async (c) => {
    const body = parseInput(InserirDevolucaoRequestSchema, await readJsonBody(c));
    const result: InserirDevolucaoResultadoDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(result);
  });
}
