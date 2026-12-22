import {
  type CopiesReceivedEventV1,
  type CopyReturnedEventV1,
  type InternalWorkSummary,
  type NewCopyReservedEventV1,
  NewCopyReservedEventV1Schema,
  type NoticeDispatchDto,
} from "@biblioteca/contract";
import { Mediator, newUuidV7 } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator, InMemoryAuditRecorder } from "@biblioteca/core/testing";
import type { Kysely } from "kysely";
import { describe, expect, test } from "vitest";
import { Copy } from "../dominio/exemplar.ts";
import { FixedClock } from "../dominio/objetos-de-valor.ts";
import { ConformistCalendarClient } from "../infraestrutura/calendario-client.ts";
import { InMemoryCirculationRepository } from "../infraestrutura/in-memory-circulacao-repo.ts";
import { InMemoryAcademicRegistry } from "../infraestrutura/tradutor-da-secretaria.ts";
import { createRegisterCopyHandler } from "./cadastrar-exemplar/handler.ts";
import type { CirculationDeps } from "./compartilhado.ts";
import { createWorkAvailabilityHandler } from "./consultar-disponibilidade-da-obra/handler.ts";
import { createGetStudentSummaryHandler } from "./consultar-resumo-do-aluno/handler.ts";
import { createRetireCopyHandler } from "./dar-baixa-em-exemplar/handler.ts";
import { createReturnCopyHandler } from "./devolver-exemplar/handler.ts";
import { createLendCopyHandler } from "./emprestar-exemplar/handler.ts";
import { createExpireHoldHandler } from "./expirar-reserva/handler.ts";
import { createListCopiesHandler } from "./listar-exemplares/handler.ts";
import { createPayFineHandler } from "./quitar-multa/handler.ts";
import { createRegisterReceivedCopiesHandler } from "./registrar-exemplares-recebidos/handler.ts";
import { createRenewLoanHandler } from "./renovar-emprestimo/handler.ts";
import { createPlaceHoldHandler } from "./reservar-obra/handler.ts";
import { createWithdrawReservedCopyHandler } from "./retirar-exemplar-reservado/handler.ts";

/** O despacho que a NoticesFacade falsa devolve: a Circulação não usa a resposta, só entrega o evento. */
function aSentNoticeFor(event: NewCopyReservedEventV1): NoticeDispatchDto {
  const hold = event.assignedHold;
  return {
    id: newUuidV7(),
    eventId: event.eventId,
    holdId: hold.holdId,
    workId: event.workId,
    workTitle: event.workTitle,
    studentId: hold.studentId,
    studentRegistration: hold.studentRegistration,
    recipientEmail: hold.recipientEmail,
    idempotencyKey: `res-${hold.holdId}`,
    subject: "Exemplar novo reservado",
    body: "Aviso falso dos testes da Circulação.",
    status: "sent",
    createdAt: event.occurredAt,
  };
}

function buildTestHarness(initialNow = "2026-11-10T10:00:00.000Z") {
  const repo = new InMemoryCirculationRepository();
  const clock = new FixedClock(initialNow);
  const works = new Map<string, InternalWorkSummary>();
  const deliveredEvents: CopyReturnedEventV1[] = [];
  const deliveredNewCopyEvents: NewCopyReservedEventV1[] = [];
  let fineRateCents = 100;

  const work1: InternalWorkSummary = {
    id: newUuidV7(),
    title: "Domain-Driven Design",
    authors: ["Eric Evans"],
    subject: "Arquitetura de Software",
    isbn: "9780321125217",
  };
  const work2: InternalWorkSummary = {
    id: newUuidV7(),
    title: "Clean Architecture",
    authors: ["Robert C. Martin"],
    subject: "Engenharia de Software",
    isbn: null,
  };
  works.set(work1.id, work1);
  works.set(work2.id, work2);

  // Dias letivos suficientes de nov/2026 a jan/2027 (pula sábados/domingos)
  const schoolDays: string[] = [];
  const start = Date.UTC(2026, 10, 2);
  for (let i = 0; i < 90; i++) {
    const d = new Date(start + i * 86_400_000);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) schoolDays.push(d.toISOString().slice(0, 10));
  }

  const deps: CirculationDeps = {
    catalog: {
      getWork: async (id) => works.get(id) ?? null,
      getWorksByIds: async (ids) => {
        const m = new Map<string, InternalWorkSummary>();
        for (const id of ids) {
          const found = works.get(id);
          if (found) m.set(id, found);
        }
        return m;
      },
    },
    config: {
      currentDailyRateCents: async () => fineRateCents,
    },
    notices: {
      handleCopyReturned: async (event) => {
        deliveredEvents.push(event);
        return null;
      },
      handleNewCopyReserved: async (event) => {
        deliveredNewCopyEvents.push(event);
        return aSentNoticeFor(event);
      },
    },
    academicRegistry: new InMemoryAcademicRegistry(),
    calendar: new ConformistCalendarClient({ dias_letivos: schoolDays }),
    clock,
    repositoryFor: () => repo,
  };

  const { mediator, audit } = createInMemoryMediator();
  return {
    deps,
    mediator,
    audit,
    repo,
    clock,
    works,
    work1,
    work2,
    deliveredEvents,
    deliveredNewCopyEvents,
    setRateCents: (cents: number) => {
      fineRateCents = cents;
    },
  };
}

describe("Fatias verticais do módulo Circulação (spec 003)", () => {
  test("[1.1]-[1.5] [5.1] [5.2] cadastra exemplares, empresta 3, bloqueia 4º/trancado/indisponível e dá baixa", async () => {
    const { deps, mediator, audit, works, work1, work2 } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const lib = aPrincipal({ role: "librarian" });
    const student = aPrincipal({ role: "student" });

    const registerCopy = createRegisterCopyHandler(deps);
    const retireCopy = createRetireCopyHandler(deps);
    const listCopies = createListCopiesHandler(deps);
    const lendCopy = createLendCopyHandler(deps);

    expect(registerCopy.name).toBe("circulation.register-copy");
    expect(retireCopy.name).toBe("circulation.retire-copy");
    expect(listCopies.name).toBe("circulation.list-copies");
    expect(listCopies.readOnly).toBe(true);
    expect(lendCopy.name).toBe("circulation.lend-copy");

    // Obra e exemplar inexistentes falham com not-found e detalhe claro
    await expect(
      mediator.send(registerCopy, { workId: newUuidV7(), barcode: "EX-999" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Obra não encontrada no catálogo para vincular exemplar." });

    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-404" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Exemplar com código de barras 'EX-404' não encontrado." });

    await expect(
      mediator.send(retireCopy, { copyId: newUuidV7(), version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Exemplar não encontrado." });

    // Obra sem fila de reserva: o exemplar nasce available (com fila, nasce reserved: spec 006 [9.1])
    const c1 = await mediator.send(registerCopy, { workId: work1.id, barcode: "ex-01" }, { principal: lib });
    expect(c1.status).toBe("available");
    expect(audit.events.at(-1)).toEqual(
      expect.objectContaining({
        action: "copy.registered",
        resourceType: "copy",
        resourceId: c1.id,
        changes: { workId: work1.id, barcode: "EX-01", status: "available", assignedHoldId: null },
      }),
    );

    const c2 = await mediator.send(registerCopy, { workId: work1.id, barcode: "EX-02" }, { principal: lib });
    const c3 = await mediator.send(registerCopy, { workId: work2.id, barcode: "EX-03" }, { principal: lib });
    const c4 = await mediator.send(registerCopy, { workId: work2.id, barcode: "EX-04" }, { principal: lib });
    const c5 = await mediator.send(registerCopy, { workId: work2.id, barcode: "EX-05" }, { principal: lib });

    expect(c1.barcode).toBe("EX-01");
    await expect(
      mediator.send(registerCopy, { workId: work1.id, barcode: "EX-01" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "barcode-taken" });

    const listed = await mediator.send(listCopies, { workId: work1.id, limit: 20 }, { principal: student });
    expect(listed.items).toHaveLength(2);
    expect(listed.items[0]?.workTitle).toBe("Domain-Driven Design");

    // Aluno não pode emprestar no balcão
    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-01" }, { principal: student }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Matrícula trancada na Secretaria bloqueia sem gravar aluno local
    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0003", barcode: "EX-01" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "student-inactive" });

    // Aluno ativo empresta 3 exemplares -> vencimento em 14 dias letivos (2026-11-30)
    const l1 = await mediator.send(
      lendCopy,
      { studentRegistration: "2026-0001", barcode: "EX-01" },
      { principal: lib },
    );
    expect(l1.status).toBe("open");
    expect(l1.dueDate).toBe("2026-11-30");
    expect(l1.workTitle).toBe("Domain-Driven Design");
    expect(audit.events.at(-1)).toMatchObject({
      action: "loan.created",
      resourceType: "loan",
      resourceId: l1.id,
      changes: { barcode: "EX-01", studentRegistration: "2026-0001", dueDate: "2026-11-30" },
    });

    // Tentar emprestar o mesmo exemplar já emprestado -> invalid-copy-state
    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0002", barcode: "EX-01" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "invalid-copy-state" });

    // Não pode dar baixa em exemplar emprestado
    await expect(mediator.send(retireCopy, { copyId: c1.id, version: 2 }, { principal: lib })).rejects.toMatchObject({
      code: "invalid-copy-state",
    });

    // Dá baixa definitiva em EX-05 disponível, registra auditoria e bloqueia empréstimo dele
    const retired = await mediator.send(retireCopy, { copyId: c5.id, version: 1 }, { principal: lib });
    expect(retired.status).toBe("retired");
    expect(audit.events.at(-1)).toMatchObject({
      action: "copy.retired",
      resourceType: "copy",
      resourceId: c5.id,
      changes: { barcode: "EX-05", status: { before: "available", after: "retired" } },
    });
    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0002", barcode: "EX-05" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "invalid-copy-state" });

    // Completa 3 empréstimos para Ana e bloqueia o 4º
    await mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-02" }, { principal: lib });
    await mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-03" }, { principal: lib });
    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-04" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "loan-limit-reached" });
    expect(c4.status).toBe("available");

    // Paginação de listCopies e fallback quando work foi removido do catálogo em cache
    const page1 = await mediator.send(listCopies, { status: "on-loan", limit: 2 }, { principal: lib });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();

    works.delete(work1.id);
    const listedFallback = await mediator.send(listCopies, { workId: work1.id, limit: 20 }, { principal: student });
    expect(listedFallback.items.every((c) => c.workTitle === "Obra não identificada")).toBe(true);
  });

  test("[2.1]-[2.4] [5.3] [5.4] devolução no prazo/atraso, resumo completo do aluno, fallback de obra ausente e quitação", async () => {
    const { deps, mediator, audit, clock, works, work1, setRateCents } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const lib = aPrincipal({ role: "librarian" });
    const anaPrincipal = aPrincipal({ role: "student", studentRegistration: "2026-0001" });
    const noRegPrincipal = aPrincipal({ role: "student", studentRegistration: null });

    const registerCopy = createRegisterCopyHandler(deps);
    const lendCopy = createLendCopyHandler(deps);
    const returnCopy = createReturnCopyHandler(deps);
    const payFine = createPayFineHandler(deps);
    const summaryHandler = createGetStudentSummaryHandler(deps);
    expect(returnCopy.name).toBe("circulation.return-copy");
    expect(payFine.name).toBe("circulation.pay-fine");
    expect(summaryHandler.name).toBe("circulation.get-student-summary");

    // Aluno ainda não cadastrado localmente, mas existente na Secretaria -> cria via upsert e retorna resumo vazio
    const firstTimeSummary = await mediator.send(
      summaryHandler,
      { registration: "2026-0002" },
      { principal: lib },
    );
    expect(firstTimeSummary).toMatchObject({
      registration: "2026-0002",
      name: "Bruno Costa Oliveira",
      email: "bruno@alu.edu.br",
      activeLoansCount: 0,
      loanLimit: 3,
      openLoans: [],
      holds: [],
      fines: [],
    });

    // Aluno inexistente tanto localmente quanto na Secretaria -> not-found
    await expect(
      mediator.send(summaryHandler, { registration: "9999-9999" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Aluno com matrícula '9999-9999' não encontrado." });

    // Student sem studentRegistration no principal -> forbidden
    await expect(
      mediator.send(summaryHandler, { registration: "2026-0001" }, { principal: noRegPrincipal }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Devolver barcode inexistente / pagar multa inexistente -> not-found
    await expect(mediator.send(returnCopy, { barcode: "EX-404" }, { principal: lib })).rejects.toMatchObject({
      code: "not-found",
      detail: "Exemplar com código de barras 'EX-404' não encontrado.",
    });
    await expect(
      mediator.send(payFine, { fineId: newUuidV7(), version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Multa não encontrada." });

    await mediator.send(registerCopy, { workId: work1.id, barcode: "EX-10" }, { principal: lib });
    await mediator.send(registerCopy, { workId: work1.id, barcode: "EX-11" }, { principal: lib });

    // Tentar devolver exemplar disponível -> no-active-loan
    await expect(mediator.send(returnCopy, { barcode: "EX-10" }, { principal: lib })).rejects.toMatchObject({
      code: "no-active-loan",
    });

    await mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-10" }, { principal: lib });
    await mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-11" }, { principal: lib });

    // Resumo antes da devolução lista os 2 empréstimos com código de barras e título da obra
    const anaMidSummary = await mediator.send(
      summaryHandler,
      { registration: " 2026-0001 " },
      { principal: anaPrincipal },
    );
    expect(anaMidSummary.activeLoansCount).toBe(2);
    expect(anaMidSummary.openLoans[0]?.barcode).toBeTruthy();
    expect(anaMidSummary.openLoans[0]?.workTitle).toBe("Domain-Driven Design");

    // Devolve EX-10 no prazo -> sem multa, volta para available e registra fineAmountCents/assignedHoldId nulos na auditoria
    clock.setNow("2026-11-20T14:00:00.000Z");
    const okReturn = await mediator.send(returnCopy, { barcode: "EX-10" }, { principal: lib });
    expect(okReturn.fine).toBeNull();
    expect(okReturn.assignedHold).toBeNull();
    expect(okReturn.copy.status).toBe("available");
    expect(okReturn.loan.status).toBe("returned");
    expect(okReturn.loan.workTitle).toBe("Domain-Driven Design");
    expect(audit.events.at(-1)).toMatchObject({
      action: "copy.returned",
      resourceType: "copy",
      resourceId: okReturn.copy.id,
      changes: {
        barcode: "EX-10",
        loanId: okReturn.loan.id,
        copyStatus: "available",
        fineAmountCents: null,
        assignedHoldId: null,
      },
    });

    // Tarifa atualizada para 250 centavos/dia; devolve EX-11 3 dias após 2026-11-30 (= 2026-12-03)
    setRateCents(250);
    clock.setNow("2026-12-03T15:00:00.000Z");
    const lateReturn = await mediator.send(returnCopy, { barcode: "EX-11" }, { principal: lib });
    expect(lateReturn.fine).not.toBeNull();
    expect(lateReturn.fine?.overdueDays).toBe(3);
    expect(lateReturn.fine?.dailyRateCents).toBe(250);
    expect(lateReturn.fine?.amountCents).toBe(750);
    expect(audit.events.at(-1)).toMatchObject({
      action: "copy.returned",
      changes: { fineAmountCents: 750, assignedHoldId: null },
    });

    // Aluno bloqueado por multa pendente: a recusa diz quanto ele deve (RN-01)
    await expect(
      mediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-10" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "pending-fine", detail: expect.stringContaining("R$ 7,50") });

    // Outro aluno tentando consultar resumo de Ana -> forbidden
    const brunoPrincipal = aPrincipal({ role: "student", studentRegistration: "2026-0002" });
    await expect(
      mediator.send(summaryHandler, { registration: "2026-0001" }, { principal: brunoPrincipal }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Ana consulta próprio resumo e vê a multa
    const summaryBefore = await mediator.send(summaryHandler, { registration: "2026-0001" }, { principal: anaPrincipal });
    expect(summaryBefore.fines).toHaveLength(1);
    expect(summaryBefore.fines[0]?.status).toBe("pending");

    // Bibliotecária quita a multa com auditoria completa e Ana volta a poder emprestar
    const paid = await mediator.send(payFine, { fineId: lateReturn.fine!.id, version: 1 }, { principal: lib });
    expect(paid.status).toBe("paid");
    expect(audit.events.at(-1)).toMatchObject({
      action: "fine.paid",
      resourceType: "fine",
      resourceId: paid.id,
      changes: { amountCents: 750, status: { before: "pending", after: "paid" } },
    });

    const newLoan = await mediator.send(
      lendCopy,
      { studentRegistration: "2026-0001", barcode: "EX-10" },
      { principal: lib },
    );
    expect(newLoan.status).toBe("open");

    // Com obra removida do catálogo, fallback 'Obra não identificada' aparece em summary e returnCopy
    works.delete(work1.id);
    const fallbackSummary = await mediator.send(summaryHandler, { registration: "2026-0001" }, { principal: anaPrincipal });
    expect(fallbackSummary.openLoans[0]?.workTitle).toBe("Obra não identificada");
    const fallbackReturn = await mediator.send(returnCopy, { barcode: "EX-10" }, { principal: lib });
    expect(fallbackReturn.copy.workTitle).toBe("Obra não identificada");
  });

  test("[3.1]-[3.4] [4.1]-[4.4] fila FIFO de reserva, expiração com e sem próximo da fila, renovação e disponibilidade", async () => {
    const { deps, mediator, audit, clock, works, work1, work2, deliveredEvents } = buildTestHarness(
      "2026-11-10T10:00:00.000Z",
    );
    const lib = aPrincipal({ role: "librarian" });
    const ana = aPrincipal({ role: "student", studentRegistration: "2026-0001" });
    const bruno = aPrincipal({ role: "student", studentRegistration: "2026-0002" });
    const studentNoReg = aPrincipal({ role: "student", studentRegistration: null });

    // Adiciona um terceiro aluno ativo na Secretaria para testar empréstimo com fila de 2 reservantes
    const registry = deps.academicRegistry as InMemoryAcademicRegistry;
    registry.putRawRecord({
      ra: "2026-0004",
      nome_civil: "Diego Ferreira",
      sit_matricula: "MATRICULADO",
      cod_curso: "CC-01",
      email_institucional: "diego@alu.edu.br",
    });

    const registerCopy = createRegisterCopyHandler(deps);
    const retireCopy = createRetireCopyHandler(deps);
    const availability = createWorkAvailabilityHandler(deps);
    const lendCopy = createLendCopyHandler(deps);
    const renewLoan = createRenewLoanHandler(deps);
    const placeHold = createPlaceHoldHandler(deps);
    const returnCopy = createReturnCopyHandler(deps);
    const withdrawHold = createWithdrawReservedCopyHandler(deps);
    const expireHold = createExpireHoldHandler(deps);
    const summaryHandler = createGetStudentSummaryHandler(deps);

    expect(availability.name).toBe("circulation.work-availability");
    expect(availability.readOnly).toBe(true);
    expect(renewLoan.name).toBe("circulation.renew-loan");
    expect(placeHold.name).toBe("circulation.place-hold");
    expect(withdrawHold.name).toBe("circulation.withdraw-reserved-copy");
    expect(expireHold.name).toBe("circulation.expire-hold");

    // Erros 404 iniciais em availability, placeHold, renewLoan, withdrawHold, expireHold
    await expect(mediator.send(availability, { workId: newUuidV7() }, { principal: ana })).rejects.toMatchObject({
      code: "not-found",
      detail: "Obra não encontrada no catálogo.",
    });
    await expect(mediator.send(placeHold, { workId: newUuidV7() }, { principal: ana })).rejects.toMatchObject({
      code: "not-found",
      detail: "Obra não encontrada no catálogo.",
    });
    // Aluno consultando renewLoan de loan inexistente recebe 404 (não 403 mascarado)
    await expect(
      mediator.send(renewLoan, { loanId: newUuidV7(), version: 1 }, { principal: ana }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Empréstimo não encontrado." });
    await expect(
      mediator.send(withdrawHold, { holdId: newUuidV7(), version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });
    await expect(
      mediator.send(expireHold, { holdId: newUuidV7(), version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });

    // Obra sem nenhum exemplar circulante -> canPlaceHold false e placeHold rejeita invalid-copy-state
    const emptyAv = await mediator.send(availability, { workId: work1.id }, { principal: ana });
    expect(emptyAv.totalCopies).toBe(0);
    expect(emptyAv.canPlaceHold).toBe(false);
    await expect(mediator.send(placeHold, { workId: work1.id }, { principal: ana })).rejects.toMatchObject({
      code: "invalid-copy-state",
      detail: "Esta obra não possui exemplares circulantes ativos para reserva.",
    });

    // Bibliotecária omitindo matrícula falha em validation-error; aluno sem matrícula ou matrícula de outro falha com forbidden
    await expect(mediator.send(placeHold, { workId: work1.id }, { principal: lib })).rejects.toMatchObject({
      code: "validation-error",
      detail: "Informe a matrícula do aluno para registrar a reserva.",
    });
    await expect(mediator.send(placeHold, { workId: work1.id }, { principal: studentNoReg })).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      mediator.send(placeHold, { workId: work1.id, studentRegistration: "2026-0002" }, { principal: ana }),
    ).rejects.toMatchObject({ code: "forbidden" });

    await mediator.send(registerCopy, { workId: work1.id, barcode: "EX-20" }, { principal: lib });
    const retiredCopy = await mediator.send(registerCopy, { workId: work1.id, barcode: "EX-20B" }, { principal: lib });
    await mediator.send(retireCopy, { copyId: retiredCopy.id, version: 1 }, { principal: lib });
    const cReservedWork1 = await mediator.send(
      registerCopy,
      { workId: work1.id, barcode: "EX-21" },
      { principal: lib },
    );

    // Enquanto disponível, reservar falha com copy-available-use-loan
    await expect(mediator.send(placeHold, { workId: work1.id }, { principal: ana })).rejects.toMatchObject({
      code: "copy-available-use-loan",
      detail: "Há exemplares disponíveis no acervo; faça o empréstimo direto no balcão.",
    });

    // Diego e Bruno emprestam os 2 exemplares ativos (EX-20B está retired)
    const loan = await mediator.send(
      lendCopy,
      { studentRegistration: "2026-0004", barcode: "EX-20" },
      { principal: lib },
    );
    await mediator.send(lendCopy, { studentRegistration: "2026-0002", barcode: "EX-21" }, { principal: lib });

    // Total inclui retiredCopies (= 3), mas canPlaceHold usa (total - retired = 2 > 0) e available === 0
    const av = await mediator.send(availability, { workId: work1.id }, { principal: ana });
    expect(av).toEqual({
      workId: work1.id,
      totalCopies: 3,
      availableCopies: 0,
      onLoanCopies: 2,
      reservedCopies: 0,
      retiredCopies: 1,
      waitingHolds: 0,
      canPlaceHold: true,
    });

    // Ana sem matrícula ou tentando renovar empréstimo de Diego -> forbidden
    await expect(
      mediator.send(renewLoan, { loanId: loan.id, version: 1 }, { principal: studentNoReg }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      mediator.send(renewLoan, { loanId: loan.id, version: 1 }, { principal: ana }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Diego renova o próprio empréstimo como aluno antes de existir reserva
    const diegoPrincipal = aPrincipal({ role: "student", studentRegistration: "2026-0004" });
    clock.setNow("2026-11-12T10:00:00.000Z");
    const renewed = await mediator.send(renewLoan, { loanId: loan.id, version: 1 }, { principal: diegoPrincipal });
    expect(renewed.renewalsCount).toBe(1);
    expect(renewed.version).toBe(2);
    expect(audit.events.at(-1)).toMatchObject({
      action: "loan.renewed",
      resourceType: "loan",
      resourceId: loan.id,
      changes: {
        dueDate: { before: loan.dueDate, after: renewed.dueDate },
        renewalsCount: 1,
      },
    });

    // Versão defasada ao renovar -> version-conflict
    await expect(
      mediator.send(renewLoan, { loanId: loan.id, version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });

    // Ana passa matrícula explícita própria para reservar e entra na fila; bibliotecária reserva para Bruno depois
    const holdAna = await mediator.send(
      placeHold,
      { workId: work1.id, studentRegistration: "2026-0001" },
      { principal: ana },
    );
    expect(audit.events.at(-1)).toMatchObject({
      action: "hold.placed",
      resourceType: "hold",
      resourceId: holdAna.id,
      changes: { workId: work1.id, studentRegistration: "2026-0001", status: "waiting" },
    });

    await expect(mediator.send(placeHold, { workId: work1.id }, { principal: ana })).rejects.toMatchObject({
      code: "hold-already-exists",
    });

    clock.setNow("2026-11-12T10:00:05.000Z");
    const holdBruno = await mediator.send(
      placeHold,
      { workId: work1.id, studentRegistration: "2026-0002" },
      { principal: lib },
    );
    expect(holdAna.status).toBe("waiting");
    expect(holdBruno.status).toBe("waiting");

    // Com reserva waiting, renovar bloqueia com active-hold-blocks-renewal (RN-06)
    await expect(
      mediator.send(renewLoan, { loanId: loan.id, version: 2 }, { principal: lib }),
    ).rejects.toMatchObject({
      code: "active-hold-blocks-renewal",
      detail: "Há alunos na fila de espera desta obra; devolva o exemplar sem renovar.",
    });

    // Diego devolve EX-20 -> exemplar vai para reserved (onLoan=1, reserved=1), Ana promovida para ready (+3 dias)
    clock.setNow("2026-11-15T12:00:00.000Z");
    const returned = await mediator.send(returnCopy, { barcode: "EX-20" }, { principal: lib });
    expect(returned.copy.status).toBe("reserved");
    expect(returned.assignedHold?.id).toBe(holdAna.id);
    expect(returned.assignedHold?.status).toBe("ready");
    expect(deliveredEvents).toHaveLength(1);
    expect(deliveredEvents[0]?.assignedHold?.recipientEmail).toBe("ana@alu.edu.br");
    expect(audit.events.at(-1)).toMatchObject({
      action: "copy.returned",
      changes: { copyStatus: "reserved", assignedHoldId: holdAna.id },
    });

    // Enquanto onLoan === 1 e reserved === 1 (onLoan - reserved === 0, mas + === 2!), reservar como Diego funciona!
    const holdDiego = await mediator.send(placeHold, { workId: work1.id }, { principal: diegoPrincipal });
    expect(holdDiego.status).toBe("waiting");

    // Resumo de Ana mostra reserva pronta com assignedBarcode, e resumo de Bruno mostra waiting com assignedBarcode null
    const anaHoldSum = await mediator.send(summaryHandler, { registration: "2026-0001" }, { principal: ana });
    expect(anaHoldSum.holds[0]?.assignedBarcode).toBe("EX-20");
    const brunoHoldSum = await mediator.send(summaryHandler, { registration: "2026-0002" }, { principal: bruno });
    expect(brunoHoldSum.holds[0]?.assignedBarcode).toBeNull();

    // Passam 4 dias (expirou a janela de 3 dias de Ana) -> tentativa de retirar falha com hold-expired
    clock.advanceDays(4);
    await expect(
      mediator.send(withdrawHold, { holdId: holdAna.id, version: 2 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "hold-expired" });

    // Bibliotecária dá baixa na reserva expirada de Ana -> Bruno sobe para ready e dispara 2º aviso!
    const expiredRes1 = await mediator.send(expireHold, { holdId: holdAna.id, version: 2 }, { principal: lib });
    expect(expiredRes1.expiredHold.status).toBe("expired");
    expect(expiredRes1.copy.status).toBe("reserved");
    expect(expiredRes1.promotedHold?.id).toBe(holdBruno.id);
    expect(deliveredEvents).toHaveLength(2);
    expect(deliveredEvents[1]?.assignedHold?.recipientEmail).toBe("bruno@alu.edu.br");
    expect(audit.events.at(-1)).toMatchObject({
      action: "hold.expired",
      resourceType: "hold",
      resourceId: holdAna.id,
      changes: { barcode: "EX-20", copyStatus: "reserved", promotedHoldId: holdBruno.id },
    });

    // Dentro do prazo, Bruno retira o exemplar reservado -> cria empréstimo e marca Hold fulfilled
    clock.advanceDays(1);
    const withdrawn = await mediator.send(
      withdrawHold,
      { holdId: holdBruno.id, version: 2 },
      { principal: lib },
    );
    expect(withdrawn.hold.status).toBe("fulfilled");
    expect(withdrawn.copy.status).toBe("on-loan");
    expect(withdrawn.loan.studentRegistration).toBe("2026-0002");
    expect(audit.events.at(-1)).toMatchObject({
      action: "hold.fulfilled",
      resourceType: "hold",
      resourceId: holdBruno.id,
      changes: { loanId: withdrawn.loan.id, barcode: "EX-20", studentRegistration: "2026-0002" },
    });

    // Bruno devolve EX-21 (emprestado no início) -> promove Diego (último da fila), sem mais espera depois dele
    await mediator.send(returnCopy, { barcode: cReservedWork1.barcode }, { principal: lib });
    clock.advanceDays(5);
    const expiredLast = await mediator.send(expireHold, { holdId: holdDiego.id, version: 2 }, { principal: lib });
    expect(expiredLast.expiredHold.status).toBe("expired");
    expect(expiredLast.copy.status).toBe("available");
    expect(expiredLast.promotedHold).toBeNull();
    expect(audit.events.at(-1)).toMatchObject({
      action: "hold.expired",
      changes: { copyStatus: "available", promotedHoldId: null },
    });

    // Quando Bruno devolve EX-20 agora sem fila, exemplar volta a available
    const finalReturn = await mediator.send(returnCopy, { barcode: "EX-20" }, { principal: lib });
    expect(finalReturn.copy.status).toBe("available");
    expect(finalReturn.assignedHold).toBeNull();

    // Obra 2 só com exemplar retired tem canPlaceHold === false
    const retiredOnlyCopy = await mediator.send(registerCopy, { workId: work2.id, barcode: "EX-W2" }, { principal: lib });
    await mediator.send(retireCopy, { copyId: retiredOnlyCopy.id, version: 1 }, { principal: lib });
    const w2Av = await mediator.send(availability, { workId: work2.id }, { principal: ana });
    expect(w2Av.totalCopies).toBe(1);
    expect(w2Av.retiredCopies).toBe(1);
    expect(w2Av.canPlaceHold).toBe(false);

    // Fallback de título ausente no catálogo em withdrawHold / expireHold / renewLoan / retireCopy
    const lFallback = await mediator.send(
      lendCopy,
      { studentRegistration: "2026-0001", barcode: "EX-20" },
      { principal: lib },
    );
    works.delete(work1.id);
    const renewedFallback = await mediator.send(
      renewLoan,
      { loanId: lFallback.id, version: 1 },
      { principal: lib },
    );
    expect(renewedFallback.workTitle).toBe("Obra não identificada");

    const retiredFallback = await mediator.send(
      retireCopy,
      { copyId: cReservedWork1.id, version: expiredLast.copy.version },
      { principal: lib },
    );
    expect(retiredFallback.workTitle).toBe("Obra não identificada");
  });

  test("trata remoção concorrente entre prepare e handle (TOCTOU) sem mascarar erros", async () => {
    const { deps, repo, work1 } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const lib = aPrincipal({ role: "librarian" });
    const audit = new InMemoryAuditRecorder();
    let onBeforeWrite: (() => void) | undefined;

    const toctouMediator = new Mediator({
      runUnitOfWork: async (_scope, fn, opts) => {
        if (!opts?.readOnly && onBeforeWrite) {
          onBeforeWrite();
        }
        return fn({} as Kysely<unknown>);
      },
      writeAudit: audit.record,
    });

    const registerCopy = createRegisterCopyHandler(deps);
    const lendCopy = createLendCopyHandler(deps);
    const returnCopy = createReturnCopyHandler(deps);
    const retireCopy = createRetireCopyHandler(deps);
    const renewLoan = createRenewLoanHandler(deps);
    const withdrawHold = createWithdrawReservedCopyHandler(deps);
    const expireHold = createExpireHoldHandler(deps);
    const placeHold = createPlaceHoldHandler(deps);

    const copyA = await toctouMediator.send(registerCopy, { workId: work1.id, barcode: "EX-90" }, { principal: lib });

    // 1. Exemplar removido entre prepare e handle de lendCopy -> not-found
    onBeforeWrite = () => {
      repo.copies.delete(copyA.id);
    };
    await expect(
      toctouMediator.send(lendCopy, { studentRegistration: "2026-0001", barcode: "EX-90" }, { principal: lib }),
    ).rejects.toMatchObject({
      code: "not-found",
      detail: "Exemplar com código de barras 'EX-90' não encontrado.",
    });

    // Restaura exemplar para testar returnCopy, retireCopy e renewLoan TOCTOU
    onBeforeWrite = undefined;
    const copyB = await toctouMediator.send(registerCopy, { workId: work1.id, barcode: "EX-91" }, { principal: lib });
    const loanB = await toctouMediator.send(
      lendCopy,
      { studentRegistration: "2026-0001", barcode: "EX-91" },
      { principal: lib },
    );

    // Reserva na obra 1 antes da remoção concorrente
    const bruno = aPrincipal({ role: "student", studentRegistration: "2026-0002" });
    const holdB = await toctouMediator.send(placeHold, { workId: work1.id }, { principal: bruno });

    onBeforeWrite = () => {
      repo.loans.delete(loanB.id);
    };
    await expect(
      toctouMediator.send(renewLoan, { loanId: loanB.id, version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Empréstimo não encontrado." });

    // Devolve EX-91 mas empréstimo sumiu no banco -> no-active-loan
    await expect(toctouMediator.send(returnCopy, { barcode: "EX-91" }, { principal: lib })).rejects.toMatchObject({
      code: "no-active-loan",
      detail: "Não há empréstimo em aberto para o exemplar 'EX-91'.",
    });

    // Restaura loan e deleta student para cobrir internal-error de integridade em returnCopy / renewLoan
    repo.loans.set(loanB.id, loanB);
    onBeforeWrite = () => {
      repo.students.delete(loanB.studentId);
    };
    await expect(
      toctouMediator.send(renewLoan, { loanId: loanB.id, version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "internal-error", detail: "Registro vinculado ao empréstimo não encontrado." });
    await expect(toctouMediator.send(returnCopy, { barcode: "EX-91" }, { principal: lib })).rejects.toMatchObject({
      code: "internal-error",
      detail: "Aluno vinculado ao empréstimo não encontrado.",
    });

    // Reserva removida entre prepare e handle de withdrawHold / expireHold -> not-found
    onBeforeWrite = () => {
      repo.holds.delete(holdB.id);
    };
    await expect(
      toctouMediator.send(withdrawHold, { holdId: holdB.id, version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });
    await expect(
      toctouMediator.send(expireHold, { holdId: holdB.id, version: 1 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });

    // Exemplar removido entre prepare e handle de returnCopy / retireCopy -> not-found
    onBeforeWrite = () => {
      repo.copies.delete(copyB.id);
    };
    await expect(toctouMediator.send(returnCopy, { barcode: "EX-91" }, { principal: lib })).rejects.toMatchObject({
      code: "not-found",
      detail: "Exemplar com código de barras 'EX-91' não encontrado.",
    });
    await expect(
      toctouMediator.send(retireCopy, { copyId: copyB.id, version: 2 }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Exemplar não encontrado." });

    expect(holdB.status).toBe("waiting");
  });
});

const PURCHASE_ORDER_ID = "0193b2c0-0000-7000-8000-00000000a001";
const RECEIPT_ID = "0193b2c0-0000-7000-8000-00000000a002";

function aCopiesReceivedEvent(
  copies: CopiesReceivedEventV1["copies"],
  overrides: Partial<CopiesReceivedEventV1> = {},
): CopiesReceivedEventV1 {
  return {
    eventId: newUuidV7(),
    schemaVersion: 1,
    occurredAt: "2026-12-21T09:59:00.000Z",
    purchaseOrderId: PURCHASE_ORDER_ID,
    receiptId: RECEIPT_ID,
    copies,
    ...overrides,
  };
}

/**
 * Obra 1 com o único exemplar (`EMP-01`) emprestado a Diego e a fila de reservas `waiting` na ordem pedida,
 * uma por segundo (a primeira é a mais antiga). O relógio fica parado em 2026-12-21T10:00:00Z para o registro.
 */
async function harnessWithQueue(registrations: readonly string[]) {
  const harness = buildTestHarness("2026-12-21T09:00:00.000Z");
  const { deps, mediator, clock, work1 } = harness;
  const lib = aPrincipal({ role: "librarian" });
  const registry = deps.academicRegistry as InMemoryAcademicRegistry;
  registry.putRawRecord({
    ra: "2026-0004",
    nome_civil: "Diego Ferreira",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "diego@alu.edu.br",
  });
  registry.putRawRecord({
    ra: "2026-0005",
    nome_civil: "Elisa Rocha",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "elisa@alu.edu.br",
  });

  await mediator.send(createRegisterCopyHandler(deps), { workId: work1.id, barcode: "EMP-01" }, { principal: lib });
  await mediator.send(
    createLendCopyHandler(deps),
    { studentRegistration: "2026-0004", barcode: "EMP-01" },
    { principal: lib },
  );
  const placeHold = createPlaceHoldHandler(deps);
  const holds = [];
  for (const [position, studentRegistration] of registrations.entries()) {
    clock.setNow(`2026-12-21T09:30:0${position}.000Z`);
    holds.push(await mediator.send(placeHold, { workId: work1.id, studentRegistration }, { principal: lib }));
  }
  clock.setNow("2026-12-21T10:00:00.000Z");
  return { ...harness, holds, auditBefore: harness.audit.events.length };
}

/** Mediador em memória com transação simulada: se o caso de uso falhar, exemplares e reservas voltam ao que eram. */
function aTransactionalMediator(repo: InMemoryCirculationRepository, audit: InMemoryAuditRecorder): Mediator {
  return new Mediator({
    runUnitOfWork: async (_scope, fn) => {
      const copies = new Map(repo.copies);
      const holds = new Map(repo.holds);
      try {
        return await fn({} as Kysely<unknown>);
      } catch (error) {
        repo.copies.clear();
        for (const [id, copy] of copies) repo.copies.set(id, copy);
        repo.holds.clear();
        for (const [id, hold] of holds) repo.holds.set(id, hold);
        throw error;
      }
    },
    writeAudit: audit.record,
  });
}

describe("Assinante do CopiesReceived v1: registra os exemplares recebidos e atende a fila (spec 006 História 4)", () => {
  test("[4.1] obra sem reserva waiting: os 2 exemplares nascem available, cada um audita copy.registered com source acquisition e nenhum aviso sai", async () => {
    const { deps, mediator, audit, repo, work2, deliveredNewCopyEvents } = buildTestHarness("2026-12-21T10:00:00.000Z");
    const registerReceived = createRegisterReceivedCopiesHandler(deps);
    expect(registerReceived.name).toBe("circulation.register-received-copies");
    expect(registerReceived.readOnly).toBeUndefined();

    const result = await mediator.send(
      registerReceived,
      aCopiesReceivedEvent([
        { workId: work2.id, barcode: "AQ-0001" },
        { workId: work2.id, barcode: "AQ-0002" },
      ]),
    );

    expect(result.skippedBarcodes).toEqual([]);
    expect(result.registered.map((copy) => [copy.barcode, copy.status, copy.workId, copy.workTitle])).toEqual([
      ["AQ-0001", "available", work2.id, "Clean Architecture"],
      ["AQ-0002", "available", work2.id, "Clean Architecture"],
    ]);
    const stored = [...repo.copies.values()];
    expect(stored.map((copy) => [copy.barcode.value, copy.status, copy.workId, copy.version])).toEqual([
      ["AQ-0001", "available", work2.id, 1],
      ["AQ-0002", "available", work2.id, 1],
    ]);
    expect(audit.events).toEqual(
      result.registered.map((copy) => ({
        action: "copy.registered",
        resourceType: "copy",
        resourceId: copy.id,
        actorId: null,
        actorRole: null,
        changes: {
          workId: work2.id,
          barcode: copy.barcode,
          status: "available",
          assignedHoldId: null,
          source: "acquisition",
          purchaseOrderId: PURCHASE_ORDER_ID,
          receiptId: RECEIPT_ID,
        },
      })),
    );
    expect(deliveredNewCopyEvents).toEqual([]);
  });

  test("[4.2] fila com A (mais antiga) e B: o exemplar nasce reserved, A fica ready por exatamente 3 dias, B continua waiting e A é avisado depois do COMMIT", async () => {
    const { deps, mediator, audit, repo, work1, holds, auditBefore, deliveredNewCopyEvents } = await harnessWithQueue([
      "2026-0001",
      "2026-0002",
    ]);
    const [holdA, holdB] = holds;

    const result = await mediator.send(
      createRegisterReceivedCopiesHandler(deps),
      aCopiesReceivedEvent([{ workId: work1.id, barcode: "AQ-0101" }]),
    );

    const [copy] = result.registered;
    expect(copy).toMatchObject({ barcode: "AQ-0101", status: "reserved", version: 1, workTitle: "Domain-Driven Design" });
    expect(repo.holds.get(holdA!.id)).toMatchObject({
      status: "ready",
      assignedCopyId: copy!.id,
      expiresAt: "2026-12-24T10:00:00.000Z",
      version: 2,
    });
    expect(repo.holds.get(holdB!.id)).toMatchObject({ status: "waiting", assignedCopyId: null, expiresAt: null });
    expect(audit.events.slice(auditBefore)).toEqual([
      expect.objectContaining({
        action: "copy.registered",
        resourceId: copy!.id,
        changes: expect.objectContaining({ status: "reserved", assignedHoldId: holdA!.id, source: "acquisition" }),
      }),
    ]);

    expect(deliveredNewCopyEvents).toHaveLength(1);
    const notice = NewCopyReservedEventV1Schema.parse(deliveredNewCopyEvents[0]);
    expect(notice).toEqual({
      eventId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      schemaVersion: 1,
      occurredAt: "2026-12-21T10:00:00.000Z",
      copyId: copy!.id,
      barcode: "AQ-0101",
      workId: work1.id,
      workTitle: "Domain-Driven Design",
      assignedHold: {
        holdId: holdA!.id,
        studentId: holdA!.studentId,
        studentRegistration: "2026-0001",
        recipientEmail: "ana@alu.edu.br",
        expiresAt: "2026-12-24T10:00:00.000Z",
      },
    });
  });

  test("[4.3] na ordem do evento: com 1 reserva e 2 exemplares o segundo nasce available; com 3 reservas e 2 exemplares a terceira continua waiting", async () => {
    const oneHold = await harnessWithQueue(["2026-0001"]);
    const first = await oneHold.mediator.send(
      createRegisterReceivedCopiesHandler(oneHold.deps),
      aCopiesReceivedEvent([
        { workId: oneHold.work1.id, barcode: "AQ-0202" },
        { workId: oneHold.work1.id, barcode: "AQ-0201" },
      ]),
    );
    expect(first.registered.map((copy) => [copy.barcode, copy.status])).toEqual([
      ["AQ-0202", "reserved"],
      ["AQ-0201", "available"],
    ]);
    expect(oneHold.repo.holds.get(oneHold.holds[0]!.id)?.assignedCopyId).toBe(first.registered[0]!.id);
    expect(oneHold.deliveredNewCopyEvents.map((event) => event.barcode)).toEqual(["AQ-0202"]);

    const threeHolds = await harnessWithQueue(["2026-0001", "2026-0002", "2026-0005"]);
    const [holdA, holdB, holdE] = threeHolds.holds;
    const second = await threeHolds.mediator.send(
      createRegisterReceivedCopiesHandler(threeHolds.deps),
      aCopiesReceivedEvent([
        { workId: threeHolds.work1.id, barcode: "AQ-0301" },
        { workId: threeHolds.work1.id, barcode: "AQ-0302" },
      ]),
    );
    expect(second.registered.map((copy) => copy.status)).toEqual(["reserved", "reserved"]);
    expect(threeHolds.repo.holds.get(holdA!.id)).toMatchObject({ status: "ready", assignedCopyId: second.registered[0]!.id });
    expect(threeHolds.repo.holds.get(holdB!.id)).toMatchObject({ status: "ready", assignedCopyId: second.registered[1]!.id });
    expect(threeHolds.repo.holds.get(holdE!.id)).toMatchObject({ status: "waiting", assignedCopyId: null });
    expect(
      threeHolds.deliveredNewCopyEvents.map((event) => [event.barcode, event.assignedHold.studentRegistration]),
    ).toEqual([
      ["AQ-0301", "2026-0001"],
      ["AQ-0302", "2026-0002"],
    ]);
  });

  test("[4.4] a reentrega do evento (ou outro evento com código já registrado) não duplica Copy, não muda Hold e não avisa de novo", async () => {
    const { deps, mediator, audit, repo, work1, holds, deliveredNewCopyEvents } = await harnessWithQueue([
      "2026-0001",
      "2026-0002",
    ]);
    const registerReceived = createRegisterReceivedCopiesHandler(deps);
    const event = aCopiesReceivedEvent([{ workId: work1.id, barcode: "AQ-0401" }]);

    await mediator.send(registerReceived, event);
    const copiesAfterFirst = new Map(repo.copies);
    const holdsAfterFirst = new Map(repo.holds);
    const auditAfterFirst = audit.events.length;

    const again = await mediator.send(registerReceived, event);
    expect(again).toEqual({ registered: [], skippedBarcodes: ["AQ-0401"] });
    expect(repo.copies).toEqual(copiesAfterFirst);
    expect(repo.holds).toEqual(holdsAfterFirst);
    expect(audit.events).toHaveLength(auditAfterFirst);
    expect(deliveredNewCopyEvents).toHaveLength(1);

    // Outro evento: EMP-01 já existe na Circulação (emprestado) e é ignorado; o código novo atende B
    const other = await mediator.send(
      registerReceived,
      aCopiesReceivedEvent([
        { workId: work1.id, barcode: "EMP-01" },
        { workId: work1.id, barcode: "AQ-0402" },
        { workId: work1.id, barcode: "AQ-0402" },
      ]),
    );
    expect(other.skippedBarcodes).toEqual(["EMP-01", "AQ-0402"]);
    expect(other.registered.map((copy) => [copy.barcode, copy.status])).toEqual([["AQ-0402", "reserved"]]);
    expect([...repo.copies.values()].filter((copy) => copy.barcode.value === "EMP-01")).toMatchObject([
      { status: "on-loan" },
    ]);
    expect(repo.copies.size).toBe(3);
    expect(repo.holds.get(holds[1]!.id)).toMatchObject({ status: "ready", assignedCopyId: other.registered[0]!.id });
    expect(deliveredNewCopyEvents.map((delivered) => delivered.barcode)).toEqual(["AQ-0401", "AQ-0402"]);
  });

  test("[4.4] cadastro manual do mesmo código que vence no meio do caminho: o assinante ignora o código, não atende a fila e não avisa ninguém", async () => {
    const { deps, mediator, audit, repo, work1, holds, deliveredNewCopyEvents } = await harnessWithQueue(["2026-0001"]);
    const registerReceived = createRegisterReceivedCopiesHandler(deps);

    // Entre a leitura da fila e o INSERT do assinante, o cadastro manual grava o mesmo código
    const insertCopyIfAbsent = repo.insertCopyIfAbsent.bind(repo);
    repo.insertCopyIfAbsent = async (copy) => {
      await repo.insertCopy(Copy.register({ workId: copy.workId, barcode: copy.barcode.value }, copy.createdAt).props);
      return insertCopyIfAbsent(copy);
    };
    const auditBefore = audit.events.length;

    const result = await mediator.send(
      registerReceived,
      aCopiesReceivedEvent([{ workId: work1.id, barcode: "AQ-0450" }]),
    );

    expect(result).toEqual({ registered: [], skippedBarcodes: ["AQ-0450"] });
    expect([...repo.copies.values()].filter((copy) => copy.barcode.value === "AQ-0450")).toMatchObject([
      { status: "available" },
    ]);
    expect(repo.holds.get(holds[0]!.id)).toMatchObject({ status: "waiting", assignedCopyId: null });
    expect(audit.events).toHaveLength(auditBefore);
    expect(deliveredNewCopyEvents).toEqual([]);
  });

  test("[4.5] evento com schemaVersion 2 ou campo fora do contrato é rejeitado com validation-error e nada é gravado", async () => {
    const { deps, mediator, audit, repo, work1, deliveredNewCopyEvents } = buildTestHarness("2026-12-21T10:00:00.000Z");
    const registerReceived = createRegisterReceivedCopiesHandler(deps);
    const copies = [{ workId: work1.id, barcode: "AQ-0501" }];

    const v2 = { ...aCopiesReceivedEvent(copies), schemaVersion: 2 } as unknown as CopiesReceivedEventV1;
    await expect(mediator.send(registerReceived, v2)).rejects.toMatchObject({ code: "validation-error" });
    const extra = { ...aCopiesReceivedEvent(copies), supplierName: "Livraria Central" } as unknown as CopiesReceivedEventV1;
    await expect(mediator.send(registerReceived, extra)).rejects.toMatchObject({ code: "validation-error" });

    expect(repo.copies.size).toBe(0);
    expect(audit.events).toEqual([]);
    expect(deliveredNewCopyEvents).toEqual([]);
  });

  test("[4.6] falha ao gravar o segundo exemplar: a transação aborta inteira, nenhum Hold muda, ninguém é avisado; a reentrega registra os dois", async () => {
    const { deps, repo, work1, holds, deliveredNewCopyEvents } = await harnessWithQueue(["2026-0001"]);
    const audit = new InMemoryAuditRecorder();
    const mediator = aTransactionalMediator(repo, audit);
    const registerReceived = createRegisterReceivedCopiesHandler(deps);
    const event = aCopiesReceivedEvent([
      { workId: work1.id, barcode: "AQ-0601" },
      { workId: work1.id, barcode: "AQ-0602" },
    ]);
    const holdsBefore = new Map(repo.holds);

    const insertCopyIfAbsent = repo.insertCopyIfAbsent.bind(repo);
    repo.insertCopyIfAbsent = async (copy) => {
      if (copy.barcode.value === "AQ-0602") throw new Error("falha simulada ao gravar o segundo exemplar");
      return insertCopyIfAbsent(copy);
    };
    await expect(mediator.send(registerReceived, event)).rejects.toThrowError(/falha simulada/);

    expect([...repo.copies.values()].map((copy) => copy.barcode.value)).toEqual(["EMP-01"]);
    expect(repo.holds).toEqual(holdsBefore);
    expect(audit.events).toEqual([]);
    expect(deliveredNewCopyEvents).toEqual([]);

    repo.insertCopyIfAbsent = insertCopyIfAbsent;
    const redelivered = await mediator.send(registerReceived, event);
    expect(redelivered.registered.map((copy) => [copy.barcode, copy.status])).toEqual([
      ["AQ-0601", "reserved"],
      ["AQ-0602", "available"],
    ]);
    expect(repo.holds.get(holds[0]!.id)).toMatchObject({ status: "ready", assignedCopyId: redelivered.registered[0]!.id });
    expect(audit.events).toHaveLength(2);
    expect(deliveredNewCopyEvents.map((delivered) => delivered.barcode)).toEqual(["AQ-0601"]);
  });

  test("[4.6] integridade: sem o aluno da reserva promovida, internal-error desfaz o evento inteiro e ninguém é avisado", async () => {
    const { deps, repo, work1, holds, deliveredNewCopyEvents } = await harnessWithQueue(["2026-0001"]);
    const mediator = aTransactionalMediator(repo, new InMemoryAuditRecorder());
    repo.students.delete(holds[0]!.studentId);

    await expect(
      mediator.send(
        createRegisterReceivedCopiesHandler(deps),
        aCopiesReceivedEvent([{ workId: work1.id, barcode: "AQ-0801" }]),
      ),
    ).rejects.toMatchObject({
      code: "internal-error",
      detail: "Aluno da reserva promovida não encontrado.",
    });
    expect(repo.holds.get(holds[0]!.id)).toMatchObject({ status: "waiting", assignedCopyId: null });
    expect([...repo.copies.values()].map((copy) => copy.barcode.value)).toEqual(["EMP-01"]);
    expect(deliveredNewCopyEvents).toEqual([]);
  });

  test("[4.6] corrida: se a reserva lida muda (promovida por uma devolução ou cancelada) antes da gravação, version-conflict desfaz o evento e não sobra exemplar reserved sem reserva", async () => {
    const { deps, repo, work1, holds, deliveredNewCopyEvents } = await harnessWithQueue(["2026-0001"]);
    const mediator = aTransactionalMediator(repo, new InMemoryAuditRecorder());
    // Outra transação mexe na reserva (versão sobe) logo depois de a Circulação lê-la como a primeira da fila
    const findNextWaitingHoldFifo = repo.findNextWaitingHoldFifo.bind(repo);
    repo.findNextWaitingHoldFifo = async (workId) => {
      const read = await findNextWaitingHoldFifo(workId);
      if (read) {
        repo.holds.set(read.id, { ...read, status: "cancelled", version: read.version + 1 });
      }
      return read;
    };

    await expect(
      mediator.send(
        createRegisterReceivedCopiesHandler(deps),
        aCopiesReceivedEvent([{ workId: work1.id, barcode: "AQ-0802" }]),
      ),
    ).rejects.toMatchObject({ code: "version-conflict", status: 409 });
    expect([...repo.copies.values()].map((copy) => copy.barcode.value)).toEqual(["EMP-01"]);
    expect(deliveredNewCopyEvents).toEqual([]);
  });

  test("obra que saiu do Acervo depois do pedido: o exemplar é registrado com o título 'Obra não identificada'", async () => {
    const { deps, mediator, works, work2 } = buildTestHarness("2026-12-21T10:00:00.000Z");
    works.delete(work2.id);

    const result = await mediator.send(
      createRegisterReceivedCopiesHandler(deps),
      aCopiesReceivedEvent([{ workId: work2.id, barcode: "AQ-0701" }]),
    );

    expect(result.registered).toMatchObject([{ barcode: "AQ-0701", status: "available", workTitle: "Obra não identificada" }]);
  });
});

describe("Cadastro manual de exemplar também atende a fila de reserva (spec 006 História 9, ADR-0032)", () => {
  test("[9.1] obra com 1 exemplar emprestado a C e fila A (mais antiga), B: o exemplar cadastrado nasce reserved para A, audita assignedHoldId e avisa A depois do COMMIT", async () => {
    const { deps, mediator, audit, repo, work1, holds, auditBefore, deliveredNewCopyEvents } = await harnessWithQueue([
      "2026-0001",
      "2026-0002",
    ]);
    const [holdA, holdB] = holds;
    const lib = aPrincipal({ role: "librarian" });

    const copy = await mediator.send(
      createRegisterCopyHandler(deps),
      { workId: work1.id, barcode: " doa-0001 " },
      { principal: lib },
    );

    expect(copy).toMatchObject({ barcode: "DOA-0001", status: "reserved", version: 1, workTitle: "Domain-Driven Design" });
    expect(repo.holds.get(holdA!.id)).toMatchObject({
      status: "ready",
      assignedCopyId: copy.id,
      expiresAt: "2026-12-24T10:00:00.000Z",
    });
    expect(repo.holds.get(holdB!.id)).toMatchObject({ status: "waiting", assignedCopyId: null });
    expect(audit.events.slice(auditBefore)).toEqual([
      expect.objectContaining({
        action: "copy.registered",
        resourceType: "copy",
        resourceId: copy.id,
        changes: { workId: work1.id, barcode: "DOA-0001", status: "reserved", assignedHoldId: holdA!.id },
      }),
    ]);
    expect(deliveredNewCopyEvents).toHaveLength(1);
    expect(deliveredNewCopyEvents[0]).toMatchObject({
      copyId: copy.id,
      barcode: "DOA-0001",
      workTitle: "Domain-Driven Design",
      assignedHold: { holdId: holdA!.id, studentRegistration: "2026-0001", recipientEmail: "ana@alu.edu.br" },
    });
  });

  test("[9.2] obra sem reserva waiting: nasce available e ninguém é avisado; código repetido continua barcode-taken sem tocar a fila e obra inexistente, not-found", async () => {
    const { deps, mediator, audit, repo, work1, work2, holds, deliveredNewCopyEvents } = await harnessWithQueue([
      "2026-0001",
    ]);
    const lib = aPrincipal({ role: "librarian" });
    const registerCopy = createRegisterCopyHandler(deps);

    const copy = await mediator.send(registerCopy, { workId: work2.id, barcode: "DOA-0002" }, { principal: lib });
    expect(copy).toMatchObject({ barcode: "DOA-0002", status: "available", workTitle: "Clean Architecture" });
    expect(audit.events.at(-1)).toMatchObject({
      action: "copy.registered",
      resourceId: copy.id,
      changes: { workId: work2.id, barcode: "DOA-0002", status: "available", assignedHoldId: null },
    });
    expect(deliveredNewCopyEvents).toEqual([]);

    // Código já cadastrado na obra com fila: barcode-taken, e a reserva de A continua esperando
    await expect(
      mediator.send(registerCopy, { workId: work1.id, barcode: "emp-01" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "barcode-taken" });
    expect(repo.holds.get(holds[0]!.id)).toMatchObject({ status: "waiting", assignedCopyId: null, version: 1 });
    expect(deliveredNewCopyEvents).toEqual([]);

    await expect(
      mediator.send(registerCopy, { workId: newUuidV7(), barcode: "DOA-0003" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});
