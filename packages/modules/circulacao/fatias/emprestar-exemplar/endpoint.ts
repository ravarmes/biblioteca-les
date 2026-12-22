import { EmprestarExemplarRequestSchema, type EmprestimoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarEmprestarExemplarHandler } from "./handler.ts";

export function registrarEmprestarExemplarEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarEmprestarExemplarHandler(deps);
  app.post("/api/v1/circulacao/emprestimos", async (c) => {
    const body = parseInput(EmprestarExemplarRequestSchema, await readJsonBody(c));
    const emprestimo: EmprestimoDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(emprestimo, 201, { Location: `/api/v1/circulacao/emprestimos/${emprestimo.id}` });
  });
}
