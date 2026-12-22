// Caso de uso notices.dispatch-new-copy-notice (spec 006 História 5, ADR-0031): um exemplar novo atendeu a reserva.
import { type NewCopyReservedEventV1, NewCopyReservedEventV1Schema, type NoticeDispatchDto } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { buildNewCopyReservedNotice } from "../../dominio/aviso.ts";
import { type EmailSenderPort, NOTICES_SCOPE } from "../../dominio/aviso-ports.ts";
import { kyselyNoticeRepository, type NoticeRepositoryFactory } from "../../infraestrutura/aviso-adapters.ts";
import { sendNoticeOnce } from "../compartilhado.ts";

export function createDispatchNewCopyNoticeHandler(
  emailSender: EmailSenderPort,
  repositoryFor: NoticeRepositoryFactory = kyselyNoticeRepository,
): UseCase<NewCopyReservedEventV1, NoticeDispatchDto> {
  return {
    name: "notices.dispatch-new-copy-notice",
    scope: NOTICES_SCOPE,
    handle: async ({ input, trx, emit }) => {
      const event = parseInput(NewCopyReservedEventV1Schema, input);
      const candidate = buildNewCopyReservedNotice(event);
      return sendNoticeOnce(candidate, { repository: repositoryFor(trx), emailSender, emit });
    },
  };
}
