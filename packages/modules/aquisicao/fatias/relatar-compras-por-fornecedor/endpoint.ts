import { type RelatorioDeComprasPorFornecedorDto, RelatorioDeComprasPorFornecedorQuerySchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { AquisicaoDeps } from "../compartilhado.ts";
import { criarRelatarComprasPorFornecedorHandler } from "./handler.ts";

export function registrarRelatarComprasPorFornecedorEndpoint(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  const handler = criarRelatarComprasPorFornecedorHandler(deps);
  app.get("/api/v1/aquisicao/relatorios/compras-por-fornecedor", async (c) => {
    const query = parseInput(RelatorioDeComprasPorFornecedorQuerySchema, c.req.query());
    const relatorio: RelatorioDeComprasPorFornecedorDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(relatorio);
  });
}
