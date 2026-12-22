// Caso de uso circulation.return-copy (spec 003 História 2 [2.1]-[2.4], RN-04..RN-08).
import type { FineDto, HoldDto, ReturnCopyRequest, ReturnCopyResultDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Loan } from "../../dominio/emprestimo.ts";
import { Copy } from "../../dominio/exemplar.ts";
import { Fine } from "../../dominio/multa.ts";
import { Barcode, Money } from "../../dominio/objetos-de-valor.ts";
import { CIRCULATION_SCOPE } from "../../dominio/ports.ts";
import {
  buildCopyReturnedEventV1,
  type CirculationDeps,
  promoteOldestWaitingHold,
  resolveClock,
  resolveRepoFactory,
  toCopyDto,
  toFineDto,
  toHoldDto,
  toLoanDto,
} from "../compartilhado.ts";

export interface PreparedReturnCopy {
  readonly dailyRateCents: number;
  readonly workTitle: string;
}

export function createReturnCopyHandler(
  deps: CirculationDeps,
): UseCase<ReturnCopyRequest, ReturnCopyResultDto, PreparedReturnCopy> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulation.return-copy",
    scope: CIRCULATION_SCOPE,
    allowedRoles: ["librarian"],
    prepare: async ({ input, read }) => {
      const barcode = Barcode.of(input.barcode);
      const dailyRateCents = await deps.config.currentDailyRateCents();
      const copy = await read(CIRCULATION_SCOPE, (trx) => repositoryFor(trx).findCopyByBarcode(barcode));
      if (!copy) {
        throw new ProblemError("not-found", {
          detail: `Exemplar com código de barras '${barcode.value}' não encontrado.`,
        });
      }
      const work = await deps.catalog.getWork(copy.workId);
      return {
        dailyRateCents,
        workTitle: work?.title ?? "Obra não identificada",
      };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const barcode = Barcode.of(input.barcode);
      const nowIso = clock.nowIso();
      const todayYmd = clock.todayYmd();

      const copyProps = await repo.findCopyByBarcode(barcode);
      if (!copyProps) {
        throw new ProblemError("not-found", {
          detail: `Exemplar com código de barras '${barcode.value}' não encontrado.`,
        });
      }

      if (copyProps.status !== "on-loan") {
        // Dispara erro padronizado no-active-loan pelo domínio de Copy
        Copy.reconstitute(copyProps).returnToPool(false, nowIso);
      }

      const openLoan = await repo.findOpenLoanByCopyId(copyProps.id);
      if (!openLoan) {
        throw new ProblemError("no-active-loan", {
          detail: `Não há empréstimo em aberto para o exemplar '${barcode.value}'.`,
        });
      }

      const student = await repo.findStudentById(openLoan.studentId);
      if (!student) {
        throw new ProblemError("internal-error", { detail: "Aluno vinculado ao empréstimo não encontrado." });
      }

      const closedLoan = Loan.reconstitute(openLoan).close(todayYmd);
      const savedLoan = await repo.updateLoanWithVersion(closedLoan.props, openLoan.version);

      let savedFineDto: FineDto | null = null;
      const maybeFine = Fine.createIfOverdue({
        studentId: openLoan.studentId,
        loanId: savedLoan.id,
        dueDateYmd: savedLoan.dueDate,
        returnedDateYmd: todayYmd,
        dailyRate: Money.ofCents(prepared.dailyRateCents),
        nowIso,
      });
      if (maybeFine) {
        const persistedFine = await repo.insertFine(maybeFine.props);
        savedFineDto = toFineDto(persistedFine);
      }

      // O exemplar devolvido vai para a reserva mais antiga da obra, se houver (RN-07); senão volta ao acervo.
      const promoted = await promoteOldestWaitingHold(repo, copyProps.workId, copyProps.id, nowIso);
      const updatedCopy = Copy.reconstitute(copyProps).returnToPool(promoted !== null, nowIso);
      const savedCopy = await repo.updateCopyWithVersion(updatedCopy.props, copyProps.version);

      let savedHoldDto: HoldDto | null = null;
      if (promoted) {
        savedHoldDto = toHoldDto(promoted.hold, {
          workTitle: prepared.workTitle,
          studentRegistration: promoted.student.registration,
          assignedBarcode: savedCopy.barcode,
        });

        const event = buildCopyReturnedEventV1({
          occurredAt: nowIso,
          copy: savedCopy,
          workTitle: prepared.workTitle,
          promotedHold: promoted.hold,
          recipientStudent: promoted.student,
        });
        afterCommit(() => deps.notices.handleCopyReturned(event));
      }

      emit({
        action: "copy.returned",
        resourceType: "copy",
        resourceId: savedCopy.id,
        changes: {
          barcode: savedCopy.barcode.value,
          loanId: savedLoan.id,
          copyStatus: savedCopy.status,
          fineAmountCents: savedFineDto?.amountCents ?? null,
          assignedHoldId: savedHoldDto?.id ?? null,
        },
      });

      return {
        loan: toLoanDto(savedLoan, {
          barcode: savedCopy.barcode,
          workTitle: prepared.workTitle,
          studentRegistration: student.registration,
        }),
        copy: toCopyDto(savedCopy, prepared.workTitle),
        fine: savedFineDto,
        assignedHold: savedHoldDto,
      };
    },
  };
}
