// Registro das rotas HTTP públicas do módulo Avisos.
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registerListNoticesEndpoint } from "./fatias/listar-avisos/endpoint.ts";

export { InMemoryEmailSender } from "./infraestrutura/aviso-adapters.ts";
export type { EmailMessage, EmailSenderPort } from "./dominio/aviso-ports.ts";

export function registerNoticesModule(app: ApiRouter, mediator: Mediator): void {
  registerListNoticesEndpoint(app, mediator);
}
