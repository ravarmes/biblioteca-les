import { type RelatorioDeObrasMaisEmprestadasDto, RelatorioDeObrasMaisEmprestadasQuerySchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarRelatarObrasMaisEmprestadasHandler } from "./handler.ts";

export function registrarRelatarObrasMaisEmprestadasEndpoint(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  const handler = criarRelatarObrasMaisEmprestadasHandler(deps);
  app.get("/api/v1/circulacao/relatorios/obras-mais-emprestadas", async (c) => {
    const query = parseInput(RelatorioDeObrasMaisEmprestadasQuerySchema, c.req.query());
    const relatorio: RelatorioDeObrasMaisEmprestadasDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(relatorio);
  });
}
