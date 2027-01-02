import {
  ExcluirEmprestimoRequestSchema,
  type ExcluirEmprestimoResultadoDto,
  EmprestimoIdParamsSchema,
} from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarExcluirEmprestimoHandler } from "./handler.ts";

export function registrarExcluirEmprestimoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarExcluirEmprestimoHandler(deps);
  app.post("/api/v1/circulacao/emprestimos/:emprestimoId/excluir", async (c) => {
    const { emprestimoId } = parseInput(EmprestimoIdParamsSchema, { emprestimoId: c.req.param("emprestimoId") });
    const body = parseInput(ExcluirEmprestimoRequestSchema, await readJsonBody(c));
    const resultado: ExcluirEmprestimoResultadoDto = await mediator.send(
      handler,
      { emprestimoId, ...body },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(resultado);
  });
}
