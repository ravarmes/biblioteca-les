import { type CopyReturnedEventV1, CopyReturnedEventV1Schema, type NoticeDispatchDto } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { buildHoldReadyNotice } from "../../dominio/aviso.ts";
import { type EmailSenderPort, NOTICES_SCOPE } from "../../dominio/aviso-ports.ts";
import { kyselyNoticeRepository, type NoticeRepositoryFactory } from "../../infraestrutura/aviso-adapters.ts";
import { sendNoticeOnce } from "../compartilhado.ts";

export function createDispatchNoticeHandler(
  emailSender: EmailSenderPort,
  repositoryFor: NoticeRepositoryFactory = kyselyNoticeRepository,
): UseCase<CopyReturnedEventV1, NoticeDispatchDto | null> {
  return {
    name: "notices.dispatch-notice",
    scope: NOTICES_SCOPE,
    handle: async ({ input, trx, emit }) => {
      const event = parseInput(CopyReturnedEventV1Schema, input);
      const candidate = buildHoldReadyNotice(event);
      if (!candidate) return null;

      return sendNoticeOnce(candidate, { repository: repositoryFor(trx), emailSender, emit });
    },
  };
}
