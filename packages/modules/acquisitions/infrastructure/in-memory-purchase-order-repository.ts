// Repositório em memória do agregado PurchaseOrder: o dublê das fatias nos testes sem banco (ADR-0028).
// Reproduz o que o PostgreSQL garante: versão otimista, UNIQUE (barcode) e o CHECK do saldo.
import { decodeCursor, type PageResult, ProblemError, toPage } from "@biblioteca/core";
import type { ListPurchaseOrdersFilter, PurchaseOrderRepository } from "../domain/ports.ts";
import type { PurchaseOrder, Receipt } from "../domain/purchase-order.ts";
import type { Barcode } from "../domain/value-objects.ts";

export class InMemoryPurchaseOrderRepository implements PurchaseOrderRepository {
  readonly orders = new Map<string, PurchaseOrder>();

  async insert(order: PurchaseOrder): Promise<void> {
    this.orders.set(order.props.id, order);
  }

  async findById(orderId: string): Promise<PurchaseOrder | null> {
    return this.orders.get(orderId) ?? null;
  }

  async save(order: PurchaseOrder, expectedVersion: number, newReceipt?: Receipt): Promise<void> {
    const current = this.orders.get(order.props.id);
    if (!current) throw new ProblemError("not-found", { detail: "Pedido de compra não encontrado." });
    if (current.props.version !== expectedVersion) {
      throw new ProblemError("version-conflict", {
        detail: "O pedido foi alterado por outra operação; recarregue os dados.",
        currentVersion: current.props.version,
      });
    }
    if (newReceipt) {
      const taken = new Set(this.#receivedBarcodes());
      if (newReceipt.copies.some((copy) => taken.has(copy.barcode.value))) {
        throw new ProblemError("barcode-taken", { detail: "Um dos códigos de barras já foi recebido." });
      }
      if (order.props.items.some((item) => item.remaining < 0)) {
        throw new ProblemError("receipt-exceeds-order", { detail: "O recebimento passa do encomendado." });
      }
    }
    this.orders.set(order.props.id, order);
  }

  async findReceivedBarcodes(barcodes: readonly Barcode[]): Promise<Barcode[]> {
    const taken = new Set(this.#receivedBarcodes());
    return barcodes.filter((barcode) => taken.has(barcode.value));
  }

  async list(filter: ListPurchaseOrdersFilter): Promise<PageResult<PurchaseOrder>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : null;
    const rows = [...this.orders.values()]
      .filter((order) => !filter.status || order.props.status === filter.status)
      .map((order) => ({ id: order.props.id, order }))
      .filter((row) => !cursorId || row.id < cursorId)
      .sort((a, b) => (a.id < b.id ? 1 : -1));
    const page = toPage(rows, filter.limit);
    return { items: page.items.map((row) => row.order), nextCursor: page.nextCursor };
  }

  #receivedBarcodes(): string[] {
    return [...this.orders.values()].flatMap((order) =>
      order.props.receipts.flatMap((receipt) => receipt.copies.map((copy) => copy.barcode.value)),
    );
  }
}
