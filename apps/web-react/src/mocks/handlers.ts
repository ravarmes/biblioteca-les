import type {
  AuditEventDto,
  CopyDto,
  FineDto,
  FineRateConfigDto,
  HoldDto,
  LoanDto,
  NoticeDispatchDto,
  Principal,
  PurchaseItemDto,
  PurchaseOrderDto,
  ReceiptDto,
  WorkDto,
} from "@biblioteca/contract";
import { HttpResponse, http } from "msw";

interface MockState {
  currentUser: Principal | null;
  works: WorkDto[];
  copies: CopyDto[];
  loans: LoanDto[];
  holds: HoldDto[];
  fines: FineDto[];
  notices: NoticeDispatchDto[];
  fineRate: FineRateConfigDto;
  auditEvents: AuditEventDto[];
  purchaseOrders: PurchaseOrderDto[];
  forceConflictOnNextFineRatePatch: boolean;
}

const ACCOUNTS: Principal[] = [
  {
    userId: "0193b2c0-0000-7000-8000-000000000001",
    role: "librarian",
    displayName: "Helena — Bibliotecária",
    email: "bibliotecaria@bib.edu.br",
    studentRegistration: null,
  },
  {
    userId: "0193b2c0-0000-7000-8000-000000000002",
    role: "student",
    displayName: "Ana Beatriz Silva (RA 2026-0001)",
    email: "ana@alu.edu.br",
    studentRegistration: "2026-0001",
  },
];

let idSeq = 100;
function nextId(): string {
  idSeq++;
  return `0193b2c0-0000-7500-8000-${String(idSeq).padStart(12, "0")}`;
}

export const mockState: MockState = {
  currentUser: null,
  works: [],
  copies: [],
  loans: [],
  holds: [],
  fines: [],
  notices: [],
  fineRate: {
    id: "default",
    dailyRateCents: 100,
    version: 1,
    updatedAt: "2026-11-10T10:00:00.000Z",
  },
  auditEvents: [],
  purchaseOrders: [],
  forceConflictOnNextFineRatePatch: false,
};

export function resetMockState(): void {
  idSeq = 100;
  mockState.currentUser = null;
  mockState.forceConflictOnNextFineRatePatch = false;
  mockState.works = [
    {
      id: "0193b2c0-0000-7100-8000-000000000001",
      title: "Domain-Driven Design",
      authors: ["Eric Evans"],
      subject: "Arquitetura de Software",
      isbn: "9780321125217",
      version: 1,
      createdAt: "2026-11-10T09:00:00.000Z",
      updatedAt: "2026-11-10T09:00:00.000Z",
    },
  ];
  mockState.copies = [
    {
      id: "0193b2c0-0000-7200-8000-000000000001",
      workId: "0193b2c0-0000-7100-8000-000000000001",
      workTitle: "Domain-Driven Design",
      barcode: "DDD-001",
      status: "available",
      version: 1,
      createdAt: "2026-11-10T09:00:00.000Z",
      updatedAt: "2026-11-10T09:00:00.000Z",
    },
  ];
  mockState.purchaseOrders = [];
  mockState.loans = [];
  mockState.holds = [];
  mockState.fines = [];
  mockState.notices = [];
  mockState.fineRate = {
    id: "default",
    dailyRateCents: 100,
    version: 1,
    updatedAt: "2026-11-10T10:00:00.000Z",
  };
  mockState.auditEvents = [
    {
      id: nextId(),
      occurredAt: "2026-11-10T09:05:00.000Z",
      requestId: "req-seed-1",
      actorId: ACCOUNTS[0]!.userId,
      actorRole: "librarian",
      action: "work.created",
      resourceType: "work",
      resourceId: "0193b2c0-0000-7100-8000-000000000001",
      result: "success",
      reason: null,
      changes: { title: "Domain-Driven Design" },
    },
  ];
}

resetMockState();

function problem(status: number, code: string, title: string, detail: string, extra: Record<string, unknown> = {}) {
  return HttpResponse.json(
    { type: `/problems/${code}`, title, status, detail, ...extra },
    { status, headers: { "Content-Type": "application/problem+json" } },
  );
}

const MOCK_NOW = "2026-12-21T10:00:00.000Z";

function toPurchaseItem(item: PurchaseItemDto): PurchaseItemDto {
  return { ...item, remainingQuantity: item.quantity - item.receivedQuantity, totalCents: item.quantity * item.unitPriceCents };
}

/** Estado do pedido derivado dos itens, como na Aquisição real (a recebida em parte ou por inteiro). */
function receivedStatus(items: PurchaseItemDto[]): PurchaseOrderDto["status"] {
  return items.every((item) => item.remainingQuantity === 0) ? "received" : "partially-received";
}

/** Confere `version` e o estado permitido; devolve o problema (409) ou `null` se a ação pode seguir. */
function refuseOrderAction(order: PurchaseOrderDto, version: number, allowed: PurchaseOrderDto["status"][]) {
  if (version !== order.version) {
    return problem(409, "version-conflict", "Conflito de versão", "Outra pessoa alterou este pedido agora há pouco.", {
      currentVersion: order.version,
    });
  }
  if (!allowed.includes(order.status)) {
    return problem(409, "invalid-order-state", "Estado do pedido de compra não permite a operação", "O estado atual do pedido não permite esta operação.");
  }
  return null;
}

function touch(order: PurchaseOrderDto, status: PurchaseOrderDto["status"], extra: Partial<PurchaseOrderDto> = {}): void {
  Object.assign(order, { status, version: order.version + 1, updatedAt: MOCK_NOW, ...extra });
}

export const handlers = [
  http.get("/api/v1/auth/dev-accounts", () => {
    return HttpResponse.json({ items: ACCOUNTS });
  }),

  http.get("/api/v1/auth/me", () => {
    if (!mockState.currentUser) {
      return problem(401, "unauthenticated", "Não autenticado", "Faça login para continuar.");
    }
    return HttpResponse.json(mockState.currentUser);
  }),

  http.post("/api/v1/auth/login", async ({ request }) => {
    const body = (await request.json()) as { email: string };
    const found = ACCOUNTS.find((a) => a.email.toLowerCase() === body.email.toLowerCase());
    if (!found) {
      return problem(401, "unauthenticated", "Não autenticado", "Conta não encontrada.");
    }
    mockState.currentUser = found;
    if (typeof document !== "undefined") {
      document.cookie = "lib_csrf=mock-csrf-token; path=/";
    }
    return HttpResponse.json({ principal: found, accessToken: `tok-${found.userId}` });
  }),

  http.post("/api/v1/auth/logout", () => {
    if (!mockState.currentUser) {
      return problem(401, "unauthenticated", "Não autenticado", "Sessão ausente ou expirada.");
    }
    mockState.currentUser = null;
    return HttpResponse.json({ ok: true });
  }),

  http.get("/api/v1/catalog/works", ({ request }) => {
    if (!mockState.currentUser) return problem(401, "unauthenticated", "Não autenticado", "Sessão ausente.");
    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.toLowerCase() ?? "";
    const items = mockState.works.filter(
      (w) =>
        !q ||
        w.title.toLowerCase().includes(q) ||
        w.authors.some((a) => a.toLowerCase().includes(q)) ||
        w.subject.toLowerCase().includes(q),
    );
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.post("/api/v1/catalog/works", async ({ request }) => {
    if (!mockState.currentUser) return problem(401, "unauthenticated", "Não autenticado", "Sessão ausente.");
    const body = (await request.json()) as { title: string; authors: string[]; subject: string; isbn?: string | null };
    const work: WorkDto = {
      id: nextId(),
      title: body.title,
      authors: body.authors,
      subject: body.subject,
      isbn: body.isbn ?? null,
      version: 1,
      createdAt: "2026-11-10T11:00:00.000Z",
      updatedAt: "2026-11-10T11:00:00.000Z",
    };
    mockState.works.unshift(work);
    return HttpResponse.json(work, { status: 201 });
  }),

  http.get("/api/v1/circulation/works/:workId/availability", ({ params }) => {
    const workId = String(params.workId);
    const copies = mockState.copies.filter((c) => c.workId === workId);
    const availableCopies = copies.filter((c) => c.status === "available").length;
    const onLoanCopies = copies.filter((c) => c.status === "on-loan").length;
    const reservedCopies = copies.filter((c) => c.status === "reserved").length;
    const retiredCopies = copies.filter((c) => c.status === "retired").length;
    const waitingHolds = mockState.holds.filter((h) => h.workId === workId && h.status === "waiting").length;
    return HttpResponse.json({
      workId,
      totalCopies: copies.length,
      availableCopies,
      onLoanCopies,
      reservedCopies,
      retiredCopies,
      waitingHolds,
      canPlaceHold: availableCopies === 0 && onLoanCopies + reservedCopies > 0,
    });
  }),

  http.get("/api/v1/circulation/copies", () => {
    return HttpResponse.json({ items: mockState.copies, nextCursor: null });
  }),

  http.post("/api/v1/circulation/copies", async ({ request }) => {
    const body = (await request.json()) as { workId: string; barcode: string };
    const work = mockState.works.find((w) => w.id === body.workId);
    if (!work) return problem(404, "not-found", "Obra não encontrada", "Obra inexistente.");
    const copy: CopyDto = {
      id: nextId(),
      workId: work.id,
      workTitle: work.title,
      barcode: body.barcode.trim().toUpperCase(),
      status: "available",
      version: 1,
      createdAt: "2026-11-10T11:00:00.000Z",
      updatedAt: "2026-11-10T11:00:00.000Z",
    };
    mockState.copies.unshift(copy);
    return HttpResponse.json(copy, { status: 201 });
  }),

  http.post("/api/v1/circulation/loans", async ({ request }) => {
    const body = (await request.json()) as { studentRegistration: string; barcode: string };
    const copy = mockState.copies.find((c) => c.barcode === body.barcode.trim().toUpperCase());
    if (!copy) return problem(404, "not-found", "Não encontrado", "Exemplar não encontrado.");
    if (copy.status !== "available") return problem(409, "invalid-copy-state", "Indisponível", "Exemplar não disponível.");
    copy.status = "on-loan";
    copy.version++;
    const loan: LoanDto = {
      id: nextId(),
      copyId: copy.id,
      barcode: copy.barcode,
      workId: copy.workId,
      workTitle: copy.workTitle,
      studentId: "0193b2c0-0000-7000-8000-000000000002",
      studentRegistration: body.studentRegistration,
      loanDate: "2026-11-10",
      dueDate: "2026-11-30",
      returnedAt: null,
      renewalsCount: 0,
      status: "open",
      version: 1,
    };
    mockState.loans.unshift(loan);
    return HttpResponse.json(loan, { status: 201 });
  }),

  http.post("/api/v1/circulation/returns", async ({ request }) => {
    const body = (await request.json()) as { barcode: string };
    const copy = mockState.copies.find((c) => c.barcode === body.barcode.trim().toUpperCase());
    if (!copy) return problem(404, "not-found", "Não encontrado", "Exemplar não encontrado.");
    const loan = mockState.loans.find((l) => l.copyId === copy.id && l.status === "open");
    if (!loan) return problem(409, "no-active-loan", "Sem empréstimo", "Exemplar não está emprestado.");

    loan.status = "returned";
    loan.returnedAt = "2026-12-03";
    loan.version++;
    copy.status = "available";
    copy.version++;

    const fine: FineDto = {
      id: nextId(),
      studentId: loan.studentId,
      loanId: loan.id,
      overdueDays: 3,
      dailyRateCents: mockState.fineRate.dailyRateCents,
      amountCents: 3 * mockState.fineRate.dailyRateCents,
      status: "pending",
      createdAt: "2026-12-03T14:00:00.000Z",
      paidAt: null,
      version: 1,
    };
    mockState.fines.unshift(fine);
    return HttpResponse.json({ loan, copy, fine, assignedHold: null });
  }),

  http.post("/api/v1/circulation/fines/:fineId/pay", ({ params }) => {
    const fine = mockState.fines.find((f) => f.id === String(params.fineId));
    if (!fine) return problem(404, "not-found", "Não encontrada", "Multa não encontrada.");
    fine.status = "paid";
    fine.paidAt = "2026-12-04T10:00:00.000Z";
    fine.version++;
    return HttpResponse.json(fine);
  }),

  http.get("/api/v1/circulation/students/:registration/summary", ({ params }) => {
    const reg = String(params.registration);
    return HttpResponse.json({
      id: "0193b2c0-0000-7000-8000-000000000002",
      registration: reg,
      name: "Ana Beatriz Silva",
      email: "ana@alu.edu.br",
      activeLoansCount: mockState.loans.filter((l) => l.studentRegistration === reg && l.status === "open").length,
      loanLimit: 3,
      openLoans: mockState.loans.filter((l) => l.studentRegistration === reg && l.status === "open"),
      holds: mockState.holds.filter((h) => h.studentRegistration === reg),
      fines: mockState.fines,
    });
  }),

  http.get("/api/v1/notices", ({ request }) => {
    const url = new URL(request.url);
    const reg = url.searchParams.get("studentRegistration");
    const items = reg ? mockState.notices.filter((n) => n.studentRegistration === reg) : mockState.notices;
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.get("/api/v1/config/fine-rate", () => {
    return HttpResponse.json(mockState.fineRate);
  }),

  http.patch("/api/v1/config/fine-rate", async ({ request }) => {
    const body = (await request.json()) as { dailyRateCents: number; version: number };
    if (mockState.forceConflictOnNextFineRatePatch || body.version !== mockState.fineRate.version) {
      mockState.forceConflictOnNextFineRatePatch = false;
      mockState.fineRate = {
        ...mockState.fineRate,
        dailyRateCents: 200,
        version: mockState.fineRate.version + 1,
      };
      return problem(409, "version-conflict", "Conflito de versão", "Outra bibliotecária alterou a multa agora há pouco.", {
        currentVersion: mockState.fineRate.version,
      });
    }
    const before = mockState.fineRate.dailyRateCents;
    mockState.fineRate = {
      id: "default",
      dailyRateCents: body.dailyRateCents,
      version: mockState.fineRate.version + 1,
      updatedAt: "2026-11-10T15:00:00.000Z",
    };
    mockState.auditEvents.unshift({
      id: nextId(),
      occurredAt: "2026-11-10T15:00:00.000Z",
      requestId: "req-patch-1",
      actorId: ACCOUNTS[0]!.userId,
      actorRole: "librarian",
      action: "fine_rate.updated",
      resourceType: "fine_rate",
      resourceId: "default",
      result: "success",
      reason: null,
      changes: { dailyRateCents: { before, after: body.dailyRateCents } },
    });
    return HttpResponse.json(mockState.fineRate);
  }),

  http.get("/api/v1/audit-events", ({ request }) => {
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const items = action ? mockState.auditEvents.filter((e) => e.action === action) : mockState.auditEvents;
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.get("/api/v1/acquisitions/purchase-orders", ({ request }) => {
    const params = new URL(request.url).searchParams;
    const status = params.get("status");
    const limit = Number(params.get("limit") ?? 20);
    const offset = Number(params.get("cursor") ?? 0);
    const matching = mockState.purchaseOrders.filter((order) => !status || order.status === status);
    const items = matching.slice(offset, offset + limit);
    // O cursor do mock é a posição na lista; a API real devolve um cursor opaco
    return HttpResponse.json({ items, nextCursor: offset + limit < matching.length ? String(offset + limit) : null });
  }),

  http.post("/api/v1/acquisitions/purchase-orders", async ({ request }) => {
    const body = (await request.json()) as {
      supplierName: string;
      items: Array<{ workId: string; quantity: number; unitPriceCents: number }>;
    };
    const items: PurchaseItemDto[] = [];
    for (const [index, input] of body.items.entries()) {
      const work = mockState.works.find((w) => w.id === input.workId);
      if (!work) return problem(404, "not-found", "Obra não encontrada", `Obra '${input.workId}' não encontrada no Acervo.`);
      if (input.quantity < 1 || input.unitPriceCents < 1) {
        return problem(400, "validation-error", "Dados inválidos", "Quantidade e preço devem ser de pelo menos 1.", {
          errors: [{ field: `items.${index}.quantity`, message: "quantidade mínima é 1" }],
        });
      }
      items.push(
        toPurchaseItem({
          id: nextId(),
          workId: work.id,
          workTitle: work.title,
          quantity: input.quantity,
          receivedQuantity: 0,
          remainingQuantity: 0,
          unitPriceCents: input.unitPriceCents,
          totalCents: 0,
        }),
      );
    }
    const order: PurchaseOrderDto = {
      id: nextId(),
      supplierName: body.supplierName.trim(),
      status: "open",
      version: 1,
      items,
      receipts: [],
      totalCents: items.reduce((sum, item) => sum + item.totalCents, 0),
      createdAt: MOCK_NOW,
      sentAt: null,
      cancelledAt: null,
      closedAt: null,
      updatedAt: MOCK_NOW,
    };
    mockState.purchaseOrders.unshift(order);
    return HttpResponse.json(order, { status: 201 });
  }),

  http.post("/api/v1/acquisitions/purchase-orders/:orderId/send", async ({ params, request }) => {
    const order = mockState.purchaseOrders.find((o) => o.id === String(params.orderId));
    if (!order) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const { version } = (await request.json()) as { version: number };
    const refusal = refuseOrderAction(order, version, ["open"]);
    if (refusal) return refusal;
    touch(order, "sent", { sentAt: MOCK_NOW });
    return HttpResponse.json(order);
  }),

  http.post("/api/v1/acquisitions/purchase-orders/:orderId/cancel", async ({ params, request }) => {
    const order = mockState.purchaseOrders.find((o) => o.id === String(params.orderId));
    if (!order) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const { version } = (await request.json()) as { version: number };
    const refusal = refuseOrderAction(order, version, ["open", "sent"]);
    if (refusal) return refusal;
    touch(order, "cancelled", { cancelledAt: MOCK_NOW });
    return HttpResponse.json(order);
  }),

  http.post("/api/v1/acquisitions/purchase-orders/:orderId/close", async ({ params, request }) => {
    const order = mockState.purchaseOrders.find((o) => o.id === String(params.orderId));
    if (!order) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const { version } = (await request.json()) as { version: number };
    const refusal = refuseOrderAction(order, version, ["partially-received"]);
    if (refusal) return refusal;
    touch(order, "closed", { closedAt: MOCK_NOW });
    return HttpResponse.json(order);
  }),

  http.post("/api/v1/acquisitions/purchase-orders/:orderId/receipts", async ({ params, request }) => {
    const order = mockState.purchaseOrders.find((o) => o.id === String(params.orderId));
    if (!order) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const body = (await request.json()) as { version: number; copies: Array<{ itemId: string; barcode: string }> };
    const copies = body.copies.map((copy) => ({ itemId: copy.itemId, barcode: copy.barcode.trim().toUpperCase() }));

    const seen = new Set<string>();
    for (const [index, copy] of copies.entries()) {
      if (seen.has(copy.barcode)) {
        return problem(400, "validation-error", "Dados inválidos", "Há dados inválidos na requisição.", {
          errors: [{ field: `copies.${index}.barcode`, message: "código de barras repetido na mesma confirmação" }],
        });
      }
      seen.add(copy.barcode);
    }

    const refusal = refuseOrderAction(order, body.version, ["sent", "partially-received"]);
    if (refusal) return refusal;

    const alreadyKnown = (barcode: string) =>
      mockState.copies.some((c) => c.barcode === barcode) ||
      mockState.purchaseOrders.some((o) => o.receipts.some((r) => r.copies.some((c) => c.barcode === barcode)));
    const taken = copies.find((copy) => alreadyKnown(copy.barcode));
    if (taken) {
      return problem(409, "barcode-taken", "Código de barras já cadastrado", `O código '${taken.barcode}' já pertence a um exemplar.`);
    }

    for (const item of order.items) {
      const read = copies.filter((copy) => copy.itemId === item.id).length;
      if (item.receivedQuantity + read > item.quantity) {
        return problem(409, "receipt-exceeds-order", "Recebimento maior do que o encomendado", `O item '${item.workTitle}' tem ${item.remainingQuantity} exemplar(es) a receber, e foram lidos ${read}.`);
      }
    }

    const receivedCopies = copies.map((copy) => ({
      itemId: copy.itemId,
      workId: order.items.find((item) => item.id === copy.itemId)!.workId,
      barcode: copy.barcode,
    }));
    const receipt: ReceiptDto = { id: nextId(), receivedAt: MOCK_NOW, copies: receivedCopies };
    const items = order.items.map((item) =>
      toPurchaseItem({ ...item, receivedQuantity: item.receivedQuantity + copies.filter((copy) => copy.itemId === item.id).length }),
    );
    Object.assign(order, { items, receipts: [...order.receipts, receipt] });
    touch(order, receivedStatus(items));
    return HttpResponse.json({ receipt, order }, { status: 201 });
  }),
];
