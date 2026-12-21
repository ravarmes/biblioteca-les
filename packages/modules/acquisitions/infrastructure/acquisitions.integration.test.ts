import { resolve } from "node:path";
import { createManagedDatabase, type ManagedDatabase, type ModuleScope, newUuidV7, runInUnitOfWork } from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

// O escopo oficial (ACQUISITIONS_SCOPE) nasce na fase da infraestrutura; aqui a role é declarada à mão.
const ACQUISITIONS: ModuleScope = { role: "mod_acquisitions", searchPath: "acquisitions" };

describe("Banco da Aquisição: migration 0007, CHECKs, UNIQUE e privilégios da role (PostgreSQL / PGlite)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  // Cada comando roda na própria unidade de trabalho: um erro de SQL aborta a transação inteira.
  const asAcquisitions = <T>(fn: (trx: Parameters<Parameters<typeof runInUnitOfWork>[2]>[0]) => Promise<T>) =>
    runInUnitOfWork(managed.db, ACQUISITIONS, fn);

  async function insertOrder(overrides: { status?: string; supplierName?: string } = {}): Promise<string> {
    const id = newUuidV7();
    await asAcquisitions(async (trx) => {
      await sql`
        INSERT INTO purchase_orders (id, supplier_name, status)
        VALUES (${id}::uuid, ${overrides.supplierName ?? "Livraria Central"}, ${overrides.status ?? "open"})
      `.execute(trx);
    });
    return id;
  }

  async function insertItem(
    orderId: string,
    values: { quantity: number; unitPriceCents: number; receivedQuantity: number },
  ): Promise<string> {
    const id = newUuidV7();
    await asAcquisitions(async (trx) => {
      await sql`
        INSERT INTO purchase_items (id, purchase_order_id, work_id, quantity, unit_price_cents, received_quantity)
        VALUES (${id}::uuid, ${orderId}::uuid, ${newUuidV7()}::uuid, ${values.quantity}, ${values.unitPriceCents}, ${values.receivedQuantity})
      `.execute(trx);
    });
    return id;
  }

  test("[1.1] [1.3] pedido nasce open com version 1 e o CHECK recusa estado fora dos 6 valores e fornecedor vazio ou com 201 caracteres", async () => {
    const orderId = await insertOrder();
    const row = await asAcquisitions(async (trx) => {
      const result = await sql<{ status: string; version: number }>`
        SELECT status, version FROM purchase_orders WHERE id = ${orderId}::uuid
      `.execute(trx);
      return result.rows[0];
    });
    expect(row).toEqual({ status: "open", version: 1 });

    for (const status of ["open", "sent", "partially-received", "received", "cancelled", "closed"]) {
      await expect(insertOrder({ status })).resolves.toBeTruthy();
    }
    await expect(insertOrder({ status: "draft" })).rejects.toThrow(/purchase_orders_status_check/);
    await expect(insertOrder({ supplierName: "" })).rejects.toThrow(/purchase_orders_supplier_name_length/);
    await expect(insertOrder({ supplierName: "F".repeat(201) })).rejects.toThrow(/purchase_orders_supplier_name_length/);
    await expect(insertOrder({ supplierName: "F".repeat(200) })).resolves.toBeTruthy();
  });

  test("[1.2] [3.3] [3.6] [CS-002] CHECK do item: quantidade e preço >= 1 e received_quantity entre 0 e quantity (a segunda barreira da invariante)", async () => {
    const orderId = await insertOrder();

    // Limites aceitos: 1 e 1, e recebido igual à quantidade
    await expect(insertItem(orderId, { quantity: 1, unitPriceCents: 1, receivedQuantity: 0 })).resolves.toBeTruthy();
    await expect(insertItem(orderId, { quantity: 3, unitPriceCents: 4500, receivedQuantity: 3 })).resolves.toBeTruthy();

    await expect(insertItem(orderId, { quantity: 0, unitPriceCents: 1, receivedQuantity: 0 })).rejects.toThrow(
      /purchase_items_quantity_check/,
    );
    await expect(insertItem(orderId, { quantity: 1, unitPriceCents: 0, receivedQuantity: 0 })).rejects.toThrow(
      /purchase_items_unit_price_cents_check/,
    );
    await expect(insertItem(orderId, { quantity: 3, unitPriceCents: 100, receivedQuantity: 4 })).rejects.toThrow(
      /purchase_items_received_within_quantity/,
    );
    await expect(insertItem(orderId, { quantity: 3, unitPriceCents: 100, receivedQuantity: -1 })).rejects.toThrow(
      /purchase_items_received_within_quantity/,
    );

    // O teto do contrato (2147483647) é o maior valor que as colunas `integer` guardam; um a mais o banco recusa
    await expect(insertItem(orderId, { quantity: 2_147_483_647, unitPriceCents: 2_147_483_647, receivedQuantity: 0 })).resolves.toBeTruthy();
    await expect(insertItem(orderId, { quantity: 2_147_483_648, unitPriceCents: 1, receivedQuantity: 0 })).rejects.toThrow(
      /out of range/i,
    );

    // A mesma barreira vale no UPDATE: receber além do encomendado falha mesmo que o domínio deixasse passar
    const itemId = await insertItem(orderId, { quantity: 2, unitPriceCents: 100, receivedQuantity: 1 });
    await expect(
      asAcquisitions(async (trx) => {
        await sql`UPDATE purchase_items SET received_quantity = 3 WHERE id = ${itemId}::uuid`.execute(trx);
      }),
    ).rejects.toThrow(/purchase_items_received_within_quantity/);
  });

  test("[3.5] UNIQUE (barcode) em received_copies recusa o mesmo código em dois recebimentos, deste ou de outro pedido", async () => {
    const orderId = await insertOrder({ status: "sent" });
    const itemId = await insertItem(orderId, { quantity: 5, unitPriceCents: 100, receivedQuantity: 0 });
    const otherOrderId = await insertOrder({ status: "sent" });
    const otherItemId = await insertItem(otherOrderId, { quantity: 5, unitPriceCents: 100, receivedQuantity: 0 });

    const receive = (receiptOrderId: string, purchaseItemId: string, barcode: string) =>
      asAcquisitions(async (trx) => {
        const receiptId = newUuidV7();
        await sql`INSERT INTO receipts (id, purchase_order_id) VALUES (${receiptId}::uuid, ${receiptOrderId}::uuid)`.execute(
          trx,
        );
        await sql`
          INSERT INTO received_copies (id, receipt_id, purchase_item_id, barcode)
          VALUES (${newUuidV7()}::uuid, ${receiptId}::uuid, ${purchaseItemId}::uuid, ${barcode})
        `.execute(trx);
      });

    await receive(orderId, itemId, "AB-0001");
    await expect(receive(orderId, itemId, "AB-0001")).rejects.toThrow(/received_copies_barcode_key/);
    await expect(receive(otherOrderId, otherItemId, "AB-0001")).rejects.toThrow(/received_copies_barcode_key/);
    await expect(receive(otherOrderId, otherItemId, "AB-0002")).resolves.toBeUndefined();
  });

  test("[CS-004] mod_acquisitions grava a trilha, mas recebe permission denied em circulation.copies e catalog.works", async () => {
    await expect(
      asAcquisitions(async (trx) => {
        await sql`SELECT count(*) FROM circulation.copies`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      asAcquisitions(async (trx) => {
        await sql`SELECT count(*) FROM catalog.works`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    // A trilha de auditoria aceita INSERT (RN de auditoria na mesma transação), mas não leitura
    await asAcquisitions(async (trx) => {
      await sql`
        INSERT INTO audit.events (id, request_id, action, resource_type, result)
        VALUES (${newUuidV7()}::uuid, 'req-acq', 'purchase_order.opened', 'purchase_order', 'success')
      `.execute(trx);
    });
    await expect(
      asAcquisitions(async (trx) => {
        await sql`SELECT count(*) FROM audit.events`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  test("[CS-004] a outra direção também fecha: Circulação e Acervo não leem o schema acquisitions", async () => {
    for (const scope of [
      { role: "mod_circulation", searchPath: "circulation" },
      { role: "mod_catalog", searchPath: "catalog" },
    ]) {
      await expect(
        runInUnitOfWork(managed.db, scope, async (trx) => {
          await sql`SELECT count(*) FROM acquisitions.purchase_orders`.execute(trx);
        }),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  test("recebimentos só acrescentam: a role não atualiza nem apaga receipts e received_copies, e não apaga pedidos", async () => {
    const orderId = await insertOrder({ status: "sent" });
    const itemId = await insertItem(orderId, { quantity: 2, unitPriceCents: 100, receivedQuantity: 0 });
    const receiptId = newUuidV7();
    await asAcquisitions(async (trx) => {
      await sql`INSERT INTO receipts (id, purchase_order_id) VALUES (${receiptId}::uuid, ${orderId}::uuid)`.execute(trx);
      await sql`
        INSERT INTO received_copies (id, receipt_id, purchase_item_id, barcode)
        VALUES (${newUuidV7()}::uuid, ${receiptId}::uuid, ${itemId}::uuid, 'ZZ-0001')
      `.execute(trx);
    });

    const forbidden = [
      sql`UPDATE receipts SET received_at = now()`,
      sql`DELETE FROM receipts`,
      sql`UPDATE received_copies SET barcode = 'ZZ-9999'`,
      sql`DELETE FROM received_copies`,
      sql`DELETE FROM purchase_items`,
      sql`DELETE FROM purchase_orders`,
    ];
    for (const statement of forbidden) {
      await expect(
        asAcquisitions(async (trx) => {
          await statement.execute(trx);
        }),
      ).rejects.toThrow(/permission denied/i);
    }

    // Pedido e item, ao contrário, se atualizam (estado, versão e saldo recebido)
    await asAcquisitions(async (trx) => {
      await sql`UPDATE purchase_orders SET status = 'sent', version = version + 1 WHERE id = ${orderId}::uuid`.execute(trx);
      await sql`UPDATE purchase_items SET received_quantity = 1 WHERE id = ${itemId}::uuid`.execute(trx);
    });
  });
});
