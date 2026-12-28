import type { TabelaDeMultaDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, principalOf } from "@biblioteca/core";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarConsultarTabelaDeMultaHandler } from "./handler.ts";

export function registrarConsultarTabelaDeMultaEndpoint(
  app: ApiRouter,
  mediator: Mediator,
  deps: CirculacaoDeps,
): void {
  const handler = criarConsultarTabelaDeMultaHandler(deps);
  app.get("/api/v1/circulacao/tabela-de-multa", async (c) => {
    const res: TabelaDeMultaDto = await mediator.send(handler, {}, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(res);
  });
}
