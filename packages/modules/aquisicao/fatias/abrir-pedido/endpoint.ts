import { OpenPurchaseOrderRequestSchema, type PurchaseOrderDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AcquisitionsDeps } from "../compartilhado.ts";
import { createOpenPurchaseOrderHandler } from "./handler.ts";

export function registerOpenPurchaseOrderEndpoint(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  const handler = createOpenPurchaseOrderHandler(deps);
  app.post("/api/v1/acquisitions/purchase-orders", async (c) => {
    const body = parseInput(OpenPurchaseOrderRequestSchema, await readJsonBody(c));
    const created: PurchaseOrderDto = await mediator.send(handler, body, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(created, 201, { Location: `/api/v1/acquisitions/purchase-orders/${created.id}` });
  });
}
