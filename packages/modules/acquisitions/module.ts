// Registro das rotas HTTP do módulo Aquisição (spec 006): sete rotas sob /api/v1/acquisitions/purchase-orders.
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registerCancelPurchaseOrderEndpoint } from "./slices/cancel-purchase-order/endpoint.ts";
import { registerClosePurchaseOrderEndpoint } from "./slices/close-purchase-order/endpoint.ts";
import { registerGetPurchaseOrderEndpoint } from "./slices/get-purchase-order/endpoint.ts";
import { registerListPurchaseOrdersEndpoint } from "./slices/list-purchase-orders/endpoint.ts";
import { registerOpenPurchaseOrderEndpoint } from "./slices/open-purchase-order/endpoint.ts";
import { registerReceiveCopiesEndpoint } from "./slices/receive-copies/endpoint.ts";
import { registerSendPurchaseOrderEndpoint } from "./slices/send-purchase-order/endpoint.ts";
import type { AcquisitionsDeps } from "./slices/shared.ts";

export type { AcquisitionsDeps } from "./slices/shared.ts";

export function registerAcquisitionsModule(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  registerOpenPurchaseOrderEndpoint(app, mediator, deps);
  registerListPurchaseOrdersEndpoint(app, mediator, deps);
  registerGetPurchaseOrderEndpoint(app, mediator, deps);
  registerSendPurchaseOrderEndpoint(app, mediator, deps);
  registerReceiveCopiesEndpoint(app, mediator, deps);
  registerCancelPurchaseOrderEndpoint(app, mediator, deps);
  registerClosePurchaseOrderEndpoint(app, mediator, deps);
}
