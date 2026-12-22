// Caso de uso circulation.register-received-copies (spec 006 História 4, RN-12, RN-13, ADR-0031, ADR-0032).
// Sem rota HTTP: roda pela CirculationFacade, depois do COMMIT do recebimento na Aquisição.
import { type CopiesReceivedEventV1, CopiesReceivedEventV1Schema, type CopyDto } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { CIRCULATION_SCOPE } from "../../dominio/ports.ts";
import { type CirculationDeps, registerNewCopy, resolveClock, resolveRepoFactory, toCopyDto } from "../compartilhado.ts";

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

      const registered: CopyDto[] = [];
      const skippedBarcodes: string[] = [];
      for (const received of event.copies) {
        // Idempotência pelo código de barras (ADR-0006, ADR-0031): quem decide é o `INSERT … ON CONFLICT DO
        // NOTHING`, atômico no banco, então um código que já existe (reentrega, ou cadastro manual que chegou
        // antes, até em paralelo) é ignorado sem erro e sem mexer na fila.
        const workTitle = prepared.titles.get(received.workId) ?? "Obra não identificada";
        const result = await registerNewCopy(
          { repo, notices: deps.notices, afterCommit },
          { workId: received.workId, barcode: received.barcode, workTitle },
          nowIso,
          { ifAbsent: true },
        );
        if (!result) {
          skippedBarcodes.push(received.barcode);
          continue;
        }
        const { copy, assignedHold } = result;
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
