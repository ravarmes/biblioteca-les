// Caso de uso circulation.register-received-copies (spec 006 História 4, RN-12, RN-13, ADR-0031, ADR-0032).
// Sem rota HTTP: roda pela CirculationFacade, depois do COMMIT do recebimento na Aquisição.
import { type CopiesReceivedEventV1, CopiesReceivedEventV1Schema, type CopyDto } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { CIRCULATION_SCOPE } from "../../domain/ports.ts";
import { Barcode } from "../../domain/value-objects.ts";
import { type CirculationDeps, registerNewCopy, resolveClock, resolveRepoFactory, toCopyDto } from "../shared.ts";

export interface RegisterReceivedCopiesResult {
  /** Os exemplares registrados agora, na ordem do evento. */
  readonly registered: readonly CopyDto[];
  /** Os códigos ignorados porque já pertenciam a um exemplar (reentrega ou cadastro manual antes do evento). */
  readonly skippedBarcodes: readonly string[];
}

export interface PreparedRegisterReceivedCopies {
  readonly event: CopiesReceivedEventV1;
  readonly titles: ReadonlyMap<string, string>;
}

export function createRegisterReceivedCopiesHandler(
  deps: CirculationDeps,
): UseCase<CopiesReceivedEventV1, RegisterReceivedCopiesResult, PreparedRegisterReceivedCopies> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulation.register-received-copies",
    scope: CIRCULATION_SCOPE,
    // O evento chega de outro módulo: é conferido contra o contrato v1 antes de qualquer leitura (ADR-0031).
    prepare: async ({ input }) => {
      const event = parseInput(CopiesReceivedEventV1Schema, input);
      const works = await deps.catalog.getWorksByIds(event.copies.map((received) => received.workId));
      const titles = new Map<string, string>();
      for (const [id, summary] of works) {
        titles.set(id, summary.title);
      }
      return { event, titles };
    },
    handle: async ({ trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();
      const { event } = prepared;

      // Idempotência pelo código de barras (ADR-0006): o que já existe na Circulação é ignorado.
      const existing = await repo.findCopiesByBarcodes(event.copies.map((received) => Barcode.of(received.barcode)));
      const takenBarcodes = new Set(existing.map((copy) => copy.barcode.value));

      const registered: CopyDto[] = [];
      const skippedBarcodes: string[] = [];
      for (const received of event.copies) {
        if (takenBarcodes.has(received.barcode)) {
          skippedBarcodes.push(received.barcode);
          continue;
        }
        takenBarcodes.add(received.barcode);

        const workTitle = prepared.titles.get(received.workId) ?? "Obra não identificada";
        const { copy, assignedHold } = await registerNewCopy(
          { repo, notices: deps.notices, afterCommit },
          { workId: received.workId, barcode: received.barcode, workTitle },
          nowIso,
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
            source: "acquisition",
            purchaseOrderId: event.purchaseOrderId,
            receiptId: event.receiptId,
          },
        });
        registered.push(toCopyDto(copy, workTitle));
      }

      return { registered, skippedBarcodes };
    },
  };
}
