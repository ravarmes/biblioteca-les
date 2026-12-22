// Caso de uso acquisitions.send-purchase-order (spec 006 [2.1], RN-10).
import type { PurchaseOrderDto } from "@biblioteca/contract";
import type { UseCase } from "@biblioteca/core";
import { ACQUISITIONS_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import {
  type AcquisitionsDeps,
  type OrderActionInput,
  prepareWorkTitles,
  requireOrder,
  resolveClock,
  resolveRepoFactory,
  toPurchaseOrderDto,
  type WorkTitles,
} from "../compartilhado.ts";

export function createSendPurchaseOrderHandler(
  deps: AcquisitionsDeps,
): UseCase<OrderActionInput, PurchaseOrderDto, WorkTitles> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "acquisitions.send-purchase-order",
    scope: ACQUISITIONS_SCOPE,
    allowedRoles: ["librarian"],
    prepare: ({ input, read }) => prepareWorkTitles(deps, read, input.orderId),
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const order = await requireOrder(repo, input.orderId);
      const next = order.send(input.version, clock.nowIso());
      await repo.save(next, input.version);
      emit({
        action: "purchase_order.sent",
        resourceType: "purchase_order",
        resourceId: next.props.id,
        changes: { status: next.props.status, version: next.props.version },
      });
      return toPurchaseOrderDto(next, prepared);
    },
  };
}
