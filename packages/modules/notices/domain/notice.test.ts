import { describe, expect, test } from "vitest";
import { buildHoldReadyNotice, buildNewCopyReservedNotice, formatHoldIdempotencyKey } from "./notice.ts";

describe("Domínio de Avisos (spec 004, ADR-0008, ADR-0024)", () => {
  test("[1.1] [1.2] gera chave idempotente res-<holdId> e texto em pt-BR quando há reserva", () => {
    const holdId = "0193b2c0-0000-7000-8000-000000000777";
    expect(formatHoldIdempotencyKey(holdId)).toBe(`res-${holdId}`);

    const withoutHold = buildHoldReadyNotice({
      eventId: "0193b2c0-0000-7000-8000-000000000001",
      schemaVersion: 1,
      occurredAt: "2026-11-10T10:00:00Z",
      copyId: "0193b2c0-0000-7000-8000-000000000002",
      barcode: "LIB-001",
      workId: "0193b2c0-0000-7000-8000-000000000003",
      workTitle: "Estruturas de Dados",
      assignedHold: null,
    });
    expect(withoutHold).toBeNull();

    const built = buildHoldReadyNotice({
      eventId: "0193b2c0-0000-7000-8000-000000000001",
      schemaVersion: 1,
      occurredAt: "2026-11-10T10:00:00Z",
      copyId: "0193b2c0-0000-7000-8000-000000000002",
      barcode: "LIB-001",
      workId: "0193b2c0-0000-7000-8000-000000000003",
      workTitle: "Estruturas de Dados",
      assignedHold: {
        holdId,
        studentId: "0193b2c0-0000-7000-8000-000000000004",
        studentRegistration: "2026-0001",
        recipientEmail: "aluno@alu.edu.br",
        expiresAt: "2026-11-13T10:00:00Z",
      },
    });
    expect(built).not.toBeNull();
    expect(built!.idempotencyKey).toBe(`res-${holdId}`);
    expect(built!.subject).toContain("Estruturas de Dados");
    expect(built!.body).toContain("LIB-001");
  });
});

describe("Aviso de exemplar novo reservado (spec 006 História 5, ADR-0031)", () => {
  const holdId = "0193b2c0-0000-7000-8000-000000000777";
  const event = {
    eventId: "0193b2c0-0000-7000-8000-000000000011",
    schemaVersion: 1 as const,
    occurredAt: "2026-12-21T10:00:00.000Z",
    copyId: "0193b2c0-0000-7000-8000-000000000012",
    barcode: "AQ-0001",
    workId: "0193b2c0-0000-7000-8000-000000000013",
    workTitle: "Estruturas de Dados",
    assignedHold: {
      holdId,
      studentId: "0193b2c0-0000-7000-8000-000000000014",
      studentRegistration: "2026-0001",
      recipientEmail: "aluno@alu.edu.br",
      expiresAt: "2026-12-24T10:00:00.000Z",
    },
  };

  test("[5.1] o texto diz que chegou um exemplar novo, com título, código e prazo, e nunca que foi devolvido", () => {
    const notice = buildNewCopyReservedNotice(event, "2026-12-21T10:00:01.000Z");

    expect(notice.subject).toBe("Exemplar novo reservado para você: Estruturas de Dados");
    expect(notice.body).toContain("exemplar novo");
    expect(notice.body).toContain('"Estruturas de Dados"');
    expect(notice.body).toContain("código AQ-0001");
    expect(notice.body).toContain("até 2026-12-24T10:00:00.000Z");
    expect(notice.body).toContain("2026-0001");
    expect(`${notice.subject} ${notice.body}`).not.toMatch(/devolvid/i);
  });

  test("[5.1] [5.2] usa a chave res-<holdId>, a mesma do aviso de devolução, e copia do evento os dados do despacho", () => {
    const notice = buildNewCopyReservedNotice(event, "2026-12-21T10:00:01.000Z");

    expect(notice.idempotencyKey).toBe(`res-${holdId}`);
    expect(notice.idempotencyKey).toBe(formatHoldIdempotencyKey(holdId));
    expect(notice).toMatchObject({
      eventId: event.eventId,
      holdId,
      workId: event.workId,
      workTitle: "Estruturas de Dados",
      studentId: event.assignedHold.studentId,
      studentRegistration: "2026-0001",
      recipientEmail: "aluno@alu.edu.br",
      status: "sent",
      createdAt: "2026-12-21T10:00:01.000Z",
    });
    expect(notice.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
