// Caso de uso acquisitions.receive-copies (spec 006 História 3 [3.1]-[3.7], RN-10 a RN-12, ADR-0031).
// Nenhuma fachada de outro módulo é chamada dentro da transação (plano 2.3): a consulta à Circulação fica no
// `prepare` e a entrega do evento, no `afterCommit`.
import type { ReceiveCopiesRequest, ReceiveCopiesResultDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Barcode } from "../../dominio/objetos-de-valor.ts";
import type { ReceiptLine } from "../../dominio/pedido.ts";
import { ACQUISITIONS_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import {
  type AcquisitionsDeps,
  buildCopiesReceivedEventV1,
  prepareWorkTitles,
  requireOrder,
  resolveClock,
  resolveRepoFactory,
  toPurchaseOrderDto,
  toReceiptDto,
  type WorkTitles,
} from "../compartilhado.ts";

export interface ReceiveCopiesInput extends ReceiveCopiesRequest {
  readonly orderId: string;
}

export interface PreparedReceiveCopies {
  readonly titles: WorkTitles;
  /** Os exemplares lidos, com o código já normalizado (ADR-0006). */
  readonly lines: readonly ReceiptLine[];
}

export function createReceiveCopiesHandler(
  deps: AcquisitionsDeps,
): UseCase<ReceiveCopiesInput, ReceiveCopiesResultDto, PreparedReceiveCopies> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "acquisitions.receive-copies",
    scope: ACQUISITIONS_SCOPE,
    allowedRoles: ["librarian"],
    prepare: async ({ input, read }) => {
      const titles = await prepareWorkTitles(deps, read, input.orderId);
      const lines = input.copies.map((copy) => ({ itemId: copy.itemId, barcode: Barcode.of(copy.barcode) }));
      const registered = await deps.circulation.findRegisteredBarcodes(lines.map((line) => line.barcode.value));
      if (registered.length > 0) {
        throw new ProblemError("barcode-taken", {
          detail: `Código(s) de barras já registrado(s) como exemplar na Circulação: ${registered.join(", ")}.`,
        });
      }
      return { titles, lines };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const order = await requireOrder(repo, input.orderId);
      const taken = await repo.findReceivedBarcodes(prepared.lines.map((line) => line.barcode));
      if (taken.length > 0) {
        throw new ProblemError("barcode-taken", {
          detail: `Código(s) de barras já recebido(s): ${taken.map((barcode) => barcode.value).join(", ")}.`,
        });
      }

      const { order: received, receipt, event } = order.receive(input.version, prepared.lines, clock.nowIso());
      await repo.save(received, input.version, receipt);
      emit({
        action: "purchase_order.copies_received",
        resourceType: "purchase_order",
        resourceId: received.props.id,
        changes: {
          receiptId: receipt.id,
          copiesCount: receipt.copies.length,
          status: received.props.status,
          version: received.props.version,
        },
      });
      // Depois do COMMIT a Circulação registra os exemplares e atende a fila (RN-12); se ela falhar, o recebimento fica.
      afterCommit(() => deps.circulation.handleCopiesReceived(buildCopiesReceivedEventV1(event)));
      return { receipt: toReceiptDto(receipt), order: toPurchaseOrderDto(received, prepared.titles) };
    },
  };
}
