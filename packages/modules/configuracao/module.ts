import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registerUpdateFineRateEndpoint } from "./fatias/atualizar-tabela-de-multa/endpoint.ts";
import { registerGetFineRateEndpoint } from "./fatias/consultar-tabela-de-multa/endpoint.ts";

export function registerConfigModule(app: ApiRouter, mediator: Mediator): void {
  registerGetFineRateEndpoint(app, mediator);
  registerUpdateFineRateEndpoint(app, mediator);
}
