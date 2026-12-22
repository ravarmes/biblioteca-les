// Registro das rotas HTTP do módulo Aquisição (spec 006): sete rotas sob /api/v1/acquisitions/purchase-orders.
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registerOpenPurchaseOrderEndpoint } from "./fatias/abrir-pedido/endpoint.ts";
import { registerCancelPurchaseOrderEndpoint } from "./fatias/cancelar-pedido/endpoint.ts";
import type { AcquisitionsDeps } from "./fatias/compartilhado.ts";
import { registerGetPurchaseOrderEndpoint } from "./fatias/consultar-pedido/endpoint.ts";
import { registerClosePurchaseOrderEndpoint } from "./fatias/encerrar-pedido/endpoint.ts";
import { registerSendPurchaseOrderEndpoint } from "./fatias/enviar-pedido/endpoint.ts";
import { registerListPurchaseOrdersEndpoint } from "./fatias/listar-pedidos/endpoint.ts";
import { registerReceiveCopiesEndpoint } from "./fatias/receber-exemplares/endpoint.ts";

export type { AcquisitionsDeps } from "./fatias/compartilhado.ts";

export function registerAcquisitionsModule(app: ApiRouter, mediator: Mediator, deps: AcquisitionsDeps): void {
  registerOpenPurchaseOrderEndpoint(app, mediator, deps);
  registerListPurchaseOrdersEndpoint(app, mediator, deps);
  registerGetPurchaseOrderEndpoint(app, mediator, deps);
  registerSendPurchaseOrderEndpoint(app, mediator, deps);
  registerReceiveCopiesEndpoint(app, mediator, deps);
  registerCancelPurchaseOrderEndpoint(app, mediator, deps);
  registerClosePurchaseOrderEndpoint(app, mediator, deps);
}
