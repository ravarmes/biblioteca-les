// Fachada pública do módulo Avisos: porta de saída chamada pós-commit pela Circulação (ADR-0018, ADR-0024, ADR-0031).
import type { CopyReturnedEventV1, NewCopyReservedEventV1, NoticeDispatchDto } from "@biblioteca/contract";
import type { Mediator } from "@biblioteca/core";
import type { EmailMessage, EmailSenderPort } from "../dominio/aviso-ports.ts";
import { createDispatchNewCopyNoticeHandler } from "../fatias/enviar-aviso-de-exemplar-novo/handler.ts";
import { createDispatchNoticeHandler } from "../fatias/enviar-aviso/handler.ts";
import { kyselyNoticeRepository, type NoticeRepositoryFactory } from "../infraestrutura/aviso-adapters.ts";

export type { EmailMessage, EmailSenderPort };

export interface NoticesFacade {
  /** Exemplar devolvido (ou liberado pela baixa de reserva) que atendeu a reserva; `null` se não havia reserva. */
  handleCopyReturned(event: CopyReturnedEventV1): Promise<NoticeDispatchDto | null>;
  /** Exemplar novo, recebido ou cadastrado, que atendeu a reserva; mesma chave `res-<holdId>` da devolução. */
  handleNewCopyReserved(event: NewCopyReservedEventV1): Promise<NoticeDispatchDto>;
}

export function createInProcessNoticesFacade(
  mediator: Mediator,
  emailSender: EmailSenderPort,
  repositoryFor: NoticeRepositoryFactory = kyselyNoticeRepository,
): NoticesFacade {
  const dispatchNotice = createDispatchNoticeHandler(emailSender, repositoryFor);
  const dispatchNewCopyNotice = createDispatchNewCopyNoticeHandler(emailSender, repositoryFor);
  return {
    handleCopyReturned: (event) => mediator.send(dispatchNotice, event),
    handleNewCopyReserved: (event) => mediator.send(dispatchNewCopyNotice, event),
  };
}
