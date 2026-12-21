// Caso de uso acquisitions.open-purchase-order (spec 006 História 1 [1.1]-[1.5], RN-09).
import type { OpenPurchaseOrderRequest, PurchaseOrderDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { PurchaseOrder } from "../../domain/purchase-order.ts";
import { ACQUISITIONS_SCOPE } from "../../infrastructure/acquisitions-scope.ts";
import { type AcquisitionsDeps, loadWorkTitles, resolveClock, resolveRepoFactory, toPurchaseOrderDto, type WorkTitles } from "../shared.ts";

export function createOpenPurchaseOrderHandler(
  deps: AcquisitionsDeps,
): UseCase<OpenPurchaseOrderRequest, PurchaseOrderDto, WorkTitles> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "acquisitions.open-purchase-order",
    scope: ACQUISITIONS_SCOPE,
    allowedRoles: ["librarian"],
    // Toda obra do pedido já precisa estar catalogada (RN-09); a conferência é uma chamada ao Acervo, fora da transação.
    prepare: async ({ input }) => {
      const titles = await loadWorkTitles(
        deps,
        input.items.map((item) => item.workId),
      );
      const missing = input.items.find((item) => !titles.has(item.workId));
      if (missing) {
        throw new ProblemError("not-found", { detail: `Obra '${missing.workId}' não encontrada no catálogo.` });
      }
      return titles;
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const order = PurchaseOrder.open(input, clock.nowIso());
      await repositoryFor(trx).insert(order);
      emit({
        action: "purchase_order.opened",
        resourceType: "purchase_order",
        resourceId: order.props.id,
        changes: { status: order.props.status, itemCount: order.props.items.length, totalCents: order.total.cents },
      });
      return toPurchaseOrderDto(order, prepared);
    },
  };
}
