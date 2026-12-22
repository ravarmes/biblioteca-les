import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registrarAtualizarTabelaDeMultaEndpoint } from "./fatias/atualizar-tabela-de-multa/endpoint.ts";
import { registrarConsultarTabelaDeMultaEndpoint } from "./fatias/consultar-tabela-de-multa/endpoint.ts";

export function registrarConfiguracaoModule(app: ApiRouter, mediator: Mediator): void {
  registrarConsultarTabelaDeMultaEndpoint(app, mediator);
  registrarAtualizarTabelaDeMultaEndpoint(app, mediator);
}
