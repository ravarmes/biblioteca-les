// Registro das rotas HTTP do módulo Circulação (spec 003).
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registerRegisterCopyEndpoint } from "./fatias/cadastrar-exemplar/endpoint.ts";
import type { CirculationDeps } from "./fatias/compartilhado.ts";
import { registerWorkAvailabilityEndpoint } from "./fatias/consultar-disponibilidade-da-obra/endpoint.ts";
import { registerGetStudentSummaryEndpoint } from "./fatias/consultar-resumo-do-aluno/endpoint.ts";
import { registerRetireCopyEndpoint } from "./fatias/dar-baixa-em-exemplar/endpoint.ts";
import { registerReturnCopyEndpoint } from "./fatias/devolver-exemplar/endpoint.ts";
import { registerLendCopyEndpoint } from "./fatias/emprestar-exemplar/endpoint.ts";
import { registerExpireHoldEndpoint } from "./fatias/expirar-reserva/endpoint.ts";
import { registerListCopiesEndpoint } from "./fatias/listar-exemplares/endpoint.ts";
import { registerPayFineEndpoint } from "./fatias/quitar-multa/endpoint.ts";
import { registerRenewLoanEndpoint } from "./fatias/renovar-emprestimo/endpoint.ts";
import { registerPlaceHoldEndpoint } from "./fatias/reservar-obra/endpoint.ts";
import { registerWithdrawReservedCopyEndpoint } from "./fatias/retirar-exemplar-reservado/endpoint.ts";

export type { CirculationDeps } from "./fatias/compartilhado.ts";

export function registerCirculationModule(app: ApiRouter, mediator: Mediator, deps: CirculationDeps): void {
  registerListCopiesEndpoint(app, mediator, deps);
  registerRegisterCopyEndpoint(app, mediator, deps);
  registerRetireCopyEndpoint(app, mediator, deps);
  registerWorkAvailabilityEndpoint(app, mediator, deps);
  registerLendCopyEndpoint(app, mediator, deps);
  registerRenewLoanEndpoint(app, mediator, deps);
  registerReturnCopyEndpoint(app, mediator, deps);
  registerPlaceHoldEndpoint(app, mediator, deps);
  registerWithdrawReservedCopyEndpoint(app, mediator, deps);
  registerExpireHoldEndpoint(app, mediator, deps);
  registerPayFineEndpoint(app, mediator, deps);
  registerGetStudentSummaryEndpoint(app, mediator, deps);
}
