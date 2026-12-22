// Repositório PostgreSQL do agregado PurchaseOrder (schema acquisitions, role mod_acquisitions) via Kysely.
import { decodeCursor, newUuidV7, type PageResult, ProblemError, toPage } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import { Money } from "../dominio/dinheiro.ts";
import { Barcode, SupplierName } from "../dominio/objetos-de-valor.ts";
import {
  PurchaseItem,
  PurchaseOrder,
  type PurchaseOrderStatus,
  type Receipt,
  type ReceivedCopy,
} from "../dominio/pedido.ts";
import type { ListPurchaseOrdersFilter, PurchaseOrderRepository } from "../dominio/ports.ts";

export type PurchaseOrderRepositoryFactory = (trx: Kysely<unknown>) => PurchaseOrderRepository;

interface OrderRow {
  readonly id: string;
  readonly supplier_name: string;
  readonly status: PurchaseOrderStatus;
  readonly version: number;
  readonly created_at: Date | string;
  readonly sent_at: Date | string | null;
  readonly cancelled_at: Date | string | null;
  readonly closed_at: Date | string | null;
  readonly updated_at: Date | string;
}

interface ItemRow {
  readonly id: string;
  readonly purchase_order_id: string;
  readonly work_id: string;
  readonly quantity: number;
  readonly unit_price_cents: number;
  readonly received_quantity: number;
}

interface ReceiptRow {
  readonly id: string;
  readonly purchase_order_id: string;
  readonly received_at: Date | string;
}

interface ReceivedCopyRow {
  readonly receipt_id: string;
  readonly purchase_item_id: string;
  readonly work_id: string;
  readonly barcode: string;
}

const ORDER_COLUMNS = sql`id, supplier_name, status, version, created_at, sent_at, cancelled_at, closed_at, updated_at`;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoOrNull(value: Date | string | null): string | null {
  return value === null ? null : toIso(value);
}

/** Nome que o PostgreSQL dá ao `UNIQUE (barcode)` de `acquisitions.received_copies` (migration 0007). */
const RECEIVED_BARCODE_CONSTRAINT = "received_copies_barcode_key";

function pgErrorOf(error: unknown): { code?: string; constraint?: string } {
  return typeof error === "object" && error !== null ? (error as { code?: string; constraint?: string }) : {};
}

export class KyselyPurchaseOrderRepository implements PurchaseOrderRepository {
  readonly #trx: Kysely<unknown>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = trx;
  }

  async insert(order: PurchaseOrder): Promise<void> {
    const props = order.props;
    await sql`
      INSERT INTO acquisitions.purchase_orders
        (id, supplier_name, status, version, created_at, sent_at, cancelled_at, closed_at, updated_at)
      VALUES (
        ${props.id}::uuid,
        ${props.supplierName.value},
        ${props.status},
        ${props.version},
        ${props.createdAt}::timestamptz,
        ${props.sentAt}::timestamptz,
        ${props.cancelledAt}::timestamptz,
        ${props.closedAt}::timestamptz,
        ${props.updatedAt}::timestamptz
      )
    `.execute(this.#trx);
    for (const item of props.items) {
      await sql`
        INSERT INTO acquisitions.purchase_items
          (id, purchase_order_id, work_id, quantity, unit_price_cents, received_quantity)
        VALUES (
          ${item.props.id}::uuid,
          ${props.id}::uuid,
          ${item.props.workId}::uuid,
          ${item.props.quantity},
          ${item.props.unitPrice.cents},
          ${item.props.receivedQuantity}
        )
      `.execute(this.#trx);
    }
  }

  async findById(orderId: string): Promise<PurchaseOrder | null> {
    const res = await sql<OrderRow>`
      SELECT ${ORDER_COLUMNS} FROM acquisitions.purchase_orders WHERE id = ${orderId}::uuid LIMIT 1
    `.execute(this.#trx);
    const [order] = await this.#hydrate(res.rows);
    return order ?? null;
  }

  async save(order: PurchaseOrder, expectedVersion: number, newReceipt?: Receipt): Promise<void> {
    const props = order.props;
    const updated = await sql<{ id: string }>`
      UPDATE acquisitions.purchase_orders
      SET status = ${props.status}, version = ${props.version}, sent_at = ${props.sentAt}::timestamptz,
        cancelled_at = ${props.cancelledAt}::timestamptz, closed_at = ${props.closedAt}::timestamptz,
        updated_at = ${props.updatedAt}::timestamptz
      WHERE id = ${props.id}::uuid AND version = ${expectedVersion}
      RETURNING id
    `.execute(this.#trx);
    if (!updated.rows[0]) {
      const current = await sql<{ version: number }>`
        SELECT version FROM acquisitions.purchase_orders WHERE id = ${props.id}::uuid
      `.execute(this.#trx);
      if (!current.rows[0]) throw new ProblemError("not-found", { detail: "Pedido de compra não encontrado." });
      throw new ProblemError("version-conflict", {
        detail: "O pedido foi alterado por outra operação; recarregue os dados.",
        currentVersion: current.rows[0].version,
      });
    }
    if (newReceipt) await this.#insertReceipt(order, newReceipt);
  }

  async findReceivedBarcodes(barcodes: readonly Barcode[]): Promise<Barcode[]> {
    if (barcodes.length === 0) return [];
    const values = sql.join(barcodes.map((barcode) => sql`${barcode.value}`));
    const res = await sql<{ barcode: string }>`
      SELECT barcode FROM acquisitions.received_copies WHERE barcode IN (${values})
    `.execute(this.#trx);
    return res.rows.map((row) => Barcode.of(row.barcode));
  }

  async list(filter: ListPurchaseOrdersFilter): Promise<PageResult<PurchaseOrder>> {
    const conditions = [];
    if (filter.status) conditions.push(sql`status = ${filter.status}`);
    if (filter.cursor) conditions.push(sql`id < ${decodeCursor(filter.cursor).id}::uuid`);
    const where = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const res = await sql<OrderRow>`
      SELECT ${ORDER_COLUMNS} FROM acquisitions.purchase_orders
      ${where}
      ORDER BY id DESC
      LIMIT ${filter.limit + 1}
    `.execute(this.#trx);
    const page = toPage(res.rows, filter.limit);
    return { items: await this.#hydrate(page.items), nextCursor: page.nextCursor };
  }

  /**
   * Grava o saldo dos itens tocados, o recebimento e os códigos. Duas barreiras do banco viram problema:
   * `UNIQUE (barcode)` -> `barcode-taken` e o `CHECK` do saldo -> `receipt-exceeds-order`.
   */
  async #insertReceipt(order: PurchaseOrder, receipt: Receipt): Promise<void> {
    try {
      for (const item of order.props.items) {
        if (!receipt.copies.some((copy) => copy.itemId === item.props.id)) continue;
        await sql`
          UPDATE acquisitions.purchase_items SET received_quantity = ${item.props.receivedQuantity}
          WHERE id = ${item.props.id}::uuid
        `.execute(this.#trx);
      }
      await sql`
        INSERT INTO acquisitions.receipts (id, purchase_order_id, received_at)
        VALUES (${receipt.id}::uuid, ${order.props.id}::uuid, ${receipt.receivedAt}::timestamptz)
      `.execute(this.#trx);
      for (const copy of receipt.copies) {
        await sql`
          INSERT INTO acquisitions.received_copies (id, receipt_id, purchase_item_id, barcode)
          VALUES (${newUuidV7()}::uuid, ${receipt.id}::uuid, ${copy.itemId}::uuid, ${copy.barcode.value})
        `.execute(this.#trx);
      }
    } catch (error) {
      const { code, constraint } = pgErrorOf(error);
      // Só o UNIQUE do código de barras recebido vira `barcode-taken`; outra violação de unicidade é defeito e sobe.
      if (code === "23505" && constraint === RECEIVED_BARCODE_CONSTRAINT) {
        throw new ProblemError("barcode-taken", { detail: "Um dos códigos de barras já foi recebido." });
      }
      if (code === "23514") {
        throw new ProblemError("receipt-exceeds-order", { detail: "O recebimento passa do encomendado." });
      }
      throw error;
    }
  }

  /** Monta os agregados das linhas de pedido lidas: itens, recebimentos e códigos em três consultas, não N+1. */
  async #hydrate(orders: readonly OrderRow[]): Promise<PurchaseOrder[]> {
    if (orders.length === 0) return [];
    const ids = sql.join(orders.map((row) => sql`${row.id}::uuid`));
    const items = await sql<ItemRow>`
      SELECT id, purchase_order_id, work_id, quantity, unit_price_cents, received_quantity
      FROM acquisitions.purchase_items WHERE purchase_order_id IN (${ids}) ORDER BY id
    `.execute(this.#trx);
    const receipts = await sql<ReceiptRow>`
      SELECT id, purchase_order_id, received_at
      FROM acquisitions.receipts WHERE purchase_order_id IN (${ids}) ORDER BY id
    `.execute(this.#trx);
    const copies = await sql<ReceivedCopyRow>`
      SELECT c.receipt_id, c.purchase_item_id, i.work_id, c.barcode
      FROM acquisitions.received_copies c
      JOIN acquisitions.receipts r ON r.id = c.receipt_id
      JOIN acquisitions.purchase_items i ON i.id = c.purchase_item_id
      WHERE r.purchase_order_id IN (${ids}) ORDER BY c.id
    `.execute(this.#trx);

    return orders.map((row) =>
      PurchaseOrder.reconstitute({
        id: row.id,
        supplierName: SupplierName.of(row.supplier_name),
        status: row.status,
        version: row.version,
        items: items.rows
          .filter((item) => item.purchase_order_id === row.id)
          .map((item) =>
            PurchaseItem.reconstitute({
              id: item.id,
              workId: item.work_id,
              quantity: item.quantity,
              unitPrice: Money.ofCents(item.unit_price_cents),
              receivedQuantity: item.received_quantity,
            }),
          ),
        receipts: receipts.rows
          .filter((receipt) => receipt.purchase_order_id === row.id)
          .map((receipt) => ({
            id: receipt.id,
            receivedAt: toIso(receipt.received_at),
            copies: copies.rows
              .filter((copy) => copy.receipt_id === receipt.id)
              .map(
                (copy): ReceivedCopy => ({
                  itemId: copy.purchase_item_id,
                  workId: copy.work_id,
                  barcode: Barcode.of(copy.barcode),
                }),
              ),
          })),
        createdAt: toIso(row.created_at),
        sentAt: toIsoOrNull(row.sent_at),
        cancelledAt: toIsoOrNull(row.cancelled_at),
        closedAt: toIsoOrNull(row.closed_at),
        updatedAt: toIso(row.updated_at),
      }),
    );
  }
}

export function kyselyPurchaseOrderRepository(trx: Kysely<unknown>): PurchaseOrderRepository {
  return new KyselyPurchaseOrderRepository(trx);
}
