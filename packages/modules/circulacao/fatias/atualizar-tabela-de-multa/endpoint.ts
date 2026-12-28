import { AtualizarTabelaDeMultaRequestSchema, type TabelaDeMultaDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarAtualizarTabelaDeMultaHandler } from "./handler.ts";

export function registrarAtualizarTabelaDeMultaEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  deps: CirculacaoDeps,
): void {
  const handler = criarAtualizarTabelaDeMultaHandler(deps);
  app.patch("/api/v1/circulacao/tabela-de-multa", async (c) => {
    const body = parseInput(AtualizarTabelaDeMultaRequestSchema, await readJsonBody(c));
    const atualizado: TabelaDeMultaDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(atualizado);
  });
}
