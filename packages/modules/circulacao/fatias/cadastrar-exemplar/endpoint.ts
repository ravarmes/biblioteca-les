import { CadastrarExemplarRequestSchema, type ExemplarDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarCadastrarExemplarHandler } from "./handler.ts";

export function registrarCadastrarExemplarEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarCadastrarExemplarHandler(deps);
  app.post("/api/v1/circulacao/exemplares", async (c) => {
    const body = parseInput(CadastrarExemplarRequestSchema, await readJsonBody(c));
    const criado: ExemplarDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(criado, 201, { Location: `/api/v1/circulacao/exemplares/${criado.id}` });
  });
}
