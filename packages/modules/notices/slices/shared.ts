// Passo comum às fatias de despacho de aviso (devolução e exemplar novo): grava uma vez por chave, envia e audita.
import type { NoticeDispatchDto } from "@biblioteca/contract";
import type { AuditEventInput } from "@biblioteca/core";
import type { EmailSenderPort, NoticeRepository } from "../domain/notice-ports.ts";

/**
 * Grava o despacho com `ON CONFLICT (idempotency_key) DO NOTHING` (ADR-0024). Só quem grava envia o e-mail e
 * audita `notice.sent`; a repetição, venha do mesmo evento ou de outro com a mesma chave, volta `"skipped"`.
 */
export async function sendNoticeOnce(
  candidate: NoticeDispatchDto,
  deps: {
    readonly repository: NoticeRepository;
    readonly emailSender: EmailSenderPort;
    readonly emit: (event: AuditEventInput) => void;
  },
): Promise<NoticeDispatchDto> {
  const { inserted, record } = await deps.repository.insertIfAbsent(candidate);
  if (!inserted) {
    return record;
  }

  await deps.emailSender.send({
    to: record.recipientEmail,
    subject: record.subject,
    body: record.body,
    idempotencyKey: record.idempotencyKey,
  });

  deps.emit({
    action: "notice.sent",
    resourceType: "notice",
    resourceId: record.id,
    changes: {
      holdId: record.holdId,
      idempotencyKey: record.idempotencyKey,
      recipientEmail: record.recipientEmail,
    },
  });

  return record;
}
