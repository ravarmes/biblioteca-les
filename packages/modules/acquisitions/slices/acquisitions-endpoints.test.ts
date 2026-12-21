// As sete rotas da Aquisição montadas num Hono sem banco nem autenticação real: o papel vem de um cabeçalho de teste.
// Confere a borda HTTP (status, Location, validação Zod, problema RFC 9457) e que as respostas cumprem o contrato.
import {
  PurchaseOrderPageSchema,
  PurchaseOrderSchema,
  ReceiveCopiesResultSchema,
  type InternalWorkSummary,
} from "@biblioteca/contract";
import { createApiRouter, installErrorHandlers, newUuidV7, requestIdMiddleware } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { InMemoryPurchaseOrderRepository } from "../infrastructure/in-memory-purchase-order-repository.ts";
import { FixedClock } from "../infrastructure/system-clock.ts";
import { registerAcquisitionsModule } from "../module.ts";
import { FakeCirculationFacade } from "../testing/fakes.ts";

function buildApp() {
  const workA: InternalWorkSummary = { id: newUuidV7(), title: "Domain-Driven Design", authors: [], subject: "Arquitetura", isbn: null };
  const circulation = new FakeCirculationFacade();
  const { mediator } = createInMemoryMediator();
  const app = createApiRouter();
  app.use("*", requestIdMiddleware());
  app.use("*", async (c, next) => {
    const role = c.req.header("x-test-role");
    if (role === "librarian" || role === "student") c.set("principal", aPrincipal({ role }));
    await next();
  });
  installErrorHandlers(app);
  registerAcquisitionsModule(app, mediator, {
    catalog: {
      getWork: async (id) => (id === workA.id ? workA : null),
      getWorksByIds: async (ids) => new Map(ids.filter((id) => id === workA.id).map((id) => [id, workA])),
    },
    circulation,
    clock: new FixedClock("2026-12-21T10:00:00.000Z"),
    repositoryFor: (() => {
      const repo = new InMemoryPurchaseOrderRepository();
      return () => repo;
    })(),
  });

  const call = (method: string, path: string, body?: unknown, role: "librarian" | "student" | null = "librarian") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", ...(role ? { "x-test-role": role } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { call, workA, circulation };
}

const BASE = "/api/v1/acquisitions/purchase-orders";

describe("Rotas HTTP da Aquisição (borda: status, Location, validação, problemas e contrato)", () => {
  test("[1.1] [2.1] [3.1] [6.1] [8.1] [7.2] o ciclo pelas rotas: 201 com Location, 200, 201 com recibo e pedido, 200 e o detalhe, cada resposta cumprindo o contrato", async () => {
    const { call, workA, circulation } = buildApp();

    const opened = await call("POST", BASE, { supplierName: "  Livraria Central  ", items: [{ workId: workA.id, quantity: 2, unitPriceCents: 8990 }] });
    expect(opened.status).toBe(201);
    const order = PurchaseOrderSchema.parse(await opened.json());
    expect(opened.headers.get("Location")).toBe(`${BASE}/${order.id}`);
    expect(order).toMatchObject({ supplierName: "Livraria Central", status: "open", version: 1, totalCents: 17980 });

    const sent = await call("POST", `${BASE}/${order.id}/send`, { version: 1 });
    expect(sent.status).toBe(200);
    expect(PurchaseOrderSchema.parse(await sent.json())).toMatchObject({ status: "sent", version: 2 });

    const itemId = order.items[0]!.id;
    const received = await call("POST", `${BASE}/${order.id}/receipts`, { version: 2, copies: [{ itemId, barcode: " ab-0001 " }] });
    expect(received.status).toBe(201);
    const result = ReceiveCopiesResultSchema.parse(await received.json());
    expect(result.order).toMatchObject({ status: "partially-received", version: 3 });
    expect(result.receipt.copies).toMatchObject([{ barcode: "AB-0001", workId: workA.id }]);
    expect(circulation.receivedEvents).toHaveLength(1);

    const closed = await call("POST", `${BASE}/${order.id}/close`, { version: 3 });
    expect(closed.status).toBe(200);
    expect(PurchaseOrderSchema.parse(await closed.json())).toMatchObject({ status: "closed", version: 4 });

    const detail = await call("GET", `${BASE}/${order.id}`);
    expect(detail.status).toBe(200);
    expect(PurchaseOrderSchema.parse(await detail.json()).items[0]).toMatchObject({ workTitle: "Domain-Driven Design", remainingQuantity: 1 });

    const other = PurchaseOrderSchema.parse(
      await (await call("POST", BASE, { supplierName: "Outra", items: [{ workId: workA.id, quantity: 1, unitPriceCents: 1 }] })).json(),
    );
    const cancelled = await call("POST", `${BASE}/${other.id}/cancel`, { version: 1 });
    expect(cancelled.status).toBe(200);
    expect(PurchaseOrderSchema.parse(await cancelled.json())).toMatchObject({ status: "cancelled" });
  });

  test("[1.2] [1.3] [3.5] corpo inválido responde 400 problem+json apontando o campo, e nada é aceito de campo desconhecido", async () => {
    const { call, workA } = buildApp();
    const item = { workId: workA.id, quantity: 1, unitPriceCents: 100 };

    const zero = await call("POST", BASE, { supplierName: "Livraria", items: [{ ...item, quantity: 0 }] });
    expect(zero.status).toBe(400);
    expect(zero.headers.get("content-type")).toContain("application/problem+json");
    expect(await zero.json()).toMatchObject({ type: "/problems/validation-error", errors: [{ field: "items.0.quantity" }] });

    const blank = await call("POST", BASE, { supplierName: "   ", items: [item] });
    expect(await blank.json()).toMatchObject({ status: 400, errors: [{ field: "supplierName" }] });
    const noItems = await call("POST", BASE, { supplierName: "Livraria", items: [] });
    expect(await noItems.json()).toMatchObject({ status: 400, errors: [{ field: "items" }] });
    const extra = await call("POST", BASE, { supplierName: "Livraria", items: [item], status: "sent" });
    expect(extra.status).toBe(400);

    const orderId = newUuidV7();
    const twice = await call("POST", `${BASE}/${orderId}/receipts`, {
      version: 1,
      copies: [{ itemId: newUuidV7(), barcode: "AB-0001" }, { itemId: newUuidV7(), barcode: "ab-0001" }],
    });
    expect(await twice.json()).toMatchObject({ status: 400, errors: [{ field: "copies.1.barcode" }] });
    const empty = await call("POST", `${BASE}/${orderId}/receipts`, { version: 1, copies: [] });
    expect(empty.status).toBe(400);
    const noVersion = await call("POST", `${BASE}/${orderId}/send`, {});
    expect(noVersion.status).toBe(400);
    const badId = await call("POST", `${BASE}/nao-e-uuid/cancel`, { version: 1 });
    expect(badId.status).toBe(400);
    const notJson = await call("POST", `${BASE}/${orderId}/close`, undefined);
    expect(notJson.status).toBe(400);
  });

  test("[1.4] [7.1] [7.2] obra fora do Acervo e pedido inexistente respondem 404; limit fora de 1..100 e cursor inválido, 400; a lista pagina por nextCursor", async () => {
    const { call, workA } = buildApp();

    const ghost = await call("POST", BASE, { supplierName: "Livraria", items: [{ workId: newUuidV7(), quantity: 1, unitPriceCents: 100 }] });
    expect(ghost.status).toBe(404);
    expect((await call("GET", `${BASE}/${newUuidV7()}`)).status).toBe(404);
    expect((await call("POST", `${BASE}/${newUuidV7()}/send`, { version: 1 })).status).toBe(404);

    for (const query of ["limit=0", "limit=101", "limit=x", "cursor=lixo", "status=draft", "foo=1"]) {
      expect((await call("GET", `${BASE}?${query}`)).status, query).toBe(400);
    }

    for (let index = 0; index < 3; index += 1) {
      await call("POST", BASE, { supplierName: `Livraria ${index}`, items: [{ workId: workA.id, quantity: 1, unitPriceCents: 100 }] });
    }
    const first = PurchaseOrderPageSchema.parse(await (await call("GET", `${BASE}?limit=2`)).json());
    expect(first.items.map((order) => order.supplierName)).toEqual(["Livraria 2", "Livraria 1"]);
    const second = PurchaseOrderPageSchema.parse(await (await call("GET", `${BASE}?limit=2&cursor=${first.nextCursor}`)).json());
    expect(second).toMatchObject({ items: [{ supplierName: "Livraria 0" }], nextCursor: null });
    const none = PurchaseOrderPageSchema.parse(await (await call("GET", `${BASE}?status=sent`)).json());
    expect(none.items).toEqual([]);
  });

  test("[1.5] sem sessão a rota responde 401 e o aluno, 403 problem+json, nas sete rotas, sem alterar nenhum pedido", async () => {
    const { call, workA } = buildApp();
    const order = PurchaseOrderSchema.parse(
      await (await call("POST", BASE, { supplierName: "Livraria", items: [{ workId: workA.id, quantity: 1, unitPriceCents: 100 }] })).json(),
    );
    const routes: [string, string, unknown][] = [
      ["POST", BASE, { supplierName: "X", items: [{ workId: workA.id, quantity: 1, unitPriceCents: 1 }] }],
      ["GET", BASE, undefined],
      ["GET", `${BASE}/${order.id}`, undefined],
      ["POST", `${BASE}/${order.id}/send`, { version: 1 }],
      ["POST", `${BASE}/${order.id}/receipts`, { version: 1, copies: [{ itemId: order.items[0]!.id, barcode: "AB-0001" }] }],
      ["POST", `${BASE}/${order.id}/cancel`, { version: 1 }],
      ["POST", `${BASE}/${order.id}/close`, { version: 1 }],
    ];
    for (const [method, path, body] of routes) {
      const denied = await call(method, path, body, "student");
      expect(denied.status, `${method} ${path}`).toBe(403);
      expect(await denied.json()).toMatchObject({ type: "/problems/forbidden" });
      expect((await call(method, path, body, null)).status, `${method} ${path}`).toBe(401);
    }
    const unchanged = PurchaseOrderSchema.parse(await (await call("GET", `${BASE}/${order.id}`)).json());
    expect(unchanged).toMatchObject({ status: "open", version: 1 });
    expect(PurchaseOrderPageSchema.parse(await (await call("GET", BASE)).json()).items).toHaveLength(1);
  });
});
