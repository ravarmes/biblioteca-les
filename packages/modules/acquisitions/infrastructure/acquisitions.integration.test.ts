import { resolve } from "node:path";
import { createManagedDatabase, type ManagedDatabase, Mediator, newUuidV7, runInUnitOfWork } from "@biblioteca/core";
import { aPrincipal } from "@biblioteca/core/testing";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { PurchaseItem, PurchaseOrder } from "../domain/purchase-order.ts";
import { Barcode } from "../domain/value-objects.ts";
import { createOpenPurchaseOrderHandler } from "../slices/open-purchase-order/handler.ts";
import { createReceiveCopiesHandler } from "../slices/receive-copies/handler.ts";
import { createSendPurchaseOrderHandler } from "../slices/send-purchase-order/handler.ts";
import type { AcquisitionsDeps } from "../slices/shared.ts";
import { FakeCirculationFacade } from "../testing/fakes.ts";
import { ACQUISITIONS_SCOPE } from "./acquisitions-scope.ts";
import { kyselyPurchaseOrderRepository } from "./kysely-purchase-order-repository.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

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
    runInUnitOfWork(managed.db, ACQUISITIONS_SCOPE, fn);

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

const WORK_A = "0193b2c0-0000-7000-8000-00000000000a";
const WORK_B = "0193b2c0-0000-7000-8000-00000000000b";
const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T11:30:00.000Z";

/** Pedido `open` com o item A (3 exemplares a R$ 89,90) e o item B (1 exemplar a R$ 45,00): o cenário de [3.1]. */
function anOpenOrder(): PurchaseOrder {
  return PurchaseOrder.open(
    {
      supplierName: "Livraria Central",
      items: [
        { workId: WORK_A, quantity: 3, unitPriceCents: 8990 },
        { workId: WORK_B, quantity: 1, unitPriceCents: 4500 },
      ],
    },
    NOW,
  );
}

describe("KyselyPurchaseOrderRepository: gravação do agregado, versão, códigos e rollback (PostgreSQL / PGlite)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  const inUnitOfWork = <T>(fn: (repo: ReturnType<typeof kyselyPurchaseOrderRepository>) => Promise<T>) =>
    runInUnitOfWork(managed.db, ACQUISITIONS_SCOPE, (trx) => fn(kyselyPurchaseOrderRepository(trx)));

  /** Grava um pedido `sent` e devolve o que o banco guardou. */
  async function aSentOrder(): Promise<PurchaseOrder> {
    const open = anOpenOrder();
    await inUnitOfWork((repo) => repo.insert(open));
    const sent = open.send(1, NOW);
    await inUnitOfWork((repo) => repo.save(sent, 1));
    return sent;
  }

  const lineOf = (order: PurchaseOrder, itemIndex: number, code: string) => ({
    itemId: order.props.items[itemIndex]!.props.id,
    barcode: Barcode.of(code),
  });

  test("[1.1] insert grava o pedido com os itens e findById devolve o mesmo agregado; id inexistente devolve null", async () => {
    const order = anOpenOrder();
    await inUnitOfWork((repo) => repo.insert(order));

    const found = await inUnitOfWork((repo) => repo.findById(order.props.id));
    expect(found?.props.supplierName.value).toBe("Livraria Central");
    expect(found?.props.status).toBe("open");
    expect(found?.props.version).toBe(1);
    expect(found?.props.createdAt).toBe(NOW);
    expect(found?.props.sentAt).toBeNull();
    expect(found?.props.receipts).toEqual([]);
    // Os itens voltam na ordem em que o pedido os abriu, com os totais recalculados
    expect(found?.props.items.map((item) => item.props.workId)).toEqual([WORK_A, WORK_B]);
    expect(found?.props.items.map((item) => item.total.cents)).toEqual([26970, 4500]);
    expect(found?.total.cents).toBe(31470);

    await expect(inUnitOfWork((repo) => repo.findById(newUuidV7()))).resolves.toBeNull();
  });

  test("[2.1] [2.3] save grava só se a version do banco for a esperada; a defasada vira version-conflict com currentVersion", async () => {
    const order = anOpenOrder();
    await inUnitOfWork((repo) => repo.insert(order));

    const sent = order.send(1, LATER);
    await inUnitOfWork((repo) => repo.save(sent, 1));
    const saved = await inUnitOfWork((repo) => repo.findById(order.props.id));
    expect(saved?.props).toMatchObject({ status: "sent", version: 2, sentAt: LATER, updatedAt: LATER });

    // Segunda gravação com a version antiga: o banco já está na 2
    await expect(inUnitOfWork((repo) => repo.save(order.cancel(1, LATER), 1))).rejects.toMatchObject({
      code: "version-conflict",
      currentVersion: 2,
    });
    const unchanged = await inUnitOfWork((repo) => repo.findById(order.props.id));
    expect(unchanged?.props.status).toBe("sent");

    // Pedido que não existe mais: not-found, não conflito
    const ghost = anOpenOrder();
    await expect(inUnitOfWork((repo) => repo.save(ghost.send(1, LATER), 1))).rejects.toMatchObject({ code: "not-found" });
  });

  test("[3.1] [7.2] o recebimento grava o Receipt, os códigos e o saldo do item, e findById devolve os recebimentos em ordem", async () => {
    const sent = await aSentOrder();
    const first = sent.receive(2, [lineOf(sent, 0, "ab-0001"), lineOf(sent, 0, "AB-0002")], LATER);
    await inUnitOfWork((repo) => repo.save(first.order, 2, first.receipt));
    const second = first.order.receive(3, [lineOf(sent, 1, "BB-0001")], LATER);
    await inUnitOfWork((repo) => repo.save(second.order, 3, second.receipt));

    const found = await inUnitOfWork((repo) => repo.findById(sent.props.id));
    expect(found?.props).toMatchObject({ status: "partially-received", version: 4 });
    expect(found?.props.items.map((item) => [item.props.receivedQuantity, item.remaining])).toEqual([
      [2, 1],
      [1, 0],
    ]);
    expect(found?.props.receipts.map((receipt) => receipt.id)).toEqual([first.receipt.id, second.receipt.id]);
    expect(found?.props.receipts[0]?.receivedAt).toBe(LATER);
    expect(found?.props.receipts[0]?.copies.map((copy) => [copy.barcode.value, copy.workId])).toEqual([
      ["AB-0001", WORK_A],
      ["AB-0002", WORK_A],
    ]);
    expect(found?.props.receipts[1]?.copies.map((copy) => copy.itemId)).toEqual([sent.props.items[1]?.props.id]);
  });

  test("[3.5] findReceivedBarcodes devolve só os códigos já recebidos, e o mesmo código em outro recebimento vira barcode-taken sem gravar nada", async () => {
    const sent = await aSentOrder();
    const first = sent.receive(2, [lineOf(sent, 0, "DUP-0001")], LATER);
    await inUnitOfWork((repo) => repo.save(first.order, 2, first.receipt));

    await expect(
      inUnitOfWork((repo) => repo.findReceivedBarcodes([Barcode.of("DUP-0001"), Barcode.of("NEW-0001")])),
    ).resolves.toEqual([Barcode.of("DUP-0001")]);
    await expect(inUnitOfWork((repo) => repo.findReceivedBarcodes([]))).resolves.toEqual([]);

    // O mesmo código lido de novo (neste ou em outro pedido) esbarra no UNIQUE (barcode)
    const again = first.order.receive(3, [lineOf(sent, 0, "dup-0001")], LATER);
    await expect(inUnitOfWork((repo) => repo.save(again.order, 3, again.receipt))).rejects.toMatchObject({
      code: "barcode-taken",
    });
    const other = await aSentOrder();
    const stolen = other.receive(2, [lineOf(other, 0, "DUP-0001")], LATER);
    await expect(inUnitOfWork((repo) => repo.save(stolen.order, 2, stolen.receipt))).rejects.toMatchObject({
      code: "barcode-taken",
    });

    // A transação do recebimento recusado voltou inteira: pedido, saldo e recebimentos como estavam
    const unchanged = await inUnitOfWork((repo) => repo.findById(sent.props.id));
    expect(unchanged?.props.version).toBe(3);
    expect(unchanged?.props.items[0]?.props.receivedQuantity).toBe(1);
    expect(unchanged?.props.receipts).toHaveLength(1);
    const untouched = await inUnitOfWork((repo) => repo.findById(other.props.id));
    expect(untouched?.props).toMatchObject({ status: "sent", version: 2 });
    expect(untouched?.props.receipts).toEqual([]);
  });

  test("[3.5] outra violação de unicidade (o mesmo id de recebimento) não vira barcode-taken: o erro do banco sobe como está", async () => {
    const sent = await aSentOrder();
    const first = sent.receive(2, [lineOf(sent, 0, "ID-0001")], LATER);
    await inUnitOfWork((repo) => repo.save(first.order, 2, first.receipt));

    // Mesmo recebimento (mesmo id) gravado de novo, com um código novo: esbarra no PK de receipts, não no UNIQUE (barcode)
    const second = first.order.receive(3, [lineOf(sent, 1, "ID-0002")], LATER);
    const failure = await inUnitOfWork((repo) => repo.save(second.order, 3, first.receipt)).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ code: "23505", constraint: "receipts_pkey" });
    expect(failure).not.toMatchObject({ code: "barcode-taken" });
  });

  test("[3.3] [CS-002] se o domínio deixasse passar, o CHECK do banco recusa o saldo acima do encomendado e vira receipt-exceeds-order", async () => {
    const sent = await aSentOrder();
    // Agregado montado à mão, fora das regras do domínio: o item B (1 encomendado) com 2 recebidos
    const overReceived = PurchaseOrder.reconstitute({
      ...sent.props,
      version: 3,
      items: [
        sent.props.items[0]!,
        PurchaseItem.reconstitute({ ...sent.props.items[1]!.props, receivedQuantity: 2 }),
      ],
    });
    const receipt = {
      id: newUuidV7(),
      receivedAt: LATER,
      copies: [
        { itemId: sent.props.items[1]!.props.id, workId: WORK_B, barcode: Barcode.of("CHK-0001") },
        { itemId: sent.props.items[1]!.props.id, workId: WORK_B, barcode: Barcode.of("CHK-0002") },
      ],
    };
    const forged = PurchaseOrder.reconstitute({ ...overReceived.props, receipts: [receipt] });

    await expect(inUnitOfWork((repo) => repo.save(forged, 2, receipt))).rejects.toMatchObject({
      code: "receipt-exceeds-order",
    });
    const unchanged = await inUnitOfWork((repo) => repo.findById(sent.props.id));
    expect(unchanged?.props).toMatchObject({ status: "sent", version: 2 });
    expect(unchanged?.props.items[1]?.props.receivedQuantity).toBe(0);
  });

  test("[3.6] [CS-002] duas confirmações em paralelo com a mesma version: só uma grava, a outra recebe version-conflict e o saldo não passa do encomendado", async () => {
    const sent = await aSentOrder();
    // Cada bibliotecária leu o pedido na version 2 e confirma o único exemplar que falta do item B (códigos diferentes)
    const [readByAna, readByBia] = await Promise.all([
      inUnitOfWork((repo) => repo.findById(sent.props.id)),
      inUnitOfWork((repo) => repo.findById(sent.props.id)),
    ]);
    const byAna = readByAna!.receive(2, [lineOf(sent, 1, "ANA-0001")], LATER);
    const byBia = readByBia!.receive(2, [lineOf(sent, 1, "BIA-0001")], LATER);

    const results = await Promise.allSettled([
      inUnitOfWork((repo) => repo.save(byAna.order, 2, byAna.receipt)),
      inUnitOfWork((repo) => repo.save(byBia.order, 2, byBia.receipt)),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict", currentVersion: 3 });
    const final = await inUnitOfWork((repo) => repo.findById(sent.props.id));
    expect(final?.props.items[1]?.props.receivedQuantity).toBe(1);
    expect(final?.props.receipts).toHaveLength(1);
  });

  test("[3.7] falha depois de gravar os códigos, antes do COMMIT: pedido, itens e códigos ficam como estavam", async () => {
    const sent = await aSentOrder();
    const received = sent.receive(2, [lineOf(sent, 0, "ROLL-0001"), lineOf(sent, 0, "ROLL-0002")], LATER);

    await expect(
      inUnitOfWork(async (repo) => {
        await repo.save(received.order, 2, received.receipt);
        throw new Error("falha injetada antes do COMMIT");
      }),
    ).rejects.toThrow("falha injetada");

    const unchanged = await inUnitOfWork((repo) => repo.findById(sent.props.id));
    expect(unchanged?.props).toMatchObject({ status: "sent", version: 2 });
    expect(unchanged?.props.items.map((item) => item.props.receivedQuantity)).toEqual([0, 0]);
    expect(unchanged?.props.receipts).toEqual([]);
    await expect(
      inUnitOfWork((repo) => repo.findReceivedBarcodes([Barcode.of("ROLL-0001"), Barcode.of("ROLL-0002")])),
    ).resolves.toEqual([]);
  });

  test("[7.1] list filtra por status, ordena por id DESC e o cursor percorre cada pedido uma única vez", async () => {
    const isolated = createManagedDatabase({ databaseUrl: "pglite://memory" });
    try {
      await migrateDatabase(isolated, MIGRATIONS_DIR);
      const inIsolated = <T>(fn: (repo: ReturnType<typeof kyselyPurchaseOrderRepository>) => Promise<T>) =>
        runInUnitOfWork(isolated.db, ACQUISITIONS_SCOPE, (trx) => fn(kyselyPurchaseOrderRepository(trx)));

      const ids: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        const order = anOpenOrder();
        await inIsolated((repo) => repo.insert(order));
        // pedidos 1 e 3 são enviados; os outros ficam abertos
        if (index % 2 === 1) await inIsolated((repo) => repo.save(order.send(1, LATER), 1));
        ids.push(order.props.id);
      }

      const sent = await inIsolated((repo) => repo.list({ status: "sent", limit: 20 }));
      expect(sent.items.map((order) => order.props.id)).toEqual([ids[3], ids[1]]);
      expect(sent.items.every((order) => order.props.status === "sent")).toBe(true);
      expect(sent.nextCursor).toBeNull();
      // Cada página já traz os itens do pedido
      expect(sent.items[0]?.props.items).toHaveLength(2);

      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await inIsolated((repo) => repo.list({ limit: 2, ...(cursor ? { cursor } : {}) }));
        seen.push(...page.items.map((order) => order.props.id));
        cursor = page.nextCursor ?? undefined;
        pages += 1;
      } while (cursor);
      expect(pages).toBe(3);
      expect(seen).toEqual([...ids].reverse());

      await expect(inIsolated((repo) => repo.list({ limit: 2, cursor: "lixo" }))).rejects.toMatchObject({
        code: "validation-error",
      });
    } finally {
      await isolated.close();
    }
  });
});

describe("Fatias da Aquisição sobre o PostgreSQL (PGlite): pipeline completo do mediador, atomicidade e concorrência", () => {
  let managed: ManagedDatabase;
  let circulation: FakeCirculationFacade;
  let deps: AcquisitionsDeps;
  let mediator: Mediator;
  const librarian = aPrincipal({ role: "librarian" });

  beforeEach(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
    circulation = new FakeCirculationFacade();
    deps = {
      catalog: {
        getWork: async (id) => ({ id, title: "Obra do Acervo", authors: [], subject: "Teste", isbn: null }),
        getWorksByIds: async (ids) =>
          new Map(ids.map((id) => [id, { id, title: "Obra do Acervo", authors: [], subject: "Teste", isbn: null }])),
      },
      circulation,
    };
    mediator = new Mediator({ db: managed.db });
  });

  afterEach(async () => {
    await managed.close();
  });

  /** Abre e envia um pedido de 1 exemplar pelas fatias reais; devolve o pedido `sent` (version 2). */
  async function aSentOrderOfOneCopy() {
    const opened = await mediator.send(
      createOpenPurchaseOrderHandler(deps),
      { supplierName: "Livraria Central", items: [{ workId: WORK_A, quantity: 1, unitPriceCents: 8990 }] },
      { principal: librarian },
    );
    return mediator.send(createSendPurchaseOrderHandler(deps), { orderId: opened.id, version: 1 }, { principal: librarian });
  }

  const auditActions = () =>
    runInUnitOfWork(managed.db, { role: "audit_reader", searchPath: "audit" }, async (trx) => {
      const result = await sql<{ action: string }>`SELECT action FROM audit.events ORDER BY id`.execute(trx);
      return result.rows.map((row) => row.action);
    });

  test("[3.1] [1.1] abre, envia e recebe pelo mediador: o pedido e o recebimento ficam no banco e a auditoria entra na mesma transação", async () => {
    const sent = await aSentOrderOfOneCopy();
    const result = await mediator.send(
      createReceiveCopiesHandler(deps),
      { orderId: sent.id, version: 2, copies: [{ itemId: sent.items[0]!.id, barcode: "AB-0001" }] },
      { principal: librarian },
    );

    expect(result.order).toMatchObject({ status: "received", version: 3 });
    const stored = await runInUnitOfWork(managed.db, ACQUISITIONS_SCOPE, (trx) =>
      kyselyPurchaseOrderRepository(trx).findById(sent.id),
    );
    expect(stored?.props.receipts[0]?.copies.map((copy) => copy.barcode.value)).toEqual(["AB-0001"]);
    await expect(auditActions()).resolves.toEqual([
      "purchase_order.opened",
      "purchase_order.sent",
      "purchase_order.copies_received",
    ]);
    expect(circulation.receivedEvents).toHaveLength(1);
  });

  test("[3.6] [CS-002] duas bibliotecárias confirmam o último exemplar ao mesmo tempo: só uma vence, a outra recebe version-conflict e o saldo fica em 1 de 1", async () => {
    const sent = await aSentOrderOfOneCopy();
    const receive = createReceiveCopiesHandler(deps);
    const byCopy = (barcode: string) => ({ orderId: sent.id, version: 2, copies: [{ itemId: sent.items[0]!.id, barcode }] });

    const results = await Promise.allSettled([
      mediator.send(receive, byCopy("ANA-0001"), { principal: librarian }),
      mediator.send(receive, byCopy("BIA-0001"), { principal: librarian }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict" });
    const stored = await runInUnitOfWork(managed.db, ACQUISITIONS_SCOPE, (trx) =>
      kyselyPurchaseOrderRepository(trx).findById(sent.id),
    );
    expect(stored?.props.items[0]?.props.receivedQuantity).toBe(1);
    expect(stored?.props.receipts).toHaveLength(1);
    expect(circulation.receivedEvents).toHaveLength(1);
  });

  test("[3.7] falha ao gravar os códigos, depois do UPDATE do pedido: nada fica no banco, a auditoria do recebimento não entra e a Circulação não é chamada", async () => {
    const sent = await aSentOrderOfOneCopy();
    const failing: AcquisitionsDeps = {
      ...deps,
      repositoryFor: (trx) => {
        const real = kyselyPurchaseOrderRepository(trx);
        return {
          insert: (order) => real.insert(order),
          findById: (id) => real.findById(id),
          findReceivedBarcodes: (barcodes) => real.findReceivedBarcodes(barcodes),
          list: (filter) => real.list(filter),
          save: async (order, expectedVersion, receipt) => {
            await real.save(order, expectedVersion, receipt);
            throw new Error("falha simulada depois de gravar os códigos");
          },
        };
      },
    };

    await expect(
      mediator.send(
        createReceiveCopiesHandler(failing),
        { orderId: sent.id, version: 2, copies: [{ itemId: sent.items[0]!.id, barcode: "ROLL-0001" }] },
        { principal: librarian },
      ),
    ).rejects.toThrow("falha simulada");

    const stored = await runInUnitOfWork(managed.db, ACQUISITIONS_SCOPE, (trx) =>
      kyselyPurchaseOrderRepository(trx).findById(sent.id),
    );
    expect(stored?.props).toMatchObject({ status: "sent", version: 2 });
    expect(stored?.props.receipts).toEqual([]);
    await expect(auditActions()).resolves.not.toContain("purchase_order.copies_received");
    expect(circulation.receivedEvents).toEqual([]);

    // A mesma confirmação, sem a falha, passa: o rollback não deixou o código preso
    await expect(
      mediator.send(
        createReceiveCopiesHandler(deps),
        { orderId: sent.id, version: 2, copies: [{ itemId: sent.items[0]!.id, barcode: "ROLL-0001" }] },
        { principal: librarian },
      ),
    ).resolves.toMatchObject({ order: { status: "received" } });
  });
});
