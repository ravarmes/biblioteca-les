import { OrderIdParamsSchema, type PurchaseOrderDto, VersionInputSchema } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AcquisitionsDeps } from "../compartilhado.ts";
import { createCancelPurchaseOrderHandler } from "./handler.ts";

export function registerCancelPurchaseOrderEndpoint(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  const handler = createCancelPurchaseOrderHandler(deps);
  app.post("/api/v1/acquisitions/purchase-orders/:orderId/cancel", async (c) => {
    const { orderId } = parseInput(OrderIdParamsSchema, { orderId: c.req.param("orderId") });
    const body = parseInput(VersionInputSchema, await readJsonBody(c));
    const updated: PurchaseOrderDto = await mediator.send(
      handler,
      { orderId, version: body.version },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(updated);
  });
}
