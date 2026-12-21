import { describe, expect, test } from "vitest";
import {
  BarcodeSchema,
  CopiesReceivedEventV1Schema,
  CopyReturnedEventV1Schema,
  CreateWorkRequestSchema,
  ListAuditEventsQuerySchema,
  ListPurchaseOrdersQuerySchema,
  NewCopyReservedEventV1Schema,
  OpenPurchaseOrderRequestSchema,
  PROBLEM_CODES,
  PurchaseOrderStatusSchema,
  ReceiveCopiesRequestSchema,
  UpdateFineRateRequestSchema,
} from "./index.ts";

describe("Contratos Zod compartilhados (@biblioteca/contract)", () => {
  test("normaliza código de barras e rejeita campos extras (strict)", () => {
    expect(BarcodeSchema.parse("  lib-001  ")).toBe("LIB-001");
    expect(() =>
      CreateWorkRequestSchema.parse({
        title: "Clean Architecture",
        authors: ["Robert C. Martin"],
        subject: "Engenharia de Software",
        extraField: true,
      }),
    ).toThrow();
  });

  test("valida faixa inteira da multa diária e janela temporal de auditoria", () => {
    expect(UpdateFineRateRequestSchema.parse({ dailyRateCents: 100, version: 1 })).toEqual({
      dailyRateCents: 100,
      version: 1,
    });
    expect(() => UpdateFineRateRequestSchema.parse({ dailyRateCents: 0, version: 1 })).toThrow();
    expect(() =>
      ListAuditEventsQuerySchema.parse({
        from: "2026-11-10T12:00:00Z",
        to: "2026-11-10T11:00:00Z",
      }),
    ).toThrow();
  });

  test("valida payload de evento CopyReturned v1", () => {
    const parsed = CopyReturnedEventV1Schema.parse({
      eventId: "0193b2c0-0000-7000-8000-000000000001",
      schemaVersion: 1,
      occurredAt: "2026-11-10T14:00:00Z",
      copyId: "0193b2c0-0000-7000-8000-000000000002",
      barcode: "lib-101",
      workId: "0193b2c0-0000-7000-8000-000000000003",
      workTitle: "Domain-Driven Design",
      assignedHold: null,
    });
    expect(parsed.barcode).toBe("LIB-101");
  });

  describe("Aquisição (spec 006)", () => {
    const WORK_A = "0193b2c0-0000-7000-8000-00000000000a";
    const WORK_B = "0193b2c0-0000-7000-8000-00000000000b";
    const ITEM_A = "0193b2c0-0000-7000-8000-0000000000a1";
    const ITEM_B = "0193b2c0-0000-7000-8000-0000000000b1";

    const item = (overrides: Record<string, unknown> = {}) => ({
      workId: WORK_A,
      quantity: 1,
      unitPriceCents: 8990,
      ...overrides,
    });

    function fieldsOf(parse: () => unknown): string[] {
      try {
        parse();
      } catch (err) {
        return (err as { issues: { path: (string | number)[] }[] }).issues.map((issue) => issue.path.join("."));
      }
      return [];
    }

    test("[1.1] abre pedido com fornecedor sem espaços nas pontas e itens inteiros em centavos", () => {
      const parsed = OpenPurchaseOrderRequestSchema.parse({
        supplierName: "  Livraria Central  ",
        items: [item(), item({ workId: WORK_B, quantity: 3, unitPriceCents: 4500 })],
      });
      expect(parsed.supplierName).toBe("Livraria Central");
      expect(parsed.items.map((i) => [i.quantity, i.unitPriceCents])).toEqual([
        [1, 8990],
        [3, 4500],
      ]);
    });

    test("[1.2] quantidade e preço: 0, negativo e decimal são recusados com o campo apontado; 1 e 1 (limite) passam", () => {
      const open = (overrides: Record<string, unknown>) =>
        OpenPurchaseOrderRequestSchema.parse({ supplierName: "Livraria Central", items: [item(overrides)] });

      expect(open({ quantity: 1, unitPriceCents: 1 }).items[0]).toMatchObject({ quantity: 1, unitPriceCents: 1 });

      for (const quantity of [0, -1, 1.5]) {
        expect(fieldsOf(() => open({ quantity }))).toEqual(["items.0.quantity"]);
      }
      for (const unitPriceCents of [0, -1, 89.9]) {
        expect(fieldsOf(() => open({ unitPriceCents }))).toEqual(["items.0.unitPriceCents"]);
      }
    });

    test("[1.2] teto numérico: quantidade e preço aceitam 2147483647 (integer do banco) e recusam 2147483648 apontando o campo", () => {
      const open = (overrides: Record<string, unknown>) =>
        OpenPurchaseOrderRequestSchema.parse({ supplierName: "Livraria Central", items: [item(overrides)] });

      expect(open({ quantity: 2_147_483_647 }).items[0]?.quantity).toBe(2_147_483_647);
      expect(open({ unitPriceCents: 2_147_483_647 }).items[0]?.unitPriceCents).toBe(2_147_483_647);
      expect(fieldsOf(() => open({ quantity: 2_147_483_648 }))).toEqual(["items.0.quantity"]);
      expect(fieldsOf(() => open({ unitPriceCents: 2_147_483_648 }))).toEqual(["items.0.unitPriceCents"]);
    });

    test("[1.3] fornecedor vazio ou só com espaços, lista de itens vazia ou com 101 e campo desconhecido são recusados", () => {
      const open = (body: Record<string, unknown>) =>
        OpenPurchaseOrderRequestSchema.parse({ supplierName: "Livraria Central", items: [item()], ...body });

      expect(fieldsOf(() => open({ supplierName: "" }))).toEqual(["supplierName"]);
      expect(fieldsOf(() => open({ supplierName: "    " }))).toEqual(["supplierName"]);
      expect(open({ supplierName: "F".repeat(200) }).supplierName).toHaveLength(200);
      expect(fieldsOf(() => open({ supplierName: "F".repeat(201) }))).toEqual(["supplierName"]);

      expect(fieldsOf(() => open({ items: [] }))).toEqual(["items"]);
      expect(open({ items: Array.from({ length: 100 }, () => item()) }).items).toHaveLength(100);
      expect(fieldsOf(() => open({ items: Array.from({ length: 101 }, () => item()) }))).toEqual(["items"]);

      expect(() => open({ extra: true })).toThrow();
      expect(() => open({ items: [item({ extra: true })] })).toThrow();
      expect(() => open({ items: [item({ workId: "não-é-uuid" })] })).toThrow();
    });

    test("[3.1] [3.5] recebimento normaliza os códigos e recusa lista vazia, com 101, código fora do padrão e código repetido no corpo", () => {
      const receive = (copies: unknown[], version: number = 1) =>
        ReceiveCopiesRequestSchema.parse({ version, copies });
      const copy = (barcode: string, itemId: string = ITEM_A) => ({ itemId, barcode });

      expect(receive([copy(" ab-0001 "), copy("AB-0002")]).copies.map((c) => c.barcode)).toEqual(["AB-0001", "AB-0002"]);

      expect(fieldsOf(() => receive([]))).toEqual(["copies"]);
      const hundred = Array.from({ length: 100 }, (_, i) => copy(`LIB-${String(i).padStart(4, "0")}`));
      expect(receive(hundred).copies).toHaveLength(100);
      expect(fieldsOf(() => receive([...hundred, copy("LIB-9999")]))).toEqual(["copies"]);

      expect(fieldsOf(() => receive([copy("ab 01")]))).toEqual(["copies.0.barcode"]);
      expect(fieldsOf(() => receive([copy("AB-0001")], 0))).toEqual(["version"]);

      // O mesmo código lido duas vezes na mesma confirmação, ainda que com caixa e itens diferentes
      expect(fieldsOf(() => receive([copy("AB-0001"), copy("ab-0001", ITEM_B)]))).toEqual(["copies.1.barcode"]);
      expect(() => receive([{ itemId: ITEM_A, barcode: "AB-0001", extra: 1 }])).toThrow();
    });

    test("[7.1] filtro por estado aceita só os 6 estados do pedido e a paginação segue ADR-0020", () => {
      for (const status of ["open", "sent", "partially-received", "received", "cancelled", "closed"]) {
        expect(PurchaseOrderStatusSchema.parse(status)).toBe(status);
        expect(ListPurchaseOrdersQuerySchema.parse({ status }).status).toBe(status);
      }
      expect(() => PurchaseOrderStatusSchema.parse("draft")).toThrow();
      expect(ListPurchaseOrdersQuerySchema.parse({})).toEqual({ limit: 20 });
      expect(() => ListPurchaseOrdersQuerySchema.parse({ limit: 0 })).toThrow();
      expect(() => ListPurchaseOrdersQuerySchema.parse({ limit: 101 })).toThrow();
    });

    test("[4.5] evento CopiesReceived v1 normaliza os códigos e recusa schemaVersion 2 e campo extra", () => {
      const event = {
        eventId: "0193b2c0-0000-7000-8000-000000000001",
        schemaVersion: 1,
        occurredAt: "2026-12-21T14:00:00Z",
        purchaseOrderId: "0193b2c0-0000-7000-8000-000000000002",
        receiptId: "0193b2c0-0000-7000-8000-000000000003",
        copies: [{ workId: WORK_A, barcode: "ab-0001" }],
      };
      expect(CopiesReceivedEventV1Schema.parse(event).copies[0]?.barcode).toBe("AB-0001");
      expect(() => CopiesReceivedEventV1Schema.parse({ ...event, schemaVersion: 2 })).toThrow();
      expect(() => CopiesReceivedEventV1Schema.parse({ ...event, extra: true })).toThrow();
      expect(() => CopiesReceivedEventV1Schema.parse({ ...event, copies: [{ ...event.copies[0], extra: 1 }] })).toThrow();
      expect(() => CopiesReceivedEventV1Schema.parse({ ...event, copies: [] })).toThrow();
    });

    test("[4.5] [5.1] evento NewCopyReserved v1 exige a reserva atendida e recusa schemaVersion 2 e campo extra", () => {
      const event = {
        eventId: "0193b2c0-0000-7000-8000-000000000001",
        schemaVersion: 1,
        occurredAt: "2026-12-21T14:00:00Z",
        copyId: "0193b2c0-0000-7000-8000-000000000002",
        barcode: "ab-0001",
        workId: WORK_A,
        workTitle: "Domain-Driven Design",
        assignedHold: {
          holdId: "0193b2c0-0000-7000-8000-000000000004",
          studentId: "0193b2c0-0000-7000-8000-000000000005",
          studentRegistration: "2026-0001",
          recipientEmail: "ana@alu.edu.br",
          expiresAt: "2026-12-24T14:00:00Z",
        },
      };
      expect(NewCopyReservedEventV1Schema.parse(event).barcode).toBe("AB-0001");
      expect(() => NewCopyReservedEventV1Schema.parse({ ...event, assignedHold: null })).toThrow();
      expect(() => NewCopyReservedEventV1Schema.parse({ ...event, schemaVersion: 2 })).toThrow();
      expect(() => NewCopyReservedEventV1Schema.parse({ ...event, extra: true })).toThrow();
    });

    test("[2.2] [3.3] os dois problemas novos fazem parte do vocabulário de problemas", () => {
      expect(PROBLEM_CODES).toContain("invalid-order-state");
      expect(PROBLEM_CODES).toContain("receipt-exceeds-order");
    });
  });
});
