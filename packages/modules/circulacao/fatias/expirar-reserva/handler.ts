// Caso de uso circulation.expire-hold (spec 003 História 3 [3.4], RN-07, RN-08).
import type { ExpireHoldResultDto, HoldDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Copy } from "../../dominio/exemplar.ts";
import { CIRCULATION_SCOPE } from "../../dominio/ports.ts";
import { Hold } from "../../dominio/reserva.ts";
import {
  buildCopyReturnedEventV1,
  type CirculationDeps,
  promoteOldestWaitingHold,
  resolveClock,
  resolveRepoFactory,
  toCopyDto,
  toHoldDto,
} from "../compartilhado.ts";

export interface ExpireHoldCommand {
  readonly holdId: string;
  readonly version: number;
}

export interface PreparedExpireHold {
  readonly workTitle: string;
}

export function createExpireHoldHandler(
  deps: CirculationDeps,
): UseCase<ExpireHoldCommand, ExpireHoldResultDto, PreparedExpireHold> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulation.expire-hold",
    scope: CIRCULATION_SCOPE,
    allowedRoles: ["librarian"],
    prepare: async ({ input, read }) => {
      const hold = await read(CIRCULATION_SCOPE, (trx) => repositoryFor(trx).findHoldById(input.holdId));
      if (!hold) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }
      const work = await deps.catalog.getWork(hold.workId);
      return { workTitle: work?.title ?? "Obra não identificada" };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();

      const holdProps = await repo.findHoldById(input.holdId);
      if (!holdProps) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }

      const expiredHold = Hold.reconstitute(holdProps).expire(input.version, nowIso);
      if (!holdProps.assignedCopyId) {
        throw new ProblemError("invalid-copy-state", { detail: "Reserva expirada não possui exemplar vinculado." });
      }

      const [expiredOwner, copyProps] = await Promise.all([
        repo.findStudentById(holdProps.studentId),
        repo.findCopyById(holdProps.assignedCopyId),
      ]);
      if (!expiredOwner || !copyProps) {
        throw new ProblemError("internal-error", { detail: "Dados vinculados à reserva não encontrados." });
      }

      const savedExpired = await repo.updateHoldWithVersion(expiredHold.props, input.version);
      // O exemplar da reserva expirada passa à próxima da fila (RN-08); sem fila, volta a `available`.
      const promoted = await promoteOldestWaitingHold(repo, holdProps.workId, copyProps.id, nowIso);
      const nextCopy = Copy.reconstitute(copyProps).releaseReservation(promoted !== null, nowIso);
      const savedCopy = await repo.updateCopyWithVersion(nextCopy.props, copyProps.version);

      let promotedDto: HoldDto | null = null;
      if (promoted) {
        promotedDto = toHoldDto(promoted.hold, {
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
        action: "hold.expired",
        resourceType: "hold",
        resourceId: savedExpired.id,
        changes: {
          barcode: savedCopy.barcode.value,
          copyStatus: savedCopy.status,
          promotedHoldId: promotedDto?.id ?? null,
        },
      });

      return {
        expiredHold: toHoldDto(savedExpired, {
          workTitle: prepared.workTitle,
          studentRegistration: expiredOwner.registration,
          assignedBarcode: savedCopy.barcode,
        }),
        copy: toCopyDto(savedCopy, prepared.workTitle),
        promotedHold: promotedDto,
      };
    },
  };
}
