import { type ExemplarDto, ExemplarIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarExcluirExemplarHandler } from "./handler.ts";

export function registrarExcluirExemplarEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarExcluirExemplarHandler(deps);
  app.post("/api/v1/circulacao/exemplares/:exemplarId/excluir", async (c) => {
    const { exemplarId } = parseInput(ExemplarIdParamsSchema, { exemplarId: c.req.param("exemplarId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const atualizado: ExemplarDto = await mediator.send(
      handler,
      { exemplarId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(atualizado);
  });
}
