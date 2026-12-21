// Portas do módulo Aquisição (Clean Architecture: interfaces puras em domain/, sem dependência de Kysely ou HTTP).
import type { PageResult } from "@biblioteca/core";
import type { PurchaseOrder, PurchaseOrderStatus, Receipt } from "./purchase-order.ts";
import type { Barcode } from "./value-objects.ts";

/** Relógio injetado: `sentAt`, `cancelledAt`, `closedAt` e `receivedAt` vêm dele, e o teste fixa o instante. */
export interface ClockPort {
  nowIso(): string;
}

export interface ListPurchaseOrdersFilter {
  readonly status?: PurchaseOrderStatus;
  readonly limit: number;
  readonly cursor?: string;
}

export interface PurchaseOrderRepository {
  /** Grava o pedido novo com os itens. */
  insert(order: PurchaseOrder): Promise<void>;
  /** O agregado inteiro (itens e recebimentos); `null` se não existe. */
  findById(orderId: string): Promise<PurchaseOrder | null>;
  /**
   * Grava o agregado: só atualiza se a versão do banco ainda for `expectedVersion` (senão `version-conflict`).
   * `newReceipt`, se houver, precisa ser a última entrada de `order.receipts` (é o que `PurchaseOrder.receive`
   * devolve junto com o pedido); ele entra junto, com os códigos; um código repetido vira `barcode-taken` e o
   * `CHECK` de saldo do banco vira `receipt-exceeds-order`.
   */
  save(order: PurchaseOrder, expectedVersion: number, newReceipt?: Receipt): Promise<void>;
  /** Dos códigos informados, os que já foram recebidos em qualquer pedido. */
  findReceivedBarcodes(barcodes: readonly Barcode[]): Promise<Barcode[]>;
  /** Pedidos em ordem `id DESC`, com filtro opcional por estado e cursor opaco (ADR-0020). */
  list(filter: ListPurchaseOrdersFilter): Promise<PageResult<PurchaseOrder>>;
}
