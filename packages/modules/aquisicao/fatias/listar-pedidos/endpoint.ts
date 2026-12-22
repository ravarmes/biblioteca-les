import { ListPurchaseOrdersQuerySchema, type PurchaseOrderPageDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf } from "@biblioteca/core";
import type { AcquisitionsDeps } from "../compartilhado.ts";
import { createListPurchaseOrdersHandler } from "./handler.ts";

export function registerListPurchaseOrdersEndpoint(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  const handler = createListPurchaseOrdersHandler(deps);
  app.get("/api/v1/acquisitions/purchase-orders", async (c) => {
    const query = parseInput(ListPurchaseOrdersQuerySchema, c.req.query());
    const page: PurchaseOrderPageDto = await mediator.send(handler, query, {
      principal: principalOf(c),
      requestId: c.get("requestId"),
    });
    return c.json(page);
  });
}
