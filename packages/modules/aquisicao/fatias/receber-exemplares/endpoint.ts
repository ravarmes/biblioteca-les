import { OrderIdParamsSchema, ReceiveCopiesRequestSchema, type ReceiveCopiesResultDto } from "@biblioteca/contract";
import { type ApiRouter, type Mediator, parseInput, principalOf, readJsonBody } from "@biblioteca/core";
import type { AcquisitionsDeps } from "../compartilhado.ts";
import { createReceiveCopiesHandler } from "./handler.ts";

export function registerReceiveCopiesEndpoint(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  const handler = createReceiveCopiesHandler(deps);
  app.post("/api/v1/acquisitions/purchase-orders/:orderId/receipts", async (c) => {
    const { orderId } = parseInput(OrderIdParamsSchema, { orderId: c.req.param("orderId") });
    const body = parseInput(ReceiveCopiesRequestSchema, await readJsonBody(c));
    const result: ReceiveCopiesResultDto = await mediator.send(
      handler,
      { orderId, ...body },
      { principal: principalOf(c), requestId: c.get("requestId") },
    );
    return c.json(result, 201);
  });
}
