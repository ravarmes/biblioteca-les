import { type ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { Money } from "./money.ts";
import {
  PURCHASE_ORDER_STATUSES,
  PurchaseItem,
  PurchaseOrder,
  type PurchaseOrderStatus,
  type ReceiptLine,
} from "./purchase-order.ts";
import { Barcode, SupplierName } from "./value-objects.ts";

const WORK_A = "0193b2c0-0000-7000-8000-00000000000a";
const WORK_B = "0193b2c0-0000-7000-8000-00000000000b";
const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T11:30:00.000Z";

function problemOf(fn: () => unknown): ProblemError {
  try {
    fn();
  } catch (err) {
    return err as ProblemError;
  }
  throw new Error("Esperava um ProblemError");
}

/** Pedido `open` com o item A (3 exemplares a R$ 89,90) e o item B (1 exemplar a R$ 45,00): o cenário de [3.1]. */
function anOpenOrder(): PurchaseOrder {
  return PurchaseOrder.open(
    {
      supplierName: "  Livraria Central  ",
      items: [
        { workId: WORK_A, quantity: 3, unitPriceCents: 8990 },
        { workId: WORK_B, quantity: 1, unitPriceCents: 4500 },
      ],
    },
    NOW,
  );
}

/** O mesmo pedido já num estado qualquer, sem passar pelas transições (as transições são o que se testa). */
function inStatus(status: PurchaseOrderStatus): PurchaseOrder {
  return PurchaseOrder.reconstitute({ ...anOpenOrder().props, status });
}

function itemIds(order: PurchaseOrder): { a: string; b: string } {
  return { a: order.props.items[0]!.props.id, b: order.props.items[1]!.props.id };
}

function line(itemId: string, barcode: string): ReceiptLine {
  return { itemId, barcode: Barcode.of(barcode) };
}

describe("Objetos de valor da Aquisição (sem identidade, iguais pelo valor, nascem válidos)", () => {
  test("Money guarda centavos inteiros, soma, multiplica e recusa negativo, decimal e valor fora do inteiro seguro", () => {
    expect(Money.ofCents(0).cents).toBe(0);
    expect(Money.zero().equals(Money.ofCents(0))).toBe(true);
    expect(Money.ofCents(8990).plus(Money.ofCents(13500)).cents).toBe(22490);
    expect(Money.ofCents(4500).times(3).cents).toBe(13500);
    expect(Money.ofCents(4500).times(0).equals(Money.zero())).toBe(true);
    expect(Money.ofCents(150).equals(Money.ofCents(150))).toBe(true);
    expect(Money.ofCents(150).equals(Money.ofCents(151))).toBe(false);
    expect(Money.ofCents(Number.MAX_SAFE_INTEGER).cents).toBe(Number.MAX_SAFE_INTEGER);

    for (const bad of [-1, 0.5, 89.9, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const problem = problemOf(() => Money.ofCents(bad));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Valor em dinheiro inválido: use centavos inteiros, sem valor negativo.");
    }
    // Soma e produto também recusam o total que estoura o inteiro seguro (nada de ponto flutuante impreciso)
    expect(problemOf(() => Money.ofCents(Number.MAX_SAFE_INTEGER).plus(Money.ofCents(1))).code).toBe("validation-error");
    expect(problemOf(() => Money.ofCents(Number.MAX_SAFE_INTEGER).times(2)).code).toBe("validation-error");
    expect(problemOf(() => Money.ofCents(100).times(-1)).code).toBe("validation-error");
    expect(problemOf(() => Money.ofCents(3).times(0.5)).code).toBe("validation-error");
  });

  test("[1.3] SupplierName nasce sem espaços nas pontas, aceita 200 caracteres, recusa vazio e 201 e compara pelo valor", () => {
    expect(SupplierName.of("  Livraria Central  ").value).toBe("Livraria Central");
    expect(SupplierName.of(" Livraria Central ").equals(SupplierName.of("Livraria Central"))).toBe(true);
    expect(SupplierName.of("Livraria Central").equals(SupplierName.of("Livraria Norte"))).toBe(false);
    expect(SupplierName.of("F".repeat(200)).value).toHaveLength(200);
    expect(SupplierName.of(`  ${"F".repeat(200)}  `).value).toHaveLength(200);

    for (const bad of ["", "   ", "F".repeat(201)]) {
      const problem = problemOf(() => SupplierName.of(bad));
      expect(problem.code).toBe("validation-error");
      expect(problem.errors?.map((e) => e.field)).toEqual(["supplierName"]);
    }
    expect(problemOf(() => SupplierName.of("")).detail).toBe("Fornecedor inválido.");
    expect(problemOf(() => SupplierName.of("")).errors?.[0]?.message).toBe("fornecedor não pode ficar vazio");
    expect(problemOf(() => SupplierName.of("F".repeat(201))).detail).toBe("Fornecedor excede o limite.");
    expect(problemOf(() => SupplierName.of("F".repeat(201))).errors?.[0]?.message).toBe(
      "fornecedor deve ter no máximo 200 caracteres",
    );
  });

  test("[3.1] Barcode normaliza como a ADR-0006 (sem espaços nas pontas, maiúsculas), aceita 4 e 32 caracteres e recusa o resto", () => {
    expect(Barcode.of(" ab-0001 ").value).toBe("AB-0001");
    expect(Barcode.of(" ab-0001 ").equals(Barcode.of("AB-0001"))).toBe(true);
    expect(Barcode.of("AB-0001").equals(Barcode.of("AB-0002"))).toBe(false);
    expect(Barcode.of("AB-1").value).toBe("AB-1");
    expect(Barcode.of("A".repeat(32)).value).toHaveLength(32);

    for (const bad of ["AB1", "A".repeat(33), "AB 0001", "AB_0001", "AB-0001!", ""]) {
      const problem = problemOf(() => Barcode.of(bad));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Código de barras inválido.");
      expect(problem.errors).toEqual([
        { field: "barcode", message: "deve ter entre 4 e 32 caracteres alfanuméricos ou hífen" },
      ]);
    }
  });
});

describe("Agregado PurchaseOrder — abrir o pedido (spec 006, RN-09)", () => {
  test("[1.1] abre o pedido open, version 1, fornecedor sem espaços, itens sem recebimento e totais 8990 + 13500 = 22490", () => {
    const order = PurchaseOrder.open(
      {
        supplierName: "  Livraria Central  ",
        items: [
          { workId: WORK_A, quantity: 1, unitPriceCents: 8990 },
          { workId: WORK_B, quantity: 3, unitPriceCents: 4500 },
        ],
      },
      NOW,
    );

    expect(order.props).toMatchObject({
      status: "open",
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
      sentAt: null,
      cancelledAt: null,
      closedAt: null,
      receipts: [],
    });
    expect(order.props.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(order.props.supplierName.value).toBe("Livraria Central");

    const [first, second] = order.props.items;
    expect(first!.props).toMatchObject({ workId: WORK_A, quantity: 1, receivedQuantity: 0 });
    expect(first!.props.unitPrice.cents).toBe(8990);
    expect(first!.total.cents).toBe(8990);
    expect(first!.remaining).toBe(1);
    expect(second!.props).toMatchObject({ workId: WORK_B, quantity: 3, receivedQuantity: 0 });
    expect(second!.total.cents).toBe(13500);
    expect(second!.remaining).toBe(3);
    expect(first!.props.id).not.toBe(second!.props.id);
    expect(order.total.cents).toBe(22490);
  });

  test("[1.2] quantidade e preço: 0, negativo e decimal são recusados apontando o campo; 1 e 1 (limite inferior) abrem o pedido", () => {
    const open = (item: { quantity: number; unitPriceCents: number }) =>
      PurchaseOrder.open({ supplierName: "Livraria Central", items: [{ workId: WORK_A, ...item }] }, NOW);

    const atLimit = open({ quantity: 1, unitPriceCents: 1 });
    expect(atLimit.props.status).toBe("open");
    expect(atLimit.total.cents).toBe(1);

    for (const quantity of [0, -1, 1.5]) {
      const problem = problemOf(() => open({ quantity, unitPriceCents: 100 }));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Item do pedido inválido.");
      expect(problem.errors).toEqual([{ field: "items.0.quantity", message: "quantidade deve ser um inteiro >= 1" }]);
    }
    for (const unitPriceCents of [0, -1, 89.9]) {
      const problem = problemOf(() => open({ quantity: 1, unitPriceCents }));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Item do pedido inválido.");
      expect(problem.errors).toEqual([
        { field: "items.0.unitPriceCents", message: "preço unitário deve ser um inteiro de centavos >= 1" },
      ]);
    }

    // O índice do item inválido aparece no campo
    const second = problemOf(() =>
      PurchaseOrder.open(
        {
          supplierName: "Livraria Central",
          items: [
            { workId: WORK_A, quantity: 1, unitPriceCents: 100 },
            { workId: WORK_B, quantity: 0, unitPriceCents: 100 },
          ],
        },
        NOW,
      ),
    );
    expect(second.errors?.[0]?.field).toBe("items.1.quantity");
  });

  test("[1.2] teto numérico: quantidade e preço de 2147483647 (limite do integer do banco) abrem o pedido; 2147483648 é recusado apontando o campo", () => {
    const CEILING = 2_147_483_647;
    const open = (item: { quantity: number; unitPriceCents: number }) =>
      PurchaseOrder.open({ supplierName: "Livraria Central", items: [{ workId: WORK_A, ...item }] }, NOW);

    // No teto da quantidade (com preço baixo) e no teto do preço (com quantidade baixa) o total ainda cabe
    expect(open({ quantity: CEILING, unitPriceCents: 1 }).total.cents).toBe(CEILING);
    expect(open({ quantity: 1, unitPriceCents: CEILING }).total.cents).toBe(CEILING);

    const tooMany = problemOf(() => open({ quantity: CEILING + 1, unitPriceCents: 1 }));
    expect(tooMany.code).toBe("validation-error");
    expect(tooMany.detail).toBe("Item do pedido inválido.");
    expect(tooMany.errors).toEqual([{ field: "items.0.quantity", message: "quantidade deve ser no máximo 2147483647" }]);

    const tooExpensive = problemOf(() => open({ quantity: 1, unitPriceCents: CEILING + 1 }));
    expect(tooExpensive.code).toBe("validation-error");
    expect(tooExpensive.errors).toEqual([
      { field: "items.0.unitPriceCents", message: "preço unitário deve ser no máximo 2147483647 centavos" },
    ]);
  });

  test("[1.2] total fora do inteiro seguro é recusado na abertura (400), no item e na soma do pedido, e nada chega a ser gravado", () => {
    const CEILING = 2_147_483_647;
    // Cada campo cabe no integer do banco, mas 2147483647 x 2147483647 passa de Number.MAX_SAFE_INTEGER
    const item = problemOf(() =>
      PurchaseOrder.open(
        { supplierName: "Livraria Central", items: [{ workId: WORK_A, quantity: CEILING, unitPriceCents: CEILING }] },
        NOW,
      ),
    );
    expect(item.code).toBe("validation-error");
    expect(item.status).toBe(400);
    expect(item.errors).toEqual([
      { field: "items.0.unitPriceCents", message: "total do item (quantidade x preço) passa do limite de dinheiro" },
    ]);

    // Cada item cabe sozinho (4,5e15 < 9,007e15), mas os três juntos passam de MAX_SAFE_INTEGER
    const big = { quantity: 2_000_000_000, unitPriceCents: 2_000_000 };
    expect(PurchaseOrder.open({ supplierName: "Livraria Central", items: [{ workId: WORK_A, ...big }] }, NOW).total.cents).toBe(
      4_000_000_000_000_000,
    );
    const sum = problemOf(() =>
      PurchaseOrder.open(
        {
          supplierName: "Livraria Central",
          items: [
            { workId: WORK_A, ...big },
            { workId: WORK_B, ...big },
            { workId: WORK_A, ...big },
          ],
        },
        NOW,
      ),
    );
    expect(sum.code).toBe("validation-error");
    expect(sum.detail).toBe("O total do pedido passa do limite de dinheiro.");
    expect(sum.errors).toEqual([{ field: "items", message: "total do pedido passa do limite de dinheiro" }]);
  });

  test("[1.3] fornecedor vazio ou só com espaços e lista de itens vazia são recusados apontando o campo", () => {
    const item = { workId: WORK_A, quantity: 1, unitPriceCents: 100 };
    for (const supplierName of ["", "   "]) {
      const problem = problemOf(() => PurchaseOrder.open({ supplierName, items: [item] }, NOW));
      expect(problem.code).toBe("validation-error");
      expect(problem.errors?.map((e) => e.field)).toEqual(["supplierName"]);
    }
    const noItems = problemOf(() => PurchaseOrder.open({ supplierName: "Livraria Central", items: [] }, NOW));
    expect(noItems.code).toBe("validation-error");
    expect(noItems.detail).toBe("O pedido precisa de ao menos um item.");
    expect(noItems.errors).toEqual([{ field: "items", message: "informe ao menos um item" }]);
  });

  test("reconstitui o item e o pedido a partir do que veio do banco, sem revalidar nem mudar a versão", () => {
    const original = anOpenOrder();
    const item = PurchaseItem.reconstitute(original.props.items[0]!.props);
    expect(item.props).toEqual(original.props.items[0]!.props);
    expect(item.remaining).toBe(3);
    expect(PurchaseOrder.reconstitute(original.props).props).toBe(original.props);
  });

  test("a mesma obra em dois itens do mesmo pedido é aceita: cada item é independente", () => {
    const order = PurchaseOrder.open(
      {
        supplierName: "Livraria Central",
        items: [
          { workId: WORK_A, quantity: 1, unitPriceCents: 100 },
          { workId: WORK_A, quantity: 2, unitPriceCents: 90 },
        ],
      },
      NOW,
    );
    expect(order.props.items).toHaveLength(2);
    expect(order.total.cents).toBe(280);
  });
});

describe("Agregado PurchaseOrder — enviar, cancelar e encerrar (spec 006, RN-10, RN-14)", () => {
  const OTHER_STATUSES = (allowed: readonly PurchaseOrderStatus[]) =>
    PURCHASE_ORDER_STATUSES.filter((status) => !allowed.includes(status));

  test("a máquina do pedido tem os seis estados da spec", () => {
    expect(PURCHASE_ORDER_STATUSES).toEqual(["open", "sent", "partially-received", "received", "cancelled", "closed"]);
  });

  test("[2.1] envia o pedido open: sent, sentAt preenchido pelo relógio, version 2, e o original não muda", () => {
    const open = anOpenOrder();
    const sent = open.send(1, LATER);

    expect(sent.props).toMatchObject({ status: "sent", sentAt: LATER, version: 2, updatedAt: LATER, cancelledAt: null });
    expect(sent.props.id).toBe(open.props.id);
    expect(sent.props.items).toBe(open.props.items);
    expect(open.props).toMatchObject({ status: "open", sentAt: null, version: 1, updatedAt: NOW });
  });

  test("[2.2] enviar fora de open (sent, partially-received, received, cancelled, closed) é invalid-order-state e nada muda", () => {
    for (const status of OTHER_STATUSES(["open"])) {
      const order = inStatus(status);
      const problem = problemOf(() => order.send(1, LATER));
      expect(problem.code).toBe("invalid-order-state");
      expect(problem.status).toBe(409);
      expect(problem.detail).toBe(`O pedido está em estado '${status}' e não pode ser enviado ao fornecedor.`);
      expect(order.props.status).toBe(status);
      expect(order.props.version).toBe(1);
    }
  });

  test("[2.3] version defasada no envio é version-conflict com currentVersion, antes de conferir o estado", () => {
    const open = anOpenOrder();
    const stale = problemOf(() => open.send(2, LATER));
    expect(stale.code).toBe("version-conflict");
    expect(stale.status).toBe(409);
    expect(stale.currentVersion).toBe(1);
    expect(stale.detail).toBe("O pedido foi alterado por outra operação; recarregue antes de continuar.");

    // A versão é a primeira conferência: pedido já cancelado e versão errada -> version-conflict, não invalid-order-state
    const cancelled = inStatus("cancelled");
    expect(problemOf(() => cancelled.send(7, LATER)).code).toBe("version-conflict");
  });

  test("[6.1] cancela o pedido open e o sent: cancelled, cancelledAt do relógio e version + 1", () => {
    for (const status of ["open", "sent"] as const) {
      const cancelled = inStatus(status).cancel(1, LATER);
      expect(cancelled.props).toMatchObject({ status: "cancelled", cancelledAt: LATER, version: 2, updatedAt: LATER });
      expect(cancelled.props.closedAt).toBeNull();
    }
  });

  test("[6.2] [6.3] cancelar fora de open e sent (partially-received, received, cancelled, closed) é invalid-order-state", () => {
    for (const status of OTHER_STATUSES(["open", "sent"])) {
      const order = inStatus(status);
      const problem = problemOf(() => order.cancel(1, LATER));
      expect(problem.code).toBe("invalid-order-state");
      expect(problem.detail).toBe(`O pedido está em estado '${status}' e não pode ser cancelado.`);
      expect(order.props.status).toBe(status);
    }
  });

  test("[6.3] version defasada num pedido cancelável é version-conflict com currentVersion", () => {
    const problem = problemOf(() => inStatus("sent").cancel(5, LATER));
    expect(problem.code).toBe("version-conflict");
    expect(problem.currentVersion).toBe(1);
  });

  test("[8.1] encerra o pedido partially-received: closed, closedAt, version + 1, mantém receivedQuantity e o saldo como não entregue", () => {
    const sent = anOpenOrder().send(1, NOW);
    const ids = itemIds(sent);
    const partial = sent.receive(2, [line(ids.a, "AB-0001"), line(ids.a, "AB-0002")], NOW).order;
    expect(partial.props.status).toBe("partially-received");

    const closed = partial.close(partial.props.version, LATER);

    expect(closed.props).toMatchObject({ status: "closed", closedAt: LATER, version: partial.props.version + 1 });
    expect(closed.props.cancelledAt).toBeNull();
    const [itemA, itemB] = closed.props.items;
    expect(itemA!.props.receivedQuantity).toBe(2);
    expect(itemA!.remaining).toBe(1); // o saldo que o fornecedor não entregou
    expect(itemB!.props.receivedQuantity).toBe(0);
    expect(itemB!.remaining).toBe(1);
    expect(closed.props.receipts).toEqual(partial.props.receipts);
  });

  test("[8.2] encerrar fora de partially-received (open, sent, received, cancelled) é invalid-order-state e nada muda", () => {
    for (const status of OTHER_STATUSES(["partially-received"]).filter((s) => s !== "closed")) {
      const order = inStatus(status);
      const problem = problemOf(() => order.close(1, LATER));
      expect(problem.code).toBe("invalid-order-state");
      expect(problem.detail).toBe(`O pedido está em estado '${status}' e não pode ser encerrado.`);
      expect(order.props.status).toBe(status);
    }
  });

  test("[8.2] version defasada num pedido partially-received é version-conflict com currentVersion", () => {
    const partial = inStatus("partially-received");
    const problem = problemOf(() => partial.close(4, LATER));
    expect(problem.code).toBe("version-conflict");
    expect(problem.currentVersion).toBe(1);
  });

  test("[8.3] pedido closed não recebe, não envia, não cancela e não encerra de novo: tudo invalid-order-state", () => {
    const closed = inStatus("closed");
    const { a } = itemIds(closed);
    expect(problemOf(() => closed.send(1, LATER)).code).toBe("invalid-order-state");
    expect(problemOf(() => closed.cancel(1, LATER)).code).toBe("invalid-order-state");
    expect(problemOf(() => closed.close(1, LATER)).code).toBe("invalid-order-state");
    const receive = problemOf(() => closed.receive(1, [line(a, "AB-0001")], LATER));
    expect(receive.code).toBe("invalid-order-state");
    expect(receive.detail).toBe("O pedido está em estado 'closed' e não recebe exemplares.");
  });

  test("[6.3] pedido cancelled não cancela de novo, não envia, não encerra e não recebe", () => {
    const cancelled = inStatus("cancelled");
    const { a } = itemIds(cancelled);
    expect(problemOf(() => cancelled.cancel(1, LATER)).code).toBe("invalid-order-state");
    expect(problemOf(() => cancelled.send(1, LATER)).code).toBe("invalid-order-state");
    expect(problemOf(() => cancelled.close(1, LATER)).code).toBe("invalid-order-state");
    expect(problemOf(() => cancelled.receive(1, [line(a, "AB-0001")], LATER)).code).toBe("invalid-order-state");
  });
});

describe("Agregado PurchaseOrder — receber exemplares (spec 006, RN-11, RN-12)", () => {
  const aSentOrder = () => anOpenOrder().send(1, NOW);

  test("[3.1] recebe 2 de A: A fica com 2 recebidos e saldo 1, B intacto, partially-received, version + 1, códigos normalizados e evento CopiesReceived", () => {
    const sent = aSentOrder();
    const { a } = itemIds(sent);

    const { order, receipt, event } = sent.receive(
      sent.props.version,
      [line(a, " ab-0001 "), line(a, "AB-0002")],
      LATER,
    );

    expect(order.props).toMatchObject({ status: "partially-received", version: sent.props.version + 1, updatedAt: LATER });
    const [itemA, itemB] = order.props.items;
    expect(itemA!.props.receivedQuantity).toBe(2);
    expect(itemA!.remaining).toBe(1);
    expect(itemB!.props.receivedQuantity).toBe(0);
    expect(itemB!.remaining).toBe(1);
    expect(sent.props.items[0]!.props.receivedQuantity).toBe(0); // o agregado lido não muda

    expect(receipt.receivedAt).toBe(LATER);
    expect(receipt.copies.map((c) => [c.itemId, c.workId, c.barcode.value])).toEqual([
      [a, WORK_A, "AB-0001"],
      [a, WORK_A, "AB-0002"],
    ]);
    expect(order.props.receipts).toEqual([receipt]);

    expect(event).toMatchObject({
      type: "CopiesReceived",
      occurredAt: LATER,
      purchaseOrderId: order.props.id,
      receiptId: receipt.id,
      copies: [
        { workId: WORK_A, barcode: "AB-0001" },
        { workId: WORK_A, barcode: "AB-0002" },
      ],
    });
    expect(event.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(event.eventId).not.toBe(receipt.id);
  });

  test("[3.1] os recebimentos se acumulam: cada confirmação é um Receipt e o saldo vem da soma", () => {
    const sent = aSentOrder();
    const { a } = itemIds(sent);
    const first = sent.receive(2, [line(a, "AB-0001")], NOW);
    const second = first.order.receive(first.order.props.version, [line(a, "AB-0002")], LATER);

    expect(second.order.props.items[0]!.props.receivedQuantity).toBe(2);
    expect(second.order.props.items[0]!.remaining).toBe(1);
    expect(second.order.props.status).toBe("partially-received");
    expect(second.order.props.receipts.map((r) => r.id)).toEqual([first.receipt.id, second.receipt.id]);
    expect(first.receipt.id).not.toBe(second.receipt.id);
  });

  test("[3.2] receber exatamente o que falta (um de cada) fecha os dois itens e o pedido vira received", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);
    const first = sent.receive(2, [line(a, "AB-0001"), line(a, "AB-0002")], NOW).order;
    expect(first.props.status).toBe("partially-received");

    const { order } = first.receive(first.props.version, [line(a, "AB-0003"), line(b, "BB-0001")], LATER);

    expect(order.props.status).toBe("received");
    expect(order.props.items.map((item) => item.remaining)).toEqual([0, 0]);
    expect(order.props.items.map((item) => item.props.receivedQuantity)).toEqual([3, 1]);

    // Cada exemplar do evento leva a obra do item dele, não a do primeiro item do pedido
    const lastReceipt = order.props.receipts[1]!;
    expect(lastReceipt.copies.map((c) => [c.itemId, c.workId])).toEqual([
      [a, WORK_A],
      [b, WORK_B],
    ]);
  });

  test("[3.1] o evento CopiesReceived leva o workId de cada item do lote misto", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);
    const { event } = sent.receive(2, [line(b, "BB-0001"), line(a, "AB-0001")], LATER);
    expect(event.copies).toEqual([
      { workId: WORK_B, barcode: "BB-0001" },
      { workId: WORK_A, barcode: "AB-0001" },
    ]);
  });

  test("[3.2] recebe tudo de uma vez a partir de sent: vai direto para received", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);
    const { order } = sent.receive(
      2,
      [line(a, "AB-0001"), line(a, "AB-0002"), line(a, "AB-0003"), line(b, "BB-0001")],
      LATER,
    );
    expect(order.props.status).toBe("received");
  });

  test("[3.3] um exemplar a mais do que falta recusa o recebimento inteiro (receipt-exceeds-order), inclusive o que caberia", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);
    const partial = sent.receive(2, [line(a, "AB-0001"), line(a, "AB-0002")], NOW).order; // falta 1 de A

    // Falta 1 de A e o lote traz 2 de A: passa de 1, e o BB-0001 (que caberia) também não é recebido
    const problem = problemOf(() =>
      partial.receive(partial.props.version, [line(b, "BB-0001"), line(a, "AB-0003"), line(a, "AB-0004")], LATER),
    );
    expect(problem.code).toBe("receipt-exceeds-order");
    expect(problem.status).toBe(409);
    expect(problem.detail).toBe(`O recebimento passa do encomendado: faltam 1 exemplar(es) do item ${a}, mas vieram 2.`);

    // O agregado lido não mudou: nem quantidades, nem versão, nem recebimentos
    expect(partial.props.items.map((item) => item.props.receivedQuantity)).toEqual([2, 0]);
    expect(partial.props.version).toBe(3);
    expect(partial.props.receipts).toHaveLength(1);
  });

  test("[3.3] o limite é exato: faltando 1, receber 1 passa e receber 2 recusa; a soma das linhas do mesmo item conta", () => {
    const sent = aSentOrder();
    const { b } = itemIds(sent);
    expect(sent.receive(2, [line(b, "BB-0001")], LATER).order.props.status).toBe("partially-received");
    expect(problemOf(() => sent.receive(2, [line(b, "BB-0001"), line(b, "BB-0002")], LATER)).code).toBe(
      "receipt-exceeds-order",
    );

    // Várias linhas do mesmo item somam: 4 de A num item de 3
    const { a } = itemIds(sent);
    const four = [line(a, "AB-0001"), line(a, "AB-0002"), line(a, "AB-0003"), line(a, "AB-0004")];
    expect(problemOf(() => sent.receive(2, four, LATER)).code).toBe("receipt-exceeds-order");
    expect(sent.receive(2, four.slice(0, 3), LATER).order.props.items[0]!.props.receivedQuantity).toBe(3);
  });

  test("[3.3] pedido received: qualquer exemplar novo recebe receipt-exceeds-order, porque nada falta", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);
    const everything = [line(a, "AB-0001"), line(a, "AB-0002"), line(a, "AB-0003"), line(b, "BB-0001")];
    const received = sent.receive(2, everything, NOW).order;
    expect(received.props.status).toBe("received");

    for (const itemId of [a, b]) {
      const problem = problemOf(() => received.receive(received.props.version, [line(itemId, "ZZ-0001")], LATER));
      expect(problem.code).toBe("receipt-exceeds-order");
      expect(problem.status).toBe(409);
    }
  });

  test("[3.4] pedido open (ainda não enviado) e cancelled não recebem exemplares: invalid-order-state", () => {
    for (const status of ["open", "cancelled"] as const) {
      const order = inStatus(status);
      const { a } = itemIds(order);
      const problem = problemOf(() => order.receive(1, [line(a, "AB-0001")], LATER));
      expect(problem.code).toBe("invalid-order-state");
      expect(problem.detail).toBe(`O pedido está em estado '${status}' e não recebe exemplares.`);
      expect(order.props.items[0]!.props.receivedQuantity).toBe(0);
    }
  });

  test("[3.6] version defasada no recebimento é version-conflict com currentVersion e é a primeira conferência", () => {
    const sent = aSentOrder();
    const { a } = itemIds(sent);
    const stale = problemOf(() => sent.receive(1, [line(a, "AB-0001")], LATER));
    expect(stale.code).toBe("version-conflict");
    expect(stale.currentVersion).toBe(2);

    // Versão errada vence o estado inválido e o item desconhecido: ela é conferida antes de tudo
    const open = inStatus("open");
    expect(problemOf(() => open.receive(9, [line(a, "AB-0001")], LATER)).code).toBe("version-conflict");
  });

  test("itemId fora do pedido é not-found e é conferido antes do saldo, mesmo com outro item estourando", () => {
    const sent = aSentOrder();
    const { a } = itemIds(sent);
    const alien = "0193b2c0-0000-7000-8000-0000000000ff";
    const problem = problemOf(() => sent.receive(2, [line(a, "AB-0001"), line(alien, "AB-0002")], LATER));
    expect(problem.code).toBe("not-found");
    expect(problem.status).toBe(404);
    expect(problem.detail).toBe(`O item ${alien} não pertence a este pedido.`);

    const overAndAlien = [line(a, "AB-0001"), line(a, "AB-0002"), line(a, "AB-0003"), line(a, "AB-0004"), line(alien, "ZZ-0001")];
    expect(problemOf(() => sent.receive(2, overAndAlien, LATER)).code).toBe("not-found");
  });

  test("estado é conferido antes do item: pedido open com item desconhecido é invalid-order-state", () => {
    const open = inStatus("open");
    const alien = "0193b2c0-0000-7000-8000-0000000000ff";
    expect(problemOf(() => open.receive(1, [line(alien, "AB-0001")], LATER)).code).toBe("invalid-order-state");
  });

  test("confirmação sem exemplares ou com o mesmo código duas vezes é validation-error (o Receipt não repete código)", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);

    const empty = problemOf(() => sent.receive(2, [], LATER));
    expect(empty.code).toBe("validation-error");
    expect(empty.detail).toBe("A confirmação de recebimento precisa de ao menos um exemplar.");
    expect(empty.errors).toEqual([{ field: "copies", message: "informe ao menos um exemplar" }]);

    const repeated = problemOf(() => sent.receive(2, [line(a, "ab-0001"), line(b, " AB-0001 ")], LATER));
    expect(repeated.code).toBe("validation-error");
    expect(repeated.detail).toBe("O código AB-0001 foi lido duas vezes na mesma confirmação.");
    expect(repeated.errors).toEqual([
      { field: "copies.1.barcode", message: "código de barras repetido na mesma confirmação" },
    ]);
  });

  test("o estado derivado olha todos os itens: faltando só um deles o pedido segue partially-received", () => {
    const sent = aSentOrder();
    const { a, b } = itemIds(sent);
    const onlyB = sent.receive(2, [line(b, "BB-0001")], LATER).order;
    expect(onlyB.props.status).toBe("partially-received");
    const allA = onlyB.receive(3, [line(a, "AB-0001"), line(a, "AB-0002"), line(a, "AB-0003")], LATER).order;
    expect(allA.props.status).toBe("received");
  });

  test("o total do pedido não muda ao receber: é o encomendado, não o recebido", () => {
    const sent = aSentOrder();
    const { a } = itemIds(sent);
    const { order } = sent.receive(2, [line(a, "AB-0001")], LATER);
    expect(order.total.cents).toBe(31470); // 3 x 8990 + 1 x 4500
    expect(order.total.cents).toBe(sent.total.cents);
  });
});
