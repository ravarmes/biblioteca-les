import {
  CancelarEmprestimoRequestSchema,
  type CancelarEmprestimoResultadoDto,
  EmprestimoIdParamsSchema,
} from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarCancelarEmprestimoHandler } from "./handler.ts";

export function registrarCancelarEmprestimoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarCancelarEmprestimoHandler(deps);
  app.post("/api/v1/circulacao/emprestimos/:emprestimoId/cancelar", async (c) => {
    const { emprestimoId } = parseInput(EmprestimoIdParamsSchema, { emprestimoId: c.req.param("emprestimoId") });
    const body = parseInput(CancelarEmprestimoRequestSchema, await readJsonBody(c));
    const resultado: CancelarEmprestimoResultadoDto = await mediator.send(
      handler,
      { emprestimoId, ...body },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(resultado);
  });
}
