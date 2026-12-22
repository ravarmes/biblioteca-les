import { OrderIdParamsSchema, type PurchaseOrderDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { AcquisitionsDeps } from "../compartilhado.ts";
import { createGetPurchaseOrderHandler } from "./handler.ts";

export function registerGetPurchaseOrderEndpoint(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  const handler = createGetPurchaseOrderHandler(deps);
  app.get("/api/v1/acquisitions/purchase-orders/:orderId", async (c) => {
    const { orderId } = parseInput(OrderIdParamsSchema, { orderId: c.req.param("orderId") });
    const order: PurchaseOrderDto = await mediator.send(handler, { orderId }, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(order);
  });
}
