import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registrarListarEventosDeAuditoriaEndpoint } from "./fatias/listar-eventos-de-auditoria/endpoint.ts";

export function registrarAuditoriaModule(app: ApiRouter, mediator: Mediator): void {
  registrarListarEventosDeAuditoriaEndpoint(app, mediator);
}
