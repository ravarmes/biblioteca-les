// Caso de uso acquisitions.close-purchase-order (spec 006 [8.1], RN-10).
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

export function createClosePurchaseOrderHandler(
  deps: AcquisitionsDeps,
): UseCase<OrderActionInput, PurchaseOrderDto, WorkTitles> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "acquisitions.close-purchase-order",
    scope: ACQUISITIONS_SCOPE,
    allowedRoles: ["librarian"],
    prepare: ({ input, read }) => prepareWorkTitles(deps, read, input.orderId),
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const order = await requireOrder(repo, input.orderId);
      const next = order.close(input.version, clock.nowIso());
      await repo.save(next, input.version);
      emit({
        action: "purchase_order.closed",
        resourceType: "purchase_order",
        resourceId: next.props.id,
        changes: { status: next.props.status, version: next.props.version },
      });
      return toPurchaseOrderDto(next, prepared);
    },
  };
}
