import type { CopiesReceivedEventV1, InternalWorkSummary, PurchaseOrderDto } from "@biblioteca/contract";
import { newUuidV7, type UseCase } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import type { CirculationFacade } from "@biblioteca/module-circulation/public";
import { describe, expect, test } from "vitest";
import { PurchaseOrder, type PurchaseOrderStatus } from "../domain/purchase-order.ts";
import { Barcode } from "../domain/value-objects.ts";
import { FixedClock } from "../infrastructure/system-clock.ts";
import { InMemoryPurchaseOrderRepository } from "../infrastructure/in-memory-purchase-order-repository.ts";
import { createCancelPurchaseOrderHandler } from "./cancel-purchase-order/handler.ts";
import { createClosePurchaseOrderHandler } from "./close-purchase-order/handler.ts";
import { createOpenPurchaseOrderHandler } from "./open-purchase-order/handler.ts";
import { createSendPurchaseOrderHandler } from "./send-purchase-order/handler.ts";
import type { AcquisitionsDeps } from "./shared.ts";

const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T15:30:00.000Z";

/** A `CirculationFacade` falsa: registra os eventos recebidos e responde os códigos que já "existem" na Circulação. */
class FakeCirculationFacade implements CirculationFacade {
  readonly receivedEvents: CopiesReceivedEventV1[] = [];
  readonly registeredBarcodes = new Set<string>();
  readonly lookups: (readonly string[])[] = [];

  async handleCopiesReceived(event: CopiesReceivedEventV1): Promise<void> {
    this.receivedEvents.push(event);
  }

  async findRegisteredBarcodes(barcodes: readonly string[]): Promise<string[]> {
    this.lookups.push(barcodes);
    return barcodes.filter((barcode) => this.registeredBarcodes.has(barcode));
  }
}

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
