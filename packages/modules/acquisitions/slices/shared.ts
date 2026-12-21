// Tipos de injeção, mapeadores de DTO e ajudantes compartilhados entre as fatias da Aquisição (fora de domain/).
// Os mapeadores recebem o agregado e entregam ao contrato valores primitivos (texto e centavos).
import type { CopiesReceivedEventV1, PurchaseOrderDto, ReceiptDto } from "@biblioteca/contract";
import { ProblemError, type ScopedReader } from "@biblioteca/core";
import type { CatalogFacade } from "@biblioteca/module-catalog/public";
import type { CirculationFacade } from "@biblioteca/module-circulation/public";
import type { CopiesReceived } from "../domain/events.ts";
import type { ClockPort, PurchaseOrderRepository } from "../domain/ports.ts";
import type { PurchaseOrder, Receipt } from "../domain/purchase-order.ts";
import { ACQUISITIONS_SCOPE } from "../infrastructure/acquisitions-scope.ts";
import { kyselyPurchaseOrderRepository, type PurchaseOrderRepositoryFactory } from "../infrastructure/kysely-purchase-order-repository.ts";
import { SystemClock } from "../infrastructure/system-clock.ts";

/** O que a composição entrega ao módulo: as duas fachadas de que ele depende e, nos testes, relógio e repositório. */
export interface AcquisitionsDeps {
  readonly catalog: CatalogFacade;
  readonly circulation: CirculationFacade;
  readonly clock?: ClockPort;
  readonly repositoryFor?: PurchaseOrderRepositoryFactory;
}

/** Entrada de `send`, `cancel` e `close`: o pedido e a versão que a bibliotecária viu. */
export interface OrderActionInput {
  readonly orderId: string;
  readonly version: number;
}

/** Títulos das obras por `workId`, lidos do Acervo no `prepare` (o schema `acquisitions` não guarda título). */
export type WorkTitles = ReadonlyMap<string, string>;

const UNKNOWN_WORK_TITLE = "Obra não identificada";

export function resolveClock(deps: AcquisitionsDeps): ClockPort {
  return deps.clock ?? new SystemClock();
}

export function resolveRepoFactory(deps: AcquisitionsDeps): PurchaseOrderRepositoryFactory {
  return deps.repositoryFor ?? kyselyPurchaseOrderRepository;
}

export async function loadWorkTitles(deps: AcquisitionsDeps, workIds: readonly string[]): Promise<WorkTitles> {
  const works = await deps.catalog.getWorksByIds(workIds);
  return new Map([...works].map(([id, summary]) => [id, summary.title]));
}

/** No `prepare`: o pedido, lido numa transação de leitura própria (`not-found` se não existe). */
export async function readOrder(deps: AcquisitionsDeps, read: ScopedReader, orderId: string): Promise<PurchaseOrder> {
  const order = await read(ACQUISITIONS_SCOPE, (trx) => resolveRepoFactory(deps)(trx).findById(orderId));
  if (!order) throw orderNotFound(orderId);
  return order;
}

/** `prepare` das fatias que respondem com o pedido: lê o pedido e, fora da transação, os títulos das obras dele. */
export async function prepareWorkTitles(
  deps: AcquisitionsDeps,
  read: ScopedReader,
  orderId: string,
): Promise<WorkTitles> {
  const order = await readOrder(deps, read, orderId);
  return loadWorkTitles(deps, order.props.items.map((item) => item.props.workId));
}

/** Dentro da transação: o pedido pelo id ou `not-found`. */
export async function requireOrder(repo: PurchaseOrderRepository, orderId: string): Promise<PurchaseOrder> {
  const order = await repo.findById(orderId);
  if (!order) throw orderNotFound(orderId);
  return order;
}

function orderNotFound(orderId: string): ProblemError {
  return new ProblemError("not-found", { detail: `Pedido de compra '${orderId}' não encontrado.` });
}

export function toPurchaseOrderDto(order: PurchaseOrder, titles: WorkTitles): PurchaseOrderDto {
  const props = order.props;
  return {
    id: props.id,
    supplierName: props.supplierName.value,
    status: props.status,
    version: props.version,
    items: props.items.map((item) => ({
      id: item.props.id,
      workId: item.props.workId,
      workTitle: titles.get(item.props.workId) ?? UNKNOWN_WORK_TITLE,
      quantity: item.props.quantity,
      receivedQuantity: item.props.receivedQuantity,
      remainingQuantity: item.remaining,
      unitPriceCents: item.props.unitPrice.cents,
      totalCents: item.total.cents,
    })),
    receipts: props.receipts.map(toReceiptDto),
    totalCents: order.total.cents,
    createdAt: props.createdAt,
    sentAt: props.sentAt,
    cancelledAt: props.cancelledAt,
    closedAt: props.closedAt,
    updatedAt: props.updatedAt,
  };
}

export function toReceiptDto(receipt: Receipt): ReceiptDto {
  return {
    id: receipt.id,
    receivedAt: receipt.receivedAt,
    copies: receipt.copies.map((copy) => ({ itemId: copy.itemId, workId: copy.workId, barcode: copy.barcode.value })),
  };
}

/** Traduz o evento de domínio para o contrato `CopiesReceived` v1 que a Circulação valida (ADR-0031). */
export function buildCopiesReceivedEventV1(event: CopiesReceived): CopiesReceivedEventV1 {
  return {
    eventId: event.eventId,
    schemaVersion: 1,
    occurredAt: event.occurredAt,
    purchaseOrderId: event.purchaseOrderId,
    receiptId: event.receiptId,
    copies: event.copies.map((copy) => ({ workId: copy.workId, barcode: copy.barcode })),
  };
}
