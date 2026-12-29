import { type RelatorioDeReservasPorAlunoDto, RelatorioDeReservasPorAlunoQuerySchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarRelatarReservasPorAlunoHandler } from "./handler.ts";

export function registrarRelatarReservasPorAlunoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarRelatarReservasPorAlunoHandler(deps);
  app.get("/api/v1/circulacao/relatorios/reservas-por-aluno", async (c) => {
    const query = parseInput(RelatorioDeReservasPorAlunoQuerySchema, c.req.query());
    const relatorio: RelatorioDeReservasPorAlunoDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(relatorio);
  });
}
