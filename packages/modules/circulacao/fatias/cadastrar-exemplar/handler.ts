// Caso de uso circulation.register-copy (spec 003 [5.1], ADR-0006; atende a fila de reserva: spec 006 [9.1], ADR-0032).
import type { CopyDto, RegisterCopyRequest } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { CIRCULATION_SCOPE } from "../../dominio/ports.ts";
import { type CirculationDeps, registerNewCopy, resolveClock, resolveRepoFactory, toCopyDto } from "../compartilhado.ts";

export interface PreparedRegisterCopy {
  readonly workTitle: string;
}

export function createRegisterCopyHandler(
  deps: CirculationDeps,
): UseCase<RegisterCopyRequest, CopyDto, PreparedRegisterCopy> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulation.register-copy",
    scope: CIRCULATION_SCOPE,
    allowedRoles: ["librarian"],
    prepare: async ({ input }) => {
      const work = await deps.catalog.getWork(input.workId);
      if (!work) {
        throw new ProblemError("not-found", {
          detail: "Obra não encontrada no catálogo para vincular exemplar.",
        });
      }
      return { workTitle: work.title };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      // Todo exemplar novo atende a fila: com reserva waiting nasce reserved para a mais antiga (RN-13).
      const { copy, assignedHold } = await registerNewCopy(
        { repo: repositoryFor(trx), notices: deps.notices, afterCommit },
        { workId: input.workId, barcode: input.barcode, workTitle: prepared.workTitle },
        clock.nowIso(),
      );
      emit({
        action: "copy.registered",
        resourceType: "copy",
        resourceId: copy.id,
        changes: {
          workId: copy.workId,
          barcode: copy.barcode.value,
          status: copy.status,
          assignedHoldId: assignedHold?.id ?? null,
        },
      });
      return toCopyDto(copy, prepared.workTitle);
    },
  };
}
