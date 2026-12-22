// Domínio de Avisos por E-mail (ADR-0008, ADR-0024, spec 004; aviso de exemplar novo: ADR-0031, spec 006).
import type { CopyReturnedEventV1, NewCopyReservedEventV1, NoticeDispatchDto } from "@biblioteca/contract";
import { newUuidV7 } from "@biblioteca/core";

type AssignedHold = NewCopyReservedEventV1["assignedHold"];

/** Um aviso por reserva: a devolução e o exemplar novo usam a mesma chave, e a reserva recebe no máximo um e-mail. */
export function formatHoldIdempotencyKey(holdId: string): string {
  return `res-${holdId}`;
}

export function buildHoldReadyNotice(event: CopyReturnedEventV1, nowIso: string = new Date().toISOString()): NoticeDispatchDto | null {
  if (!event.assignedHold) return null;

  const hold = event.assignedHold;
  const subject = `Exemplar reservado disponível: ${event.workTitle}`;
  const body =
    `Olá, estudante (${hold.studentRegistration}). Um exemplar da obra "${event.workTitle}" ` +
    `(código ${event.barcode}) foi devolvido e está reservado para retirada no balcão até ${hold.expiresAt}.`;

  return buildHoldNotice(event, hold, { subject, body }, nowIso);
}

/** O exemplar acabou de chegar à biblioteca (compra ou cadastro): o texto diz que é novo, nunca que foi devolvido. */
export function buildNewCopyReservedNotice(
  event: NewCopyReservedEventV1,
  nowIso: string = new Date().toISOString(),
): NoticeDispatchDto {
  const hold = event.assignedHold;
  const subject = `Exemplar novo reservado para você: ${event.workTitle}`;
  const body =
    `Olá, estudante (${hold.studentRegistration}). Chegou à biblioteca um exemplar novo da obra "${event.workTitle}" ` +
    `(código ${event.barcode}), e ele está reservado para retirada no balcão até ${hold.expiresAt}.`;

  return buildHoldNotice(event, hold, { subject, body }, nowIso);
}

function buildHoldNotice(
  event: { readonly eventId: string; readonly workId: string; readonly workTitle: string },
  hold: AssignedHold,
  text: { readonly subject: string; readonly body: string },
  nowIso: string,
): NoticeDispatchDto {
  return {
    id: newUuidV7(),
    eventId: event.eventId,
    holdId: hold.holdId,
    workId: event.workId,
    workTitle: event.workTitle,
    studentId: hold.studentId,
    studentRegistration: hold.studentRegistration,
    recipientEmail: hold.recipientEmail,
    idempotencyKey: formatHoldIdempotencyKey(hold.holdId),
    subject: text.subject,
    body: text.body,
    status: "sent",
    createdAt: nowIso,
  };
}
