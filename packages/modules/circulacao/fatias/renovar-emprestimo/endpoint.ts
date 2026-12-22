import { type EmprestimoDto, EmprestimoIdParamsSchema, VersaoInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarRenovarEmprestimoHandler } from "./handler.ts";

export function registrarRenovarEmprestimoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarRenovarEmprestimoHandler(deps);
  app.post("/api/v1/circulacao/emprestimos/:emprestimoId/renovar", async (c) => {
    const { emprestimoId } = parseInput(EmprestimoIdParamsSchema, { emprestimoId: c.req.param("emprestimoId") });
    const body = parseInput(VersaoInputSchema, await readJsonBody(c));
    const atualizado: EmprestimoDto = await mediator.send(
      handler,
      { emprestimoId, versao: body.versao },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(atualizado);
  });
}
