import { MatriculaParamsSchema, type ResumoDoAlunoDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarVisualizarResumoDoAlunoHandler } from "./handler.ts";

export function registrarVisualizarResumoDoAlunoEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarVisualizarResumoDoAlunoHandler(deps);
  app.get("/api/v1/circulacao/alunos/:matricula/resumo", async (c) => {
    const { matricula } = parseInput(MatriculaParamsSchema, {
      matricula: c.req.param("matricula"),
    });
    const resumo: ResumoDoAlunoDto = await mediator.send(
      handler,
      { matricula },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(resumo);
  });
}
