import type { InternalWorkSummary, PurchaseOrderDto } from "@biblioteca/contract";
import { newUuidV7, type UseCase } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { PurchaseOrder, type PurchaseOrderStatus } from "../domain/purchase-order.ts";
import { Barcode } from "../domain/value-objects.ts";
import { FixedClock } from "../testing/fixed-clock.ts";
import { InMemoryPurchaseOrderRepository } from "../infrastructure/in-memory-purchase-order-repository.ts";
import { createCancelPurchaseOrderHandler } from "./cancel-purchase-order/handler.ts";
import { createClosePurchaseOrderHandler } from "./close-purchase-order/handler.ts";
import { createOpenPurchaseOrderHandler } from "./open-purchase-order/handler.ts";
import { createGetPurchaseOrderHandler } from "./get-purchase-order/handler.ts";
import { createListPurchaseOrdersHandler } from "./list-purchase-orders/handler.ts";
import { createReceiveCopiesHandler } from "./receive-copies/handler.ts";
import { createSendPurchaseOrderHandler } from "./send-purchase-order/handler.ts";
import { FakeCirculationFacade } from "../testing/fakes.ts";
import type { AcquisitionsDeps } from "./shared.ts";

const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T15:30:00.000Z";

function buildHarness() {
  const repo = new InMemoryPurchaseOrderRepository();
  const clock = new FixedClock(NOW);
  const circulation = new FakeCirculationFacade();
  const workA: InternalWorkSummary = {
    id: newUuidV7(),
    title: "Domain-Driven Design",
    authors: ["Eric Evans"],
    subject: "Arquitetura de Software",
    isbn: null,
  };
  const workB: InternalWorkSummary = {
    id: newUuidV7(),
    title: "Clean Architecture",
    authors: ["Robert C. Martin"],
    subject: "Engenharia de Software",
    isbn: null,
  };
  const works = new Map([workA, workB].map((work) => [work.id, work]));
  const catalogLookups: (readonly string[])[] = [];

  const deps: AcquisitionsDeps = {
    catalog: {
      getWork: async (id) => works.get(id) ?? null,
      getWorksByIds: async (ids) => {
        catalogLookups.push(ids);
        return new Map(ids.flatMap((id) => (works.has(id) ? [[id, works.get(id)!] as const] : [])));
      },
    },
    circulation,
    clock,
    repositoryFor: () => repo,
  };
  const { mediator, audit } = createInMemoryMediator();
  return { deps, mediator, audit, repo, clock, circulation, workA, workB, catalogLookups };
}

type Harness = ReturnType<typeof buildHarness>;

/**
 * Grava um pedido no estado pedido, montado pelo domínio (sem passar pelas fatias): o item A (3 exemplares a
 * R$ 89,90) e o item B (1 exemplar a R$ 45,00), como em [3.1]. `partially-received` já recebeu 2 de A.
 */
async function seedOrder(h: Harness, status: PurchaseOrderStatus): Promise<PurchaseOrder> {
  const open = PurchaseOrder.open(
    {
      supplierName: "Livraria Central",
      items: [
        { workId: h.workA.id, quantity: 3, unitPriceCents: 8990 },
        { workId: h.workB.id, quantity: 1, unitPriceCents: 4500 },
      ],
    },
    NOW,
  );
  const [itemA, itemB] = open.props.items.map((item) => item.props.id) as [string, string];
  const line = (itemId: string, code: string) => ({ itemId, barcode: Barcode.of(code) });
  const byStatus: Record<PurchaseOrderStatus, () => PurchaseOrder> = {
    open: () => open,
    sent: () => open.send(1, NOW),
    cancelled: () => open.cancel(1, NOW),
    "partially-received": () => open.send(1, NOW).receive(2, [line(itemA, "SEED-0001"), line(itemA, "SEED-0002")], NOW).order,
    received: () =>
      open
        .send(1, NOW)
        .receive(2, [line(itemA, "SEED-0001"), line(itemA, "SEED-0002"), line(itemA, "SEED-0003"), line(itemB, "SEED-0004")], NOW)
        .order,
    closed: () =>
      open.send(1, NOW).receive(2, [line(itemA, "SEED-0001"), line(itemA, "SEED-0002")], NOW).order.close(3, NOW),
  };
  const order = byStatus[status]();
  await h.repo.insert(order);
  return order;
}

const librarian = aPrincipal({ role: "librarian" });
const student = aPrincipal({ role: "student" });

describe("Fatias da Aquisição: abrir, enviar, cancelar e encerrar pedido de compra (spec 006)", () => {
  test("[1.1] abre o pedido com o fornecedor aparado, totais em centavos, version 1 e auditoria purchase_order.opened", async () => {
    const h = buildHarness();
    const open = createOpenPurchaseOrderHandler(h.deps);
    expect(open.name).toBe("acquisitions.open-purchase-order");

    const order = await h.mediator.send(
      open,
      {
        supplierName: "  Livraria Central  ",
        items: [
          { workId: h.workA.id, quantity: 1, unitPriceCents: 8990 },
          { workId: h.workB.id, quantity: 3, unitPriceCents: 4500 },
        ],
      },
      { principal: librarian },
    );

    expect(order).toMatchObject({
      status: "open",
      version: 1,
      supplierName: "Livraria Central",
      totalCents: 22490,
      createdAt: NOW,
      sentAt: null,
      cancelledAt: null,
      closedAt: null,
      receipts: [],
    });
    expect(order.items).toMatchObject([
      { workId: h.workA.id, workTitle: "Domain-Driven Design", quantity: 1, receivedQuantity: 0, remainingQuantity: 1, unitPriceCents: 8990, totalCents: 8990 },
      { workId: h.workB.id, workTitle: "Clean Architecture", quantity: 3, receivedQuantity: 0, remainingQuantity: 3, unitPriceCents: 4500, totalCents: 13500 },
    ]);
    // O que a resposta devolve é o que ficou gravado
    expect((await h.repo.findById(order.id))?.props.status).toBe("open");
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "purchase_order.opened",
      resourceType: "purchase_order",
      resourceId: order.id,
      actorId: librarian.userId,
      changes: { status: "open", itemCount: 2, totalCents: 22490 },
    });
    expect(JSON.stringify(h.audit.events)).not.toContain("Livraria Central");
  });

  test("[1.2] quantidade 0, negativa ou decimal e preço 0 são recusados apontando o campo e nada é gravado; 1 e 1 é o limite aceito", async () => {
    const h = buildHarness();
    const open = createOpenPurchaseOrderHandler(h.deps);
    const item = (overrides: object) => ({ workId: h.workA.id, quantity: 1, unitPriceCents: 1, ...overrides });
    const attempt = (items: object[]) => h.mediator.send(open, { supplierName: "Livraria", items } as never, { principal: librarian });

    for (const bad of [0, -1, 1.5]) {
      await expect(attempt([item({}), item({ quantity: bad })])).rejects.toMatchObject({
        code: "validation-error",
        errors: [{ field: "items.1.quantity" }],
      });
    }
    await expect(attempt([item({ unitPriceCents: 0 })])).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "items.0.unitPriceCents" }],
    });
    expect(h.repo.orders.size).toBe(0);

    const accepted = await attempt([item({})]);
    expect(accepted).toMatchObject({ status: "open", totalCents: 1 });
    expect(h.repo.orders.size).toBe(1);
  });

  test("[1.3] fornecedor vazio ou só com espaços e lista de itens vazia são recusados apontando supplierName ou items", async () => {
    const h = buildHarness();
    const open = createOpenPurchaseOrderHandler(h.deps);
    const items = [{ workId: h.workA.id, quantity: 1, unitPriceCents: 100 }];

    for (const supplierName of ["", "   "]) {
      await expect(h.mediator.send(open, { supplierName, items }, { principal: librarian })).rejects.toMatchObject({
        code: "validation-error",
        errors: [{ field: "supplierName" }],
      });
    }
    await expect(h.mediator.send(open, { supplierName: "Livraria", items: [] }, { principal: librarian })).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "items" }],
    });
    expect(h.repo.orders.size).toBe(0);
  });

  test("[1.4] obra fora do Acervo (sozinha ou junto de obras existentes) responde not-found e nenhum pedido é gravado", async () => {
    const h = buildHarness();
    const open = createOpenPurchaseOrderHandler(h.deps);
    const ghostId = newUuidV7();
    const ghost = { workId: ghostId, quantity: 1, unitPriceCents: 100 };
    const existing = { workId: h.workA.id, quantity: 2, unitPriceCents: 100 };

    for (const items of [[ghost], [existing, ghost]]) {
      await expect(h.mediator.send(open, { supplierName: "Livraria", items }, { principal: librarian })).rejects.toMatchObject({
        code: "not-found",
        detail: expect.stringContaining(ghostId),
      });
    }
    expect(h.repo.orders.size).toBe(0);
    // A conferência acontece no prepare, com uma só consulta ao Acervo por pedido
    expect(h.catalogLookups).toHaveLength(2);
  });

  test("[2.1] envia o pedido open: status sent, sentAt do relógio, version 2 e auditoria purchase_order.sent", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "open");
    h.clock.setNow(LATER);
    const send = createSendPurchaseOrderHandler(h.deps);
    expect(send.name).toBe("acquisitions.send-purchase-order");

    const sent = await h.mediator.send(send, { orderId: order.props.id, version: 1 }, { principal: librarian });

    expect(sent).toMatchObject({ id: order.props.id, status: "sent", sentAt: LATER, version: 2, updatedAt: LATER });
    expect(sent.items[0]).toMatchObject({ workTitle: "Domain-Driven Design" });
    expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status: "sent", version: 2 });
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "purchase_order.sent",
      resourceType: "purchase_order",
      resourceId: order.props.id,
      changes: { status: "sent", version: 2 },
    });
  });

  test("[2.2] pedido sent, partially-received, received, cancelled ou closed não é enviado: invalid-order-state e o pedido não muda", async () => {
    const h = buildHarness();
    const send = createSendPurchaseOrderHandler(h.deps);
    for (const status of ["sent", "partially-received", "received", "cancelled", "closed"] as const) {
      const order = await seedOrder(h, status);
      await expect(
        h.mediator.send(send, { orderId: order.props.id, version: order.props.version }, { principal: librarian }),
      ).rejects.toMatchObject({ code: "invalid-order-state" });
      expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status, version: order.props.version });
    }
    expect(h.audit.events).toEqual([]);
  });

  test("[2.3] version defasada ou dois envios ao mesmo tempo: só um vence e o outro recebe version-conflict com currentVersion", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "open");
    const send = createSendPurchaseOrderHandler(h.deps);

    const results = await Promise.allSettled([
      h.mediator.send(send, { orderId: order.props.id, version: 1 }, { principal: librarian }),
      h.mediator.send(send, { orderId: order.props.id, version: 1 }, { principal: librarian }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict", currentVersion: 2 });

    // E a version defasada num pedido que ainda estava cancelável
    const other = await seedOrder(h, "open");
    await expect(
      h.mediator.send(send, { orderId: other.props.id, version: 7 }, { principal: librarian }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 1 });
  });

  test("[6.1] cancela o pedido open ou sent: status cancelled, cancelledAt do relógio, version + 1 e auditoria purchase_order.cancelled", async () => {
    const h = buildHarness();
    const cancel = createCancelPurchaseOrderHandler(h.deps);
    expect(cancel.name).toBe("acquisitions.cancel-purchase-order");
    h.clock.setNow(LATER);

    for (const status of ["open", "sent"] as const) {
      const order = await seedOrder(h, status);
      const cancelled = await h.mediator.send(
        cancel,
        { orderId: order.props.id, version: order.props.version },
        { principal: librarian },
      );
      expect(cancelled).toMatchObject({
        status: "cancelled",
        cancelledAt: LATER,
        version: order.props.version + 1,
      });
      expect(h.audit.events.at(-1)).toMatchObject({
        action: "purchase_order.cancelled",
        resourceType: "purchase_order",
        resourceId: order.props.id,
        changes: { status: "cancelled", version: order.props.version + 1 },
      });
    }
  });

  test("[6.2] pedido já recebido em parte ou por inteiro não é cancelado: invalid-order-state e o pedido não muda", async () => {
    const h = buildHarness();
    const cancel = createCancelPurchaseOrderHandler(h.deps);
    for (const status of ["partially-received", "received"] as const) {
      const order = await seedOrder(h, status);
      await expect(
        h.mediator.send(cancel, { orderId: order.props.id, version: order.props.version }, { principal: librarian }),
      ).rejects.toMatchObject({ code: "invalid-order-state" });
      expect((await h.repo.findById(order.props.id))?.props.status).toBe(status);
    }
  });

  test("[6.3] pedido cancelled não é cancelado nem enviado de novo, e version defasada num pedido cancelável é version-conflict", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "cancelled");
    const input = { orderId: order.props.id, version: order.props.version };

    await expect(h.mediator.send(createCancelPurchaseOrderHandler(h.deps), input, { principal: librarian })).rejects.toMatchObject({
      code: "invalid-order-state",
    });
    await expect(h.mediator.send(createSendPurchaseOrderHandler(h.deps), input, { principal: librarian })).rejects.toMatchObject({
      code: "invalid-order-state",
    });

    const cancelable = await seedOrder(h, "sent");
    await expect(
      h.mediator.send(createCancelPurchaseOrderHandler(h.deps), { orderId: cancelable.props.id, version: 1 }, { principal: librarian }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });
    expect((await h.repo.findById(cancelable.props.id))?.props.status).toBe("sent");
  });

  test("[8.1] encerra o pedido partially-received: closed, closedAt, version + 1, o recebido e o saldo ficam, nenhum evento sai e purchase_order.closed é auditado", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "partially-received");
    h.clock.setNow(LATER);
    const close = createClosePurchaseOrderHandler(h.deps);
    expect(close.name).toBe("acquisitions.close-purchase-order");

    const closed = await h.mediator.send(
      close,
      { orderId: order.props.id, version: order.props.version },
      { principal: librarian },
    );

    expect(closed).toMatchObject({ status: "closed", closedAt: LATER, version: order.props.version + 1 });
    // O item A recebeu 2 de 3 e o saldo de 1 fica como não entregue; o B não chegou
    expect(closed.items.map((item) => [item.receivedQuantity, item.remainingQuantity])).toEqual([
      [2, 1],
      [0, 1],
    ]);
    expect(closed.receipts).toHaveLength(1);
    expect(h.circulation.receivedEvents).toEqual([]);
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "purchase_order.closed",
      resourceType: "purchase_order",
      resourceId: order.props.id,
      changes: { status: "closed", version: order.props.version + 1 },
    });
  });

  test("[8.2] pedido open, sent, received ou cancelled não é encerrado, e version defasada em partially-received é version-conflict", async () => {
    const h = buildHarness();
    const close = createClosePurchaseOrderHandler(h.deps);
    for (const status of ["open", "sent", "received", "cancelled"] as const) {
      const order = await seedOrder(h, status);
      await expect(
        h.mediator.send(close, { orderId: order.props.id, version: order.props.version }, { principal: librarian }),
      ).rejects.toMatchObject({ code: "invalid-order-state" });
      expect((await h.repo.findById(order.props.id))?.props.status).toBe(status);
    }

    const partial = await seedOrder(h, "partially-received");
    await expect(
      h.mediator.send(close, { orderId: partial.props.id, version: 1 }, { principal: librarian }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: partial.props.version });
  });

  test("[8.3] pedido closed não é enviado, cancelado nem encerrado de novo: invalid-order-state e nada é gravado", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "closed");
    const input = { orderId: order.props.id, version: order.props.version };
    for (const create of [createSendPurchaseOrderHandler, createCancelPurchaseOrderHandler, createClosePurchaseOrderHandler]) {
      await expect(h.mediator.send(create(h.deps), input, { principal: librarian })).rejects.toMatchObject({
        code: "invalid-order-state",
      });
    }
    expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status: "closed", version: order.props.version });
    expect(h.audit.events).toEqual([]);
  });

  test("pedido que não existe: send, cancel e close respondem not-found", async () => {
    const h = buildHarness();
    for (const create of [createSendPurchaseOrderHandler, createCancelPurchaseOrderHandler, createClosePurchaseOrderHandler]) {
      await expect(
        h.mediator.send(create(h.deps), { orderId: newUuidV7(), version: 1 }, { principal: librarian }),
      ).rejects.toMatchObject({ code: "not-found" });
    }
  });

  test("[1.5] aluno recebe forbidden em abrir, enviar, cancelar e encerrar, authz.denied é auditado e nenhum pedido muda", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "open");
    const cases: [string, UseCase<never, PurchaseOrderDto, never>, unknown][] = [
      ["acquisitions.open-purchase-order", createOpenPurchaseOrderHandler(h.deps) as never, { supplierName: "X", items: [] }],
      ["acquisitions.send-purchase-order", createSendPurchaseOrderHandler(h.deps) as never, { orderId: order.props.id, version: 1 }],
      ["acquisitions.cancel-purchase-order", createCancelPurchaseOrderHandler(h.deps) as never, { orderId: order.props.id, version: 1 }],
      ["acquisitions.close-purchase-order", createClosePurchaseOrderHandler(h.deps) as never, { orderId: order.props.id, version: 1 }],
    ];
    for (const [name, handler, input] of cases) {
      await expect(h.mediator.send(handler, input as never, { principal: student })).rejects.toMatchObject({ code: "forbidden" });
      expect(h.audit.events.at(-1)).toMatchObject({ action: "authz.denied", resourceId: name, result: "denied" });
    }
    expect(h.audit.events).toHaveLength(4);
    expect(h.repo.orders.size).toBe(1);
    expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status: "open", version: 1 });
  });
});

describe("Fatia da Aquisição: receber exemplares lendo o código de barras (spec 006 História 3)", () => {
  /** O item `index` (0 = A, 1 = B) do pedido semeado, e um exemplar lido dele. */
  const copyOf = (order: PurchaseOrder, index: number, barcode: string) => ({
    itemId: order.props.items[index]!.props.id,
    barcode,
  });

  test("[3.1] recebe 2 exemplares de A: saldo 1, pedido partially-received, códigos normalizados, auditoria e CopiesReceived v1 só depois do COMMIT", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const receive = createReceiveCopiesHandler(h.deps);
    expect(receive.name).toBe("acquisitions.receive-copies");

    const result = await h.mediator.send(
      receive,
      { orderId: order.props.id, version: 2, copies: [copyOf(order, 0, " ab-0001 "), copyOf(order, 0, "AB-0002")] },
      { principal: librarian },
    );

    expect(result.order).toMatchObject({ status: "partially-received", version: 3 });
    expect(result.order.items.map((item) => [item.receivedQuantity, item.remainingQuantity])).toEqual([
      [2, 1],
      [0, 1],
    ]);
    expect(result.receipt).toMatchObject({ receivedAt: NOW });
    expect(result.receipt.copies).toEqual([
      { itemId: order.props.items[0]!.props.id, workId: h.workA.id, barcode: "AB-0001" },
      { itemId: order.props.items[0]!.props.id, workId: h.workA.id, barcode: "AB-0002" },
    ]);
    expect(result.order.receipts).toEqual([result.receipt]);
    // Gravado normalizado
    const stored = await h.repo.findById(order.props.id);
    expect(stored?.props.receipts[0]?.copies.map((copy) => copy.barcode.value)).toEqual(["AB-0001", "AB-0002"]);
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "purchase_order.copies_received",
      resourceType: "purchase_order",
      resourceId: order.props.id,
      changes: { receiptId: result.receipt.id, copiesCount: 2, status: "partially-received", version: 3 },
    });
    // O contrato entregue à Circulação: v1, o recibo, a obra de A e os dois códigos
    expect(h.circulation.receivedEvents).toEqual([
      {
        eventId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        schemaVersion: 1,
        occurredAt: NOW,
        purchaseOrderId: order.props.id,
        receiptId: result.receipt.id,
        copies: [
          { workId: h.workA.id, barcode: "AB-0001" },
          { workId: h.workA.id, barcode: "AB-0002" },
        ],
      },
    ]);
    // A consulta à Circulação aconteceu uma vez, no prepare, já com os códigos normalizados
    expect(h.circulation.lookups).toEqual([["AB-0001", "AB-0002"]]);
  });

  test("[3.2] recebe exatamente o que falta, um de A e um de B: os dois itens zeram o saldo e o pedido vira received", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "partially-received");
    const receive = createReceiveCopiesHandler(h.deps);

    const result = await h.mediator.send(
      receive,
      { orderId: order.props.id, version: order.props.version, copies: [copyOf(order, 0, "AB-0003"), copyOf(order, 1, "BB-0001")] },
      { principal: librarian },
    );

    expect(result.order.status).toBe("received");
    expect(result.order.items.map((item) => item.remainingQuantity)).toEqual([0, 0]);
    expect(result.order.receipts).toHaveLength(2);
    expect(h.circulation.receivedEvents).toHaveLength(1);
  });

  test("[3.3] um exemplar a mais do que falta recusa o lote inteiro com receipt-exceeds-order, sem gravar nada nem publicar; em pedido received, qualquer exemplar", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "partially-received");
    const receive = createReceiveCopiesHandler(h.deps);
    const before = (await h.repo.findById(order.props.id))!.props;

    // Falta 1 de A: o primeiro exemplar caberia, o segundo não, e o lote cai inteiro
    await expect(
      h.mediator.send(
        receive,
        { orderId: order.props.id, version: before.version, copies: [copyOf(order, 0, "AB-0003"), copyOf(order, 0, "AB-0004")] },
        { principal: librarian },
      ),
    ).rejects.toMatchObject({ code: "receipt-exceeds-order" });

    const after = (await h.repo.findById(order.props.id))!.props;
    expect(after.version).toBe(before.version);
    expect(after.items.map((item) => item.props.receivedQuantity)).toEqual([2, 0]);
    expect(after.receipts).toHaveLength(1);
    await expect(h.repo.findReceivedBarcodes([Barcode.of("AB-0003"), Barcode.of("AB-0004")])).resolves.toEqual([]);
    expect(h.circulation.receivedEvents).toEqual([]);
    expect(h.audit.events).toEqual([]);

    const received = await seedOrder(h, "received");
    await expect(
      h.mediator.send(
        receive,
        { orderId: received.props.id, version: received.props.version, copies: [copyOf(received, 1, "BB-0009")] },
        { principal: librarian },
      ),
    ).rejects.toMatchObject({ code: "receipt-exceeds-order" });
  });

  test("[3.4] [6.3] [8.3] pedido open, cancelled ou closed não recebe exemplar: invalid-order-state e nada é gravado", async () => {
    const h = buildHarness();
    const receive = createReceiveCopiesHandler(h.deps);
    for (const status of ["open", "cancelled", "closed"] as const) {
      const order = await seedOrder(h, status);
      await expect(
        h.mediator.send(
          receive,
          { orderId: order.props.id, version: order.props.version, copies: [copyOf(order, 0, "AB-0001")] },
          { principal: librarian },
        ),
      ).rejects.toMatchObject({ code: "invalid-order-state" });
      expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status, version: order.props.version });
    }
    expect(h.circulation.receivedEvents).toEqual([]);
    expect(h.audit.events).toEqual([]);
  });

  test("[3.5] código já recebido (neste ou em outro pedido) ou já registrado na Circulação é barcode-taken; o mesmo código duas vezes na confirmação é validation-error", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const other = await seedOrder(h, "sent");
    const receive = createReceiveCopiesHandler(h.deps);
    const send = (target: PurchaseOrder, version: number, copies: { itemId: string; barcode: string }[]) =>
      h.mediator.send(receive, { orderId: target.props.id, version, copies }, { principal: librarian });

    await send(order, 2, [copyOf(order, 0, "DUP-0001"), copyOf(order, 0, "DUP-0002")]);
    h.circulation.receivedEvents.length = 0;

    // Já recebido neste pedido e em outro: a recusa diz quais códigos são
    await expect(send(order, 3, [copyOf(order, 0, "dup-0001"), copyOf(order, 0, "dup-0002")])).rejects.toMatchObject({
      code: "barcode-taken",
      detail: expect.stringContaining("DUP-0001, DUP-0002"),
    });
    await expect(send(other, 2, [copyOf(other, 0, "DUP-0001")])).rejects.toMatchObject({
      code: "barcode-taken",
      detail: expect.stringContaining("DUP-0001"),
    });

    // Já registrado como exemplar na Circulação: a conferência acontece no prepare
    h.circulation.registeredBarcodes.add("CIRC-0001").add("CIRC-0002");
    await expect(
      send(other, 2, [copyOf(other, 0, "circ-0001"), copyOf(other, 0, "NEW-0001"), copyOf(other, 0, "circ-0002")]),
    ).rejects.toMatchObject({
      code: "barcode-taken",
      detail: expect.stringContaining("CIRC-0001, CIRC-0002"),
    });

    // O mesmo código lido duas vezes na mesma confirmação
    await expect(send(other, 2, [copyOf(other, 0, "TWICE-01"), copyOf(other, 0, "twice-01")])).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "copies.1.barcode" }],
    });
    // Código fora do padrão da ADR-0006
    await expect(send(other, 2, [copyOf(other, 0, "x")])).rejects.toMatchObject({ code: "validation-error" });

    // Nada foi gravado nem publicado pelas tentativas recusadas
    expect((await h.repo.findById(other.props.id))?.props).toMatchObject({ status: "sent", version: 2 });
    expect((await h.repo.findById(order.props.id))?.props.version).toBe(3);
    expect(h.circulation.receivedEvents).toEqual([]);
  });

  test("[3.6] duas confirmações do último exemplar com a mesma version: só uma vence, a outra é version-conflict e o recebido nunca passa do encomendado", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const receive = createReceiveCopiesHandler(h.deps);

    const results = await Promise.allSettled([
      h.mediator.send(receive, { orderId: order.props.id, version: 2, copies: [copyOf(order, 1, "ANA-0001")] }, { principal: librarian }),
      h.mediator.send(receive, { orderId: order.props.id, version: 2, copies: [copyOf(order, 1, "BIA-0001")] }, { principal: librarian }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict", currentVersion: 3 });
    const final = (await h.repo.findById(order.props.id))!.props;
    expect(final.items[1]?.props.receivedQuantity).toBe(1);
    expect(final.receipts).toHaveLength(1);
    expect(h.circulation.receivedEvents).toHaveLength(1);
  });

  test("[3.7] falha ao gravar os códigos antes do COMMIT: o pedido não muda, a trilha não é escrita e a Circulação não é chamada", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const failing: AcquisitionsDeps = {
      ...h.deps,
      repositoryFor: () => ({
        insert: (newOrder) => h.repo.insert(newOrder),
        findById: (id) => h.repo.findById(id),
        findReceivedBarcodes: (barcodes) => h.repo.findReceivedBarcodes(barcodes),
        list: (filter) => h.repo.list(filter),
        save: async () => {
          throw new Error("falha simulada ao gravar os códigos");
        },
      }),
    };

    await expect(
      h.mediator.send(
        createReceiveCopiesHandler(failing),
        { orderId: order.props.id, version: 2, copies: [copyOf(order, 0, "AB-0001")] },
        { principal: librarian },
      ),
    ).rejects.toThrow("falha simulada");

    expect(h.circulation.receivedEvents).toEqual([]);
    expect(h.audit.events).toEqual([]);
    expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status: "sent", version: 2 });
  });

  test("[3.1] [RN-12] falha ao entregar o evento depois do COMMIT não desfaz o recebimento: o pedido fica gravado e a resposta é de sucesso", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    h.circulation.deliveryError = new Error("Circulação fora do ar");

    const result = await h.mediator.send(
      createReceiveCopiesHandler(h.deps),
      { orderId: order.props.id, version: 2, copies: [copyOf(order, 1, "BB-0001")] },
      { principal: librarian },
    );

    expect(h.circulation.deliveryAttempts).toBe(1);
    expect(result.order.status).toBe("partially-received");
    expect((await h.repo.findById(order.props.id))?.props.version).toBe(3);
    expect(h.audit.events.at(-1)).toMatchObject({ action: "purchase_order.copies_received" });
  });

  test("pedido que não existe, ou item de outro pedido: not-found, sem consultar a Circulação nem gravar", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const receive = createReceiveCopiesHandler(h.deps);

    await expect(
      h.mediator.send(receive, { orderId: newUuidV7(), version: 1, copies: [{ itemId: newUuidV7(), barcode: "AB-0001" }] }, { principal: librarian }),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(h.circulation.lookups).toEqual([]);

    await expect(
      h.mediator.send(receive, { orderId: order.props.id, version: 2, copies: [{ itemId: newUuidV7(), barcode: "AB-0001" }] }, { principal: librarian }),
    ).rejects.toMatchObject({ code: "not-found" });
    expect((await h.repo.findById(order.props.id))?.props.version).toBe(2);
  });
});

describe("Fatias da Aquisição: consultar pedidos de compra (spec 006 História 7)", () => {
  test("[7.1] lista só os pedidos do status pedido, em id DESC, e o cursor percorre cada pedido uma única vez com a última página sem nextCursor", async () => {
    const h = buildHarness();
    const list = createListPurchaseOrdersHandler(h.deps);
    expect(list.name).toBe("acquisitions.list-purchase-orders");
    expect(list.readOnly).toBe(true);
    const ids: Record<string, string[]> = { open: [], sent: [] };
    for (const status of ["open", "sent", "open", "sent", "sent", "open", "sent"] as const) {
      ids[status]!.push((await seedOrder(h, status)).props.id);
    }

    const sent = await h.mediator.send(list, { status: "sent", limit: 20 }, { principal: librarian });
    expect(sent.items.map((order) => order.id)).toEqual([...ids.sent!].reverse());
    expect(sent.items.every((order) => order.status === "sent")).toBe(true);
    expect(sent.nextCursor).toBeNull();

    const seen: string[] = [];
    let cursor: string | undefined;
    const pageSizes: number[] = [];
    do {
      const page = await h.mediator.send(list, { status: "sent", limit: 3, ...(cursor ? { cursor } : {}) }, { principal: librarian });
      seen.push(...page.items.map((order) => order.id));
      pageSizes.push(page.items.length);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual([...ids.sent!].reverse());
    expect(pageSizes).toEqual([3, 1]);

    // Sem filtro, vêm os sete
    const all = await h.mediator.send(list, { limit: 20 }, { principal: librarian });
    expect(all.items).toHaveLength(7);
  });

  test("[7.1] os títulos da página vêm do Acervo, numa consulta só com as obras dela; obra sumida do Acervo aparece como não identificada; cursor inválido é validation-error", async () => {
    const h = buildHarness();
    const list = createListPurchaseOrdersHandler(h.deps);
    const order = await seedOrder(h, "open");
    h.catalogLookups.length = 0;

    const page = await h.mediator.send(list, { limit: 20 }, { principal: librarian });
    expect(page.items[0]?.items.map((item) => item.workTitle)).toEqual(["Domain-Driven Design", "Clean Architecture"]);
    expect(h.catalogLookups).toEqual([[h.workA.id, h.workB.id]]);

    h.deps.catalog.getWorksByIds = async () => new Map();
    const ghosts = await h.mediator.send(list, { limit: 20 }, { principal: librarian });
    expect(ghosts.items.find((o) => o.id === order.props.id)?.items[0]?.workTitle).toBe("Obra não identificada");

    await expect(h.mediator.send(list, { limit: 20, cursor: "lixo" }, { principal: librarian })).rejects.toMatchObject({
      code: "validation-error",
    });
  });

  test("[7.2] detalha o pedido com dois recebimentos: títulos do Acervo, saldos, preços e os códigos lidos de cada recebimento; id inexistente é not-found", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const receive = createReceiveCopiesHandler(h.deps);
    const itemA = order.props.items[0]!.props.id;
    const itemB = order.props.items[1]!.props.id;
    h.clock.setNow("2026-12-21T11:00:00.000Z");
    await h.mediator.send(receive, { orderId: order.props.id, version: 2, copies: [{ itemId: itemA, barcode: "AB-0001" }] }, { principal: librarian });
    h.clock.setNow("2026-12-22T09:30:00.000Z");
    await h.mediator.send(
      receive,
      { orderId: order.props.id, version: 3, copies: [{ itemId: itemA, barcode: "AB-0002" }, { itemId: itemB, barcode: "BB-0001" }] },
      { principal: librarian },
    );
    const get = createGetPurchaseOrderHandler(h.deps);
    expect(get.name).toBe("acquisitions.get-purchase-order");
    expect(get.readOnly).toBe(true);

    const detail = await h.mediator.send(get, { orderId: order.props.id }, { principal: librarian });

    expect(detail).toMatchObject({ id: order.props.id, status: "partially-received", version: 4, totalCents: 31470 });
    expect(detail.items).toMatchObject([
      { workTitle: "Domain-Driven Design", quantity: 3, receivedQuantity: 2, remainingQuantity: 1, unitPriceCents: 8990, totalCents: 26970 },
      { workTitle: "Clean Architecture", quantity: 1, receivedQuantity: 1, remainingQuantity: 0, unitPriceCents: 4500, totalCents: 4500 },
    ]);
    expect(detail.receipts.map((receipt) => [receipt.receivedAt, receipt.copies.map((copy) => copy.barcode)])).toEqual([
      ["2026-12-21T11:00:00.000Z", ["AB-0001"]],
      ["2026-12-22T09:30:00.000Z", ["AB-0002", "BB-0001"]],
    ]);

    await expect(h.mediator.send(get, { orderId: newUuidV7() }, { principal: librarian })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  test("[1.5] aluno recebe forbidden em receber, listar e detalhar, e o authz.denied é auditado", async () => {
    const h = buildHarness();
    const order = await seedOrder(h, "sent");
    const cases: [UseCase<never, unknown, never>, unknown][] = [
      [createReceiveCopiesHandler(h.deps) as never, { orderId: order.props.id, version: 2, copies: [] }],
      [createListPurchaseOrdersHandler(h.deps) as never, { limit: 20 }],
      [createGetPurchaseOrderHandler(h.deps) as never, { orderId: order.props.id }],
    ];
    for (const [handler, input] of cases) {
      await expect(h.mediator.send(handler, input as never, { principal: student })).rejects.toMatchObject({ code: "forbidden" });
      expect(h.audit.events.at(-1)).toMatchObject({ action: "authz.denied", resourceId: handler.name, result: "denied" });
    }
    expect(h.audit.events).toHaveLength(3);
    expect(h.circulation.lookups).toEqual([]);
    expect((await h.repo.findById(order.props.id))?.props).toMatchObject({ status: "sent", version: 2 });
  });
});
