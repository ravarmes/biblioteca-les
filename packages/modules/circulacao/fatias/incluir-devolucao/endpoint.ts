import { IncluirDevolucaoRequestSchema, type IncluirDevolucaoResultadoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarIncluirDevolucaoHandler } from "./handler.ts";

export function registrarIncluirDevolucaoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarIncluirDevolucaoHandler(deps);
  app.post("/api/v1/circulacao/devolucoes", async (c) => {
    const body = parseInput(IncluirDevolucaoRequestSchema, await readJsonBody(c));
    const result: IncluirDevolucaoResultadoDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(result);
  });
}
