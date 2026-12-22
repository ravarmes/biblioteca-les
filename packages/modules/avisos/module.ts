// Registro das rotas HTTP públicas do módulo Avisos.
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registrarListarAvisosEndpoint } from "./fatias/listar-avisos/endpoint.ts";

export { InMemoryEnvioDeEmail } from "./infraestrutura/aviso-adapters.ts";
export type { EnvioDeEmailPort, MensagemDeEmail } from "./dominio/aviso-ports.ts";

export function registrarAvisosModule(app: ApiRouter, mediator: Mediator): void {
  registrarListarAvisosEndpoint(app, mediator);
}
