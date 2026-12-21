import { resolve } from "node:path";
import type { CopiesReceivedEventV1 } from "@biblioteca/contract";
import {
  createManagedDatabase,
  type ManagedDatabase,
  Mediator,
  newUuidV7,
  runInUnitOfWork,
} from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { aPrincipal } from "@biblioteca/core/testing";
import { createInProcessCatalogFacade } from "@biblioteca/module-catalog/public";
import { createInProcessConfigHandlers, createInProcessFineRateFacade } from "@biblioteca/module-config/public";
import { createInProcessNoticesFacade, type EmailMessage } from "@biblioteca/module-notices/public";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Copy, type CopyProps } from "../domain/copy.ts";
import { CIRCULATION_SCOPE, type CirculationRepository } from "../domain/ports.ts";
import { Barcode, FixedClock } from "../domain/value-objects.ts";
import { InMemoryAcademicRegistry } from "../infrastructure/academic-translator.ts";
import { ConformistCalendarClient, generateAcademicDaysRange } from "../infrastructure/calendar-client.ts";
import { InMemoryCirculationRepository } from "../infrastructure/in-memory-circulation-repo.ts";
import { KyselyCirculationRepository, kyselyCirculationRepository } from "../infrastructure/kysely-circulation-repo.ts";
import { createInProcessCirculationFacade } from "../public/index.ts";
import { createGetStudentSummaryHandler } from "../slices/get-student-summary/handler.ts";
import { createLendCopyHandler } from "../slices/lend-copy/handler.ts";
import { createPlaceHoldHandler } from "../slices/place-hold/handler.ts";
import { createRegisterCopyHandler } from "../slices/register-copy/handler.ts";
import { createReturnCopyHandler } from "../slices/return-copy/handler.ts";
import type { CirculationDeps } from "../slices/shared.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

async function seedWork(db: ManagedDatabase["db"], title: string, author: string): Promise<string> {
  const id = newUuidV7();
  await runInUnitOfWork(db, { role: "mod_catalog", searchPath: "catalog" }, async (trx) => {
    await sql`
      INSERT INTO catalog.works (id, title, authors, subject, isbn, version)
      VALUES (${id}::uuid, ${title}, ${JSON.stringify([author])}::jsonb, 'Engenharia de Software', NULL, 1)
    `.execute(trx);
  });
  return id;
}

describe("Integração SQL do módulo Circulação (concorrência, atomicidade e fluxos multi-módulo)", () => {
  let managed: ManagedDatabase;

  beforeEach(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterEach(async () => {
    await managed.close();
  });

  test("[4.4] findCopiesByBarcodes devolve só os exemplares já registrados, igual no repositório em memória e no PostgreSQL", async () => {
    const workId = await seedWork(managed.db, "Redes de Computadores", "Andrew Tanenbaum");
    const t0 = "2026-12-21T10:00:00.000Z";

    const exercise = async (repo: CirculationRepository) => {
      await repo.insertCopy(Copy.register({ workId, barcode: "BUS-01" }, t0).props);
      await repo.insertCopy(Copy.registerReserved({ workId, barcode: "BUS-02" }, t0).props);
      await repo.insertCopy(Copy.register({ workId, barcode: "BUS-03" }, t0).props);

      const found = await repo.findCopiesByBarcodes([
        Barcode.of("bus-02"),
        Barcode.of("BUS-01"),
        Barcode.of("BUS-404"),
        Barcode.of("BUS-01"),
      ]);
      const none = await repo.findCopiesByBarcodes([]);
      return {
        found: found.map((c) => ({ barcode: c.barcode.value, status: c.status, workId: c.workId })).sort((a, b) =>
          a.barcode.localeCompare(b.barcode),
        ),
        none,
      };
    };

    const expected = {
      found: [
        { barcode: "BUS-01", status: "available", workId },
        { barcode: "BUS-02", status: "reserved", workId },
      ],
      none: [],
    };
    expect(await exercise(new InMemoryCirculationRepository())).toEqual(expected);
    expect(
      await runInUnitOfWork(managed.db, CIRCULATION_SCOPE, (trx) => exercise(kyselyCirculationRepository(trx))),
    ).toEqual(expected);
  });

  test("[4.4] insertCopyIfAbsent grava o exemplar novo e devolve null, sem erro, para um código já cadastrado; insertCopy continua recusando com barcode-taken (memória e PostgreSQL)", async () => {
    const workId = await seedWork(managed.db, "Sistemas Distribuídos", "Andrew Tanenbaum");
    const t0 = "2026-12-21T10:00:00.000Z";

    const exercise = async (repo: CirculationRepository) => {
      const first = await repo.insertCopyIfAbsent(Copy.register({ workId, barcode: "ABS-01" }, t0).props);
      // Mesmo código (em outra caixa), com outro id e outro status: não grava nada e não falha
      const again = await repo.insertCopyIfAbsent(Copy.registerReserved({ workId, barcode: "abs-01" }, t0).props);
      const manual = await repo.insertCopy(Copy.register({ workId, barcode: "ABS-02" }, t0).props).then(
        () => "ok",
        (error: unknown) => error,
      );
      const stored = await repo.findCopiesByBarcodes([Barcode.of("ABS-01"), Barcode.of("ABS-02")]);
      // Por último: no PostgreSQL a violação de unicidade aborta a transação
      const manualAgain = await repo.insertCopy(Copy.register({ workId, barcode: "ABS-02" }, t0).props).then(
        () => "ok",
        (error: unknown) => error,
      );
      return {
        first: first && { barcode: first.barcode.value, status: first.status, version: first.version },
        again,
        manual,
        manualAgain: (manualAgain as { code?: string }).code,
        stored: stored.map((c) => [c.barcode.value, c.status]).sort(),
      };
    };

    const expected = {
      first: { barcode: "ABS-01", status: "available", version: 1 },
      again: null,
      manual: "ok",
      manualAgain: "barcode-taken",
      stored: [
        ["ABS-01", "available"],
        ["ABS-02", "available"],
      ],
    };
    expect(await exercise(new InMemoryCirculationRepository())).toEqual(expected);
    expect(
      await runInUnitOfWork(managed.db, CIRCULATION_SCOPE, (trx) => exercise(kyselyCirculationRepository(trx))),
    ).toEqual(expected);
  });

  test("[1.6] duas chamadas concorrentes lendCopy para o mesmo exemplar: apenas uma vence", async () => {
    const mediator = new Mediator({ db: managed.db });
    const lib = aPrincipal({ role: "librarian" });
    const clock = new FixedClock("2026-11-10T10:00:00.000Z");

    const workId = await seedWork(managed.db, "Concorrência em Bancos", "Martin Kleppmann");

    const deps: CirculationDeps = {
      catalog: createInProcessCatalogFacade(managed.db),
      config: createInProcessFineRateFacade(managed.db),
      notices: createInProcessNoticesFacade(mediator, { send: async () => undefined }),
      academicRegistry: new InMemoryAcademicRegistry(),
      calendar: new ConformistCalendarClient({ dias_letivos: generateAcademicDaysRange(2026, 2027) }),
      clock,
    };

    await mediator.send(createRegisterCopyHandler(deps), { workId, barcode: "CONC-01" }, { principal: lib });

    const lend = createLendCopyHandler(deps);
    const results = await Promise.allSettled([
      mediator.send(lend, { studentRegistration: "2026-0001", barcode: "CONC-01" }, { principal: lib }),
      mediator.send(lend, { studentRegistration: "2026-0002", barcode: "CONC-01" }, { principal: lib }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  test("[1.2] [RN-02] dois pedidos ao mesmo tempo para o aluno com 2 em aberto: a versão do Student barra o segundo, que refaz e é recusado", async () => {
    const mediator = new Mediator({ db: managed.db });
    const lib = aPrincipal({ role: "librarian" });
    const clock = new FixedClock("2026-11-10T10:00:00.000Z");
    const workId = await seedWork(managed.db, "Domain-Driven Design", "Eric Evans");

    const deps: CirculationDeps = {
      catalog: createInProcessCatalogFacade(managed.db),
      config: createInProcessFineRateFacade(managed.db),
      notices: createInProcessNoticesFacade(mediator, { send: async () => undefined }),
      academicRegistry: new InMemoryAcademicRegistry(),
      calendar: new ConformistCalendarClient({ dias_letivos: generateAcademicDaysRange(2026, 2027) }),
      clock,
    };
    const register = createRegisterCopyHandler(deps);
    const lend = createLendCopyHandler(deps);
    for (const barcode of ["AGR-1", "AGR-2", "AGR-3", "AGR-4"]) {
      await mediator.send(register, { workId, barcode }, { principal: lib });
    }
    const totemCopy = await runInUnitOfWork(managed.db, CIRCULATION_SCOPE, (trx) =>
      kyselyCirculationRepository(trx).findCopyByBarcode(Barcode.of("AGR-4")),
    );
    await mediator.send(lend, { studentRegistration: "2026-0001", barcode: "AGR-1" }, { principal: lib });
    const second = await mediator.send(lend, { studentRegistration: "2026-0001", barcode: "AGR-2" }, { principal: lib });

    // O totem lê o Student: 2 em aberto
    const readByTotem = await runInUnitOfWork(managed.db, CIRCULATION_SCOPE, (trx) =>
      kyselyCirculationRepository(trx).loadStudent(second.studentId),
    );
    expect(readByTotem?.openLoans).toHaveLength(2);

    // O balcão empresta o 3º antes de o totem gravar: a versão do Student sobe
    await mediator.send(lend, { studentRegistration: "2026-0001", barcode: "AGR-3" }, { principal: lib });

    // O totem pede à raiz com o que leu (2 em aberto, a raiz aceita) e tenta gravar com a versão lida: recusado
    const byTotem = readByTotem!.borrow(
      { copyId: totemCopy!.id, workId, loanDate: "2026-11-10", dueDate: "2026-11-30" },
      clock.nowIso(),
    );
    await expect(
      runInUnitOfWork(managed.db, CIRCULATION_SCOPE, (trx) =>
        kyselyCirculationRepository(trx).saveStudent(byTotem.student, readByTotem!.props.version),
      ),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: readByTotem!.props.version + 1 });

    // Nada muda: continuam 3 em aberto; o totem refaz, a raiz conta 3 e recusa
    const afterConflict = await runInUnitOfWork(managed.db, CIRCULATION_SCOPE, (trx) =>
      kyselyCirculationRepository(trx).loadStudent(second.studentId),
    );
    expect(afterConflict?.openLoans).toHaveLength(3);
    await expect(
      mediator.send(lend, { studentRegistration: "2026-0001", barcode: "AGR-4" }, { principal: lib }),
    ).rejects.toMatchObject({ code: "loan-limit-reached" });
  });

  test("[2.2] [1.3 spec 004] [1.5 spec 005] falha ao gravar multa faz rollback total e preserva afterCommit; tarifa antiga fica imutável", async () => {
    const sentMessages: EmailMessage[] = [];
    const emailSender = {
      send: async (msg: EmailMessage) => {
        sentMessages.push(msg);
      },
    };
    const mediator = new Mediator({ db: managed.db });
    const lib = aPrincipal({ role: "librarian" });
    const bruno = aPrincipal({ role: "student", studentRegistration: "2026-0002" });
    const clock = new FixedClock("2026-11-10T10:00:00.000Z");

    const workId = await seedWork(managed.db, "Refactoring", "Martin Fowler");

    const baseDeps: CirculationDeps = {
      catalog: createInProcessCatalogFacade(managed.db),
      config: createInProcessFineRateFacade(managed.db),
      notices: createInProcessNoticesFacade(mediator, emailSender),
      academicRegistry: new InMemoryAcademicRegistry(),
      calendar: new ConformistCalendarClient({ dias_letivos: generateAcademicDaysRange(2026, 2027) }),
      clock,
    };

    await mediator.send(createRegisterCopyHandler(baseDeps), { workId, barcode: "REF-01" }, { principal: lib });
    const loan1 = await mediator.send(
      createLendCopyHandler(baseDeps),
      { studentRegistration: "2026-0001", barcode: "REF-01" },
      { principal: lib },
    );

    // Bruno reserva para forçar também tentativa de agendar afterCommit caso a transação não falhasse
    await mediator.send(createPlaceHoldHandler(baseDeps), { workId }, { principal: bruno });

    // Avança 2 dias após o vencimento
    clock.setNow(`${loan1.dueDate}T12:00:00.000Z`);
    clock.advanceDays(2);

    // Repositório que falha exatamente ao tentar inserir a multa (após UPDATE loan -> returned)
    const failingDeps: CirculationDeps = {
      ...baseDeps,
      repositoryFor: (trx) => {
        const inner = kyselyCirculationRepository(trx);
        return {
          ...inner,
          insertFine: async () => {
            throw new Error("falha simulada ao gravar multa");
          },
          upsertStudentFromAcademic: (a, t) => inner.upsertStudentFromAcademic(a, t),
          findStudentById: (id) => inner.findStudentById(id),
          findStudentByRegistration: (reg) => inner.findStudentByRegistration(reg),
          loadStudent: (sid) => inner.loadStudent(sid),
          saveStudent: (st, v) => inner.saveStudent(st, v),
          insertCopy: (c) => inner.insertCopy(c),
          insertCopyIfAbsent: (c) => inner.insertCopyIfAbsent(c),
          findCopyById: (id) => inner.findCopyById(id),
          findCopiesByIds: (ids) => inner.findCopiesByIds(ids),
          findCopyByBarcode: (b) => inner.findCopyByBarcode(b),
          findCopiesByBarcodes: (bs) => inner.findCopiesByBarcodes(bs),
          updateCopyWithVersion: (c, v) => inner.updateCopyWithVersion(c, v),
          listCopies: (f) => inner.listCopies(f),
          countByWork: (w) => inner.countByWork(w),
          findLoanById: (id) => inner.findLoanById(id),
          findOpenLoanByCopyId: (cid) => inner.findOpenLoanByCopyId(cid),
          updateLoanWithVersion: (l, v) => inner.updateLoanWithVersion(l, v),
          listOpenLoansByStudent: (sid) => inner.listOpenLoansByStudent(sid),
          findFineById: (fid) => inner.findFineById(fid),
          updateFineWithVersion: (f, v) => inner.updateFineWithVersion(f, v),
          listFinesByStudent: (sid) => inner.listFinesByStudent(sid),
          insertHold: (h) => inner.insertHold(h),
          findHoldById: (hid) => inner.findHoldById(hid),
          updateHoldWithVersion: (h, v) => inner.updateHoldWithVersion(h, v),
          hasActiveHold: (sid, wid) => inner.hasActiveHold(sid, wid),
          hasWaitingHoldForWork: (wid) => inner.hasWaitingHoldForWork(wid),
          findNextWaitingHoldFifo: (wid) => inner.findNextWaitingHoldFifo(wid),
          listActiveHoldsByStudent: (sid) => inner.listActiveHoldsByStudent(sid),
          listHoldsByStudent: (sid) => inner.listHoldsByStudent(sid),
        };
      },
    };

    await expect(
      mediator.send(createReturnCopyHandler(failingDeps), { barcode: "REF-01" }, { principal: lib }),
    ).rejects.toThrowError(/falha simulada/);

    // Prova que o empréstimo continua open e NENHUM e-mail foi enviado pós-rollback!
    expect(sentMessages).toHaveLength(0);
    const summaryDuringRollback = await mediator.send(
      createGetStudentSummaryHandler(baseDeps),
      { registration: "2026-0001" },
      { principal: lib },
    );
    expect(summaryDuringRollback.openLoans).toHaveLength(1);
    expect(summaryDuringRollback.fines).toHaveLength(0);

    // Agora devolve sem falha usando tarifa inicial de 100 centavos/dia -> gera multa de 200 centavos e envia 1 e-mail para Bruno
    const res1 = await mediator.send(createReturnCopyHandler(baseDeps), { barcode: "REF-01" }, { principal: lib });
    expect(res1.fine?.dailyRateCents).toBe(100);
    expect(res1.fine?.amountCents).toBe(200);
    expect(res1.assignedHold?.status).toBe("ready");
    expect(sentMessages).toHaveLength(1);

    // Atualiza tarifa diária no Config para 250 centavos/dia e garante que a multa anterior de Ana continuou 200 centavos
    const { updateFineRate } = createInProcessConfigHandlers();
    await mediator.send(updateFineRate, { dailyRateCents: 250, version: 1 }, { principal: lib });

    const anaSummaryAfterConfig = await mediator.send(
      createGetStudentSummaryHandler(baseDeps),
      { registration: "2026-0001" },
      { principal: lib },
    );
    expect(anaSummaryAfterConfig.fines[0]?.dailyRateCents).toBe(100);
    expect(anaSummaryAfterConfig.fines[0]?.amountCents).toBe(200);
    expect(CIRCULATION_SCOPE.role).toBe("mod_circulation");
  });

  /** Obra com o único exemplar (`EMP-01`) emprestado a Bruno e Ana na fila; e-mails e Avisos reais. */
  async function aWorkWithAnaWaiting() {
    const sentMessages: EmailMessage[] = [];
    const mediator = new Mediator({ db: managed.db });
    const lib = aPrincipal({ role: "librarian" });
    const clock = new FixedClock("2026-12-21T09:00:00.000Z");
    const workId = await seedWork(managed.db, "Sistemas Distribuídos", "Maarten van Steen");
    const deps: CirculationDeps = {
      catalog: createInProcessCatalogFacade(managed.db),
      config: createInProcessFineRateFacade(managed.db),
      notices: createInProcessNoticesFacade(mediator, {
        send: async (message) => {
          sentMessages.push(message);
        },
      }),
      academicRegistry: new InMemoryAcademicRegistry(),
      calendar: new ConformistCalendarClient({ dias_letivos: generateAcademicDaysRange(2026, 2027) }),
      clock,
    };
    await mediator.send(createRegisterCopyHandler(deps), { workId, barcode: "EMP-01" }, { principal: lib });
    await mediator.send(createLendCopyHandler(deps), { studentRegistration: "2026-0002", barcode: "EMP-01" }, { principal: lib });
    await mediator.send(createPlaceHoldHandler(deps), { workId, studentRegistration: "2026-0001" }, { principal: lib });
    clock.setNow("2026-12-21T10:00:00.000Z");

    const anaSummary = () =>
      mediator.send(createGetStudentSummaryHandler(deps), { registration: "2026-0001" }, { principal: lib });
    const auditOfAcquisition = () =>
      runInUnitOfWork(managed.db, { role: "audit_reader", searchPath: "audit" }, async (trx) => {
        const result = await sql<{ resource_id: string; changes: Record<string, unknown> }>`
          SELECT resource_id, changes FROM audit.events
          WHERE action = 'copy.registered' AND changes->>'source' = 'acquisition'
          ORDER BY id
        `.execute(trx);
        return result.rows;
      });
    const event = (barcodes: readonly string[]): CopiesReceivedEventV1 => ({
      eventId: newUuidV7(),
      schemaVersion: 1,
      occurredAt: "2026-12-21T09:59:00.000Z",
      purchaseOrderId: newUuidV7(),
      receiptId: newUuidV7(),
      copies: barcodes.map((barcode) => ({ workId, barcode })),
    });
    return { mediator, deps, sentMessages, anaSummary, auditOfAcquisition, event };
  }

  test("[4.2] [4.4] [4.5] CirculationFacade em processo: findRegisteredBarcodes lê só o registrado e handleCopiesReceived atende a fila uma vez só", async () => {
    const { mediator, deps, sentMessages, anaSummary, auditOfAcquisition, event } = await aWorkWithAnaWaiting();
    const facade = createInProcessCirculationFacade(mediator, managed.db, deps);

    await expect(facade.findRegisteredBarcodes([])).resolves.toEqual([]);
    await expect(facade.findRegisteredBarcodes(["AQ-0002", "EMP-01", "AQ-0001"])).resolves.toEqual(["EMP-01"]);

    const received = event(["AQ-0001", "AQ-0002"]);
    await expect(facade.handleCopiesReceived(received)).resolves.toBeUndefined();

    await expect(facade.findRegisteredBarcodes(["AQ-0002", "AQ-9999", "AQ-0001"])).resolves.toEqual(["AQ-0002", "AQ-0001"]);
    const summary = await anaSummary();
    expect(summary.holds).toMatchObject([{ status: "ready", assignedBarcode: "AQ-0001", expiresAt: "2026-12-24T10:00:00.000Z" }]);
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toMatchObject({
      to: "ana@alu.edu.br",
      subject: "Exemplar novo reservado para você: Sistemas Distribuídos",
      idempotencyKey: `res-${summary.holds[0]!.id}`,
    });
    const audited = await auditOfAcquisition();
    expect(audited.map((row) => [row.changes.barcode, row.changes.status, row.changes.assignedHoldId])).toEqual([
      ["AQ-0001", "reserved", summary.holds[0]!.id],
      ["AQ-0002", "available", null],
    ]);
    expect(audited[0]?.changes).toMatchObject({ purchaseOrderId: received.purchaseOrderId, receiptId: received.receiptId });

    // [4.4] Reentrega do mesmo evento: nada muda, nenhum e-mail a mais
    await facade.handleCopiesReceived(received);
    expect(await auditOfAcquisition()).toHaveLength(2);
    expect(sentMessages).toHaveLength(1);

    // [4.5] Fora do contrato v1: validation-error antes de qualquer gravação
    const v2 = { ...event(["AQ-0003"]), schemaVersion: 2 } as unknown as CopiesReceivedEventV1;
    await expect(facade.handleCopiesReceived(v2)).rejects.toMatchObject({ code: "validation-error" });
    await expect(facade.findRegisteredBarcodes(["AQ-0003"])).resolves.toEqual([]);
  });

  test("[4.6] falha ao gravar o segundo exemplar no PostgreSQL: nenhum dos dois fica, a reserva não muda e ninguém é avisado; a reentrega registra os dois", async () => {
    const { mediator, deps, sentMessages, anaSummary, auditOfAcquisition, event } = await aWorkWithAnaWaiting();

    class FailingSecondCopyRepository extends KyselyCirculationRepository {
      override async insertCopyIfAbsent(copy: CopyProps): Promise<CopyProps | null> {
        if (copy.barcode.value === "AQ-0602") throw new Error("falha simulada ao gravar o segundo exemplar");
        return super.insertCopyIfAbsent(copy);
      }
    }
    const failing = createInProcessCirculationFacade(mediator, managed.db, {
      ...deps,
      repositoryFor: (trx) => new FailingSecondCopyRepository(trx),
    });
    const facade = createInProcessCirculationFacade(mediator, managed.db, deps);
    const received = event(["AQ-0601", "AQ-0602"]);

    await expect(failing.handleCopiesReceived(received)).rejects.toThrowError(/falha simulada/);

    await expect(facade.findRegisteredBarcodes(["AQ-0601", "AQ-0602"])).resolves.toEqual([]);
    expect((await anaSummary()).holds).toMatchObject([{ status: "waiting", assignedBarcode: null }]);
    expect(await auditOfAcquisition()).toEqual([]);
    expect(sentMessages).toEqual([]);

    await facade.handleCopiesReceived(received);
    await expect(facade.findRegisteredBarcodes(["AQ-0601", "AQ-0602"])).resolves.toEqual(["AQ-0601", "AQ-0602"]);
    expect((await anaSummary()).holds).toMatchObject([{ status: "ready", assignedBarcode: "AQ-0601" }]);
    expect(sentMessages).toHaveLength(1);
  });
});
