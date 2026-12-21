// Caso de uso acquisitions.get-purchase-order (spec 006 [7.2]): o pedido com itens, títulos e recebimentos.
import type { PurchaseOrderDto } from "@biblioteca/contract";
import type { UseCase } from "@biblioteca/core";
import type { PurchaseOrder } from "../../domain/purchase-order.ts";
import { ACQUISITIONS_SCOPE } from "../../infrastructure/acquisitions-scope.ts";
import { type AcquisitionsDeps, loadWorkTitles, readOrder, toPurchaseOrderDto, type WorkTitles } from "../shared.ts";

export interface PreparedGetPurchaseOrder {
  readonly order: PurchaseOrder;
  readonly titles: WorkTitles;
}

export function createGetPurchaseOrderHandler(
  deps: AcquisitionsDeps,
): UseCase<{ readonly orderId: string }, PurchaseOrderDto, PreparedGetPurchaseOrder> {
  return {
    name: "acquisitions.get-purchase-order",
    scope: ACQUISITIONS_SCOPE,
    readOnly: true,
    allowedRoles: ["librarian"],
    prepare: async ({ input, read }) => {
      const order = await readOrder(deps, read, input.orderId);
      const titles = await loadWorkTitles(
        deps,
        order.props.items.map((item) => item.props.workId),
      );
      return { order, titles };
    },
    handle: async ({ prepared }) => toPurchaseOrderDto(prepared.order, prepared.titles),
  };
}
