import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registerListAuditEventsEndpoint } from "./fatias/listar-eventos-de-auditoria/endpoint.ts";

export function registerAuditModule(app: ApiRouter, mediator: Mediator): void {
  registerListAuditEventsEndpoint(app, mediator);
}
