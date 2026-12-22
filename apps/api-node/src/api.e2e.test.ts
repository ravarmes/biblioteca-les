import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { HoldDto, PurchaseOrderDto, ReceiveCopiesResultDto, StudentSummaryDto } from "@biblioteca/contract";
import { FixedClock } from "@biblioteca/module-circulacao/publico";
import { createLibraryApp, type LibraryAppInstance } from "./composition.ts";

function extractCookieValue(setCookies: string[], name: string): string | null {
  for (const header of setCookies) {
    const match = header.match(new RegExp(`^${name}=([^;]+)`));
    if (match) return match[1]!;
  }
  return null;
}

describe("API HTTP ponta a ponta (Specs 001 a 005)", () => {
  let instance: LibraryAppInstance;
  const clock = new FixedClock("2026-11-10T10:00:00.000Z");

  beforeAll(async () => {
    instance = await createLibraryApp({
      databaseUrl: "pglite://memory",
      clock,
      seedDemoData: true,
    });
  });

  afterAll(async () => {
    await instance.close();
  });

  test("[spec 001] health checks, contas dev, login com cookies + proteção CSRF e 401/403", async () => {
    const live = await instance.app.request("/health/live");
    expect(live.status).toBe(200);
    const liveBody = (await live.json()) as { modules: string[] };
    expect(liveBody.modules).toContain("circulation");

    const ready = await instance.app.request("/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.headers.get("x-request-id")).toBeTruthy();

    const devAccounts = await instance.app.request("/api/v1/auth/dev-accounts");
    expect(devAccounts.status).toBe(200);
    const accountsJson = (await devAccounts.json()) as { items: Array<{ email: string }> };
    expect(accountsJson.items.some((a) => a.email === "bibliotecaria@bib.edu.br")).toBe(true);

    const anonCatalog = await instance.app.request("/api/v1/catalog/works");
    expect(anonCatalog.status).toBe(401);
    expect(anonCatalog.headers.get("content-type")).toContain("application/problem+json");

    // Login por cookie e verificação de CSRF em mutação
    const loginRes = await instance.app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bibliotecaria@bib.edu.br" }),
    });
    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers.getSetCookie();
    const sid = extractCookieValue(setCookies, "lib_sid");
    const csrf = extractCookieValue(setCookies, "lib_csrf");
    expect(sid).toBeTruthy();
    expect(csrf).toBeTruthy();

    // Mutação usando cookie SEM header X-CSRF-Token -> 403 csrf-invalid
    const missingCsrf = await instance.app.request("/api/v1/catalog/works", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `lib_sid=${sid}; lib_csrf=${csrf}`,
      },
      body: JSON.stringify({ title: "Teste CSRF", authors: ["Autor"], subject: "Teste" }),
    });
    expect(missingCsrf.status).toBe(403);
    const csrfProblem = (await missingCsrf.json()) as { type: string };
    expect(csrfProblem.type).toBe("/problems/csrf-invalid");

    // Mutação COM header X-CSRF-Token -> 201 Created
    const okCreate = await instance.app.request("/api/v1/catalog/works", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `lib_sid=${sid}; lib_csrf=${csrf}`,
        "X-CSRF-Token": csrf!,
      },
      body: JSON.stringify({ title: "Patterns of Enterprise Architecture", authors: ["Martin Fowler"], subject: "Arquitetura" }),
    });
    expect(okCreate.status).toBe(201);

    // Consulta /api/v1/auth/me, encerra sessão em /api/v1/auth/logout e confirma invalidação
    const meRes = await instance.app.request("/api/v1/auth/me", {
      headers: { Cookie: `lib_sid=${sid}; lib_csrf=${csrf}` },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { email: string };
    expect(meBody.email).toBe("bibliotecaria@bib.edu.br");

    const logoutRes = await instance.app.request("/api/v1/auth/logout", {
      method: "POST",
      headers: {
        Cookie: `lib_sid=${sid}; lib_csrf=${csrf}`,
        "X-CSRF-Token": csrf!,
      },
    });
    expect(logoutRes.status).toBe(200);
    expect(await logoutRes.json()).toEqual({ ok: true });

    const meAfterLogout = await instance.app.request("/api/v1/auth/me", {
      headers: { Cookie: `lib_sid=${sid}; lib_csrf=${csrf}` },
    });
    expect(meAfterLogout.status).toBe(401);
  });

  test("[specs 002-005] jornada completa: cadastro -> empréstimo -> reserva -> devolução atrasada + aviso -> quitação -> auditoria", async () => {
    const loginAs = async (email: string): Promise<string> => {
      const res = await instance.app.request("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = (await res.json()) as { accessToken: string };
      return json.accessToken;
    };

    const libToken = await loginAs("bibliotecaria@bib.edu.br");
    const anaToken = await loginAs("ana@alu.edu.br");
    const brunoToken = await loginAs("bruno@alu.edu.br");

    // 1. Cria obra e exemplar via HTTP
    const workRes = await instance.app.request("/api/v1/catalog/works", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({
        title: "Implementando Domain-Driven Design",
        authors: ["Vaughn Vernon"],
        subject: "Arquitetura",
        isbn: "9780321834577",
      }),
    });
    expect(workRes.status).toBe(201);
    const work = (await workRes.json()) as { id: string; version: number };

    const copyRes = await instance.app.request("/api/v1/circulation/copies", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({ workId: work.id, barcode: "IDDD-01" }),
    });
    expect(copyRes.status).toBe(201);

    // 2. Ana empresta o exemplar
    const lendRes = await instance.app.request("/api/v1/circulation/loans", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({ studentRegistration: "2026-0001", barcode: "IDDD-01" }),
    });
    expect(lendRes.status).toBe(201);
    const loan = (await lendRes.json()) as { dueDate: string };

    // 3. Bruno reserva a obra enquanto emprestada
    const holdRes = await instance.app.request("/api/v1/circulation/holds", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${brunoToken}` },
      body: JSON.stringify({ workId: work.id }),
    });
    expect(holdRes.status).toBe(201);

    // 4. Bibliotecária reajusta multa diária para R$ 2,00 (200 centavos) e verifica conflito 409
    const ratePatch = await instance.app.request("/api/v1/config/fine-rate", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({ dailyRateCents: 200, version: 1 }),
    });
    expect(ratePatch.status).toBe(200);

    const stalePatch = await instance.app.request("/api/v1/config/fine-rate", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({ dailyRateCents: 300, version: 1 }),
    });
    expect(stalePatch.status).toBe(409);

    // 5. Ana devolve 4 dias após o vencimento -> multa de 4 * 200 = 800 centavos + aviso enviado para Bruno
    clock.setNow(`${loan.dueDate}T14:00:00.000Z`);
    clock.advanceDays(4);

    const retRes = await instance.app.request("/api/v1/circulation/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({ barcode: "IDDD-01" }),
    });
    expect(retRes.status).toBe(200);
    const retJson = (await retRes.json()) as {
      fine: { id: string; amountCents: number; version: number } | null;
      assignedHold: { id: string; status: string } | null;
    };
    expect(retJson.fine?.amountCents).toBe(800);
    expect(retJson.assignedHold?.status).toBe("ready");

    // 6. Bruno vê seu aviso em GET /api/v1/notices, mas Ana não pode consultar avisos de Bruno
    const brunoNotices = await instance.app.request("/api/v1/notices", {
      headers: { Authorization: `Bearer ${brunoToken}` },
    });
    expect(brunoNotices.status).toBe(200);
    const brunoNoticesJson = (await brunoNotices.json()) as { items: Array<{ studentRegistration: string }> };
    expect(brunoNoticesJson.items.some((n) => n.studentRegistration === "2026-0002")).toBe(true);

    const anaDeniedNotices = await instance.app.request("/api/v1/notices?studentRegistration=2026-0002", {
      headers: { Authorization: `Bearer ${anaToken}` },
    });
    expect(anaDeniedNotices.status).toBe(403);

    // 7. Quita a multa de Ana e verifica trilha de auditoria acessível só à bibliotecária
    const payRes = await instance.app.request(`/api/v1/circulation/fines/${retJson.fine!.id}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${libToken}` },
      body: JSON.stringify({ version: retJson.fine!.version }),
    });
    expect(payRes.status).toBe(200);

    const studentAudit = await instance.app.request("/api/v1/audit-events", {
      headers: { Authorization: `Bearer ${anaToken}` },
    });
    expect(studentAudit.status).toBe(403);

    const libAudit = await instance.app.request("/api/v1/audit-events?limit=30", {
      headers: { Authorization: `Bearer ${libToken}` },
    });
    expect(libAudit.status).toBe(200);
    const auditJson = (await libAudit.json()) as { items: Array<{ action: string }> };
    const actions = new Set(auditJson.items.map((a) => a.action));
    expect(actions.has("work.created")).toBe(true);
    expect(actions.has("loan.created")).toBe(true);
    expect(actions.has("copy.returned")).toBe(true);
    expect(actions.has("notice.sent")).toBe(true);
    expect(actions.has("fine_rate.updated")).toBe(true);
    expect(actions.has("fine.paid")).toBe(true);
  });
});

describe("Aquisição de exemplares ponta a ponta (spec 006)", () => {
  const BASE = "/api/v1/acquisitions/purchase-orders";
  const NOT_FOUND_ID = "0193b2c0-0000-7f00-8000-000000000999";
  let instance: LibraryAppInstance;
  let libToken: string;
  let anaToken: string;
  let brunoToken: string;

  const loginAs = async (email: string): Promise<string> => {
    const res = await instance.app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    return ((await res.json()) as { accessToken: string }).accessToken;
  };

  const call = async (token: string, method: string, path: string, body?: unknown): Promise<Response> =>
    instance.app.request(path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const createWork = async (title: string): Promise<string> => {
    const res = await call(libToken, "POST", "/api/v1/catalog/works", { title, authors: ["Autor"], subject: "Teste" });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };

  /** Abre e envia um pedido de `quantity` exemplares da obra; devolve o pedido já `sent`. */
  const openSentOrder = async (workId: string, quantity: number): Promise<PurchaseOrderDto> => {
    const opened = await call(libToken, "POST", BASE, {
      supplierName: "Livraria Central",
      items: [{ workId, quantity, unitPriceCents: 8990 }],
    });
    expect(opened.status).toBe(201);
    const order = (await opened.json()) as PurchaseOrderDto;
    const sent = await call(libToken, "POST", `${BASE}/${order.id}/send`, { version: order.version });
    expect(sent.status).toBe(200);
    return (await sent.json()) as PurchaseOrderDto;
  };

  /** Obra com 1 exemplar emprestado a `C`, e as reservas `waiting` de Ana (A) e Bruno (B), nessa ordem. */
  const arrangeWorkWithQueue = async (title: string, barcode: string): Promise<string> => {
    const workId = await createWork(title);
    expect((await call(libToken, "POST", "/api/v1/circulation/copies", { workId, barcode })).status).toBe(201);
    instance.academicRegistry.putRawRecord({
      ra: "2026-0009",
      nome_civil: "Caio Prado Neto",
      sit_matricula: "MATRICULADO",
      cod_curso: "CC-01",
      email_institucional: "caio@alu.edu.br",
    });
    const lent = await call(libToken, "POST", "/api/v1/circulation/loans", { studentRegistration: "2026-0009", barcode });
    expect(lent.status).toBe(201);
    expect((await call(anaToken, "POST", "/api/v1/circulation/holds", { workId })).status).toBe(201);
    expect((await call(brunoToken, "POST", "/api/v1/circulation/holds", { workId })).status).toBe(201);
    return workId;
  };

  const holdsOf = async (registration: string, workId: string): Promise<HoldDto[]> => {
    const res = await call(libToken, "GET", `/api/v1/circulation/students/${registration}/summary`);
    expect(res.status).toBe(200);
    return ((await res.json()) as StudentSummaryDto).holds.filter((hold) => hold.workId === workId);
  };

  const noticesOf = async (token: string): Promise<Array<{ studentRegistration: string; subject: string }>> => {
    const res = await call(token, "GET", "/api/v1/notices");
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: Array<{ studentRegistration: string; subject: string }> }).items;
  };

  beforeAll(async () => {
    instance = await createLibraryApp({
      databaseUrl: "pglite://memory",
      clock: new FixedClock("2026-12-21T10:00:00.000Z"),
      seedDemoData: true,
    });
    libToken = await loginAs("bibliotecaria@bib.edu.br");
    anaToken = await loginAs("ana@alu.edu.br");
    brunoToken = await loginAs("bruno@alu.edu.br");
  });

  afterAll(async () => {
    await instance.close();
  });

  test("[spec 006 [1.5]] a Aquisição sobe com os demais módulos e o aluno recebe 403 forbidden nas sete rotas, sem alterar o pedido", async () => {
    expect(instance.activeModules).toContain("acquisitions");
    const workId = await createWork("Obra do teste de papel");
    const order = await openSentOrder(workId, 2);
    const itemId = order.items[0]!.id;
    const routes: Array<[string, string, string, unknown]> = [
      ["acquisitions.open-purchase-order", "POST", BASE, { supplierName: "X", items: [{ workId, quantity: 1, unitPriceCents: 100 }] }],
      ["acquisitions.send-purchase-order", "POST", `${BASE}/${order.id}/send`, { version: order.version }],
      ["acquisitions.receive-copies", "POST", `${BASE}/${order.id}/receipts`, { version: order.version, copies: [{ itemId, barcode: "NEGADO-01" }] }],
      ["acquisitions.cancel-purchase-order", "POST", `${BASE}/${order.id}/cancel`, { version: order.version }],
      ["acquisitions.close-purchase-order", "POST", `${BASE}/${order.id}/close`, { version: order.version }],
      ["acquisitions.list-purchase-orders", "GET", BASE, undefined],
      ["acquisitions.get-purchase-order", "GET", `${BASE}/${order.id}`, undefined],
    ];

    for (const [, method, path, body] of routes) {
      const res = await call(anaToken, method, path, body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.headers.get("content-type")).toContain("application/problem+json");
      expect(((await res.json()) as { type: string }).type).toBe("/problems/forbidden");
    }

    const unchanged = await call(libToken, "GET", `${BASE}/${order.id}`);
    expect(await unchanged.json()).toEqual(order);
    const audit = await call(libToken, "GET", "/api/v1/audit-events?action=authz.denied&limit=100");
    const denied = new Set(((await audit.json()) as { items: Array<{ resourceId: string }> }).items.map((e) => e.resourceId));
    for (const [handlerName] of routes) expect(denied.has(handlerName), handlerName).toBe(true);
  });

  test("[spec 006 [5.3]] recebimento de obra com fila: o primeiro da fila ganha a reserva ready com o código e 1 aviso; o segundo, nada", async () => {
    const workId = await arrangeWorkWithQueue("Obra com fila de reservas", "FILA-C01");
    const order = await openSentOrder(workId, 1);

    const received = await call(libToken, "POST", `${BASE}/${order.id}/receipts`, {
      version: order.version,
      copies: [{ itemId: order.items[0]!.id, barcode: "fila-n01" }],
    });
    expect(received.status).toBe(201);
    const result = (await received.json()) as ReceiveCopiesResultDto;
    expect(result.order.status).toBe("received");

    const [anaHold] = await holdsOf("2026-0001", workId);
    expect(anaHold).toMatchObject({ status: "ready", assignedBarcode: "FILA-N01" });
    const [brunoHold] = await holdsOf("2026-0002", workId);
    expect(brunoHold).toMatchObject({ status: "waiting", assignedBarcode: null });

    const anaNotices = (await noticesOf(anaToken)).filter((n) => n.subject.includes("Obra com fila de reservas"));
    expect(anaNotices).toHaveLength(1);
    expect(anaNotices[0]!.subject).toContain("Exemplar novo reservado");
    expect((await noticesOf(brunoToken)).filter((n) => n.subject.includes("Obra com fila de reservas"))).toHaveLength(0);

    const copies = await call(libToken, "GET", `/api/v1/circulation/copies?workId=${workId}`);
    const items = ((await copies.json()) as { items: Array<{ barcode: string; status: string }> }).items;
    expect(items.find((copy) => copy.barcode === "FILA-N01")).toMatchObject({ status: "reserved" });
  });

  test("[spec 006 [9.1]] cadastro manual de exemplar de obra com fila: 201 reserved, reserva de Ana ready e 1 aviso", async () => {
    const workId = await arrangeWorkWithQueue("Obra do cadastro manual", "MAN-C01");

    const registered = await call(libToken, "POST", "/api/v1/circulation/copies", { workId, barcode: "MAN-N01" });
    expect(registered.status).toBe(201);
    expect(await registered.json()).toMatchObject({ status: "reserved", barcode: "MAN-N01" });

    expect((await holdsOf("2026-0001", workId))[0]).toMatchObject({ status: "ready", assignedBarcode: "MAN-N01" });
    expect((await holdsOf("2026-0002", workId))[0]).toMatchObject({ status: "waiting" });
    expect((await noticesOf(anaToken)).filter((n) => n.subject.includes("Obra do cadastro manual"))).toHaveLength(1);
    expect((await noticesOf(brunoToken)).filter((n) => n.subject.includes("Obra do cadastro manual"))).toHaveLength(0);
  });

  test("[ADR-0031] falha na entrega depois do COMMIT: o recebimento fica (201), e a composição registra a falha numa linha JSON, sem dado pessoal", async () => {
    const workId = await arrangeWorkWithQueue("Obra da entrega que falha", "FALHA-C01");
    const order = await openSentOrder(workId, 1);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const send = vi.spyOn(instance.emailSender, "send").mockRejectedValue(new Error("SMTP fora do ar para ana@alu.edu.br"));
    let lines: string[];
    try {
      const received = await call(libToken, "POST", `${BASE}/${order.id}/receipts`, {
        version: order.version,
        copies: [{ itemId: order.items[0]!.id, barcode: "falha-n01" }],
      });
      expect(received.status).toBe(201);
      lines = logged.mock.calls.map(([line]) => String(line));
    } finally {
      send.mockRestore();
      logged.mockRestore();
    }

    expect(lines.length).toBeGreaterThanOrEqual(1);
    const entry = JSON.parse(lines[0]!) as Record<string, string>;
    expect(entry).toMatchObject({ level: "error", useCase: expect.stringContaining("circulation") });
    expect(entry.errorMessage).not.toContain("ana@alu.edu.br");
    for (const line of lines) {
      expect(line).not.toContain("ana@alu.edu.br");
      expect(line).not.toContain("2026-0001");
    }
  });

  /** Recebe 1 exemplar do primeiro item de um pedido `sent`; devolve o pedido já `partially-received`. */
  const receiveOne = async (order: PurchaseOrderDto, barcode: string): Promise<PurchaseOrderDto> => {
    const res = await call(libToken, "POST", `${BASE}/${order.id}/receipts`, {
      version: order.version,
      copies: [{ itemId: order.items[0]!.id, barcode }],
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as ReceiveCopiesResultDto).order;
  };

  const listOrders = async (query = ""): Promise<{ items: PurchaseOrderDto[]; nextCursor: string | null }> => {
    const res = await call(libToken, "GET", `${BASE}${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as { items: PurchaseOrderDto[]; nextCursor: string | null };
  };

  test("[spec 006 [1.2]] quantidade 0 na abertura: 400 validation-error apontando o campo, e nenhum pedido é gravado", async () => {
    const workId = await createWork("Obra da quantidade zero");
    const before = (await listOrders("?limit=100")).items.map((item) => item.id);

    const zero = await call(libToken, "POST", BASE, {
      supplierName: "Livraria",
      items: [{ workId, quantity: 0, unitPriceCents: 100 }],
    });

    expect(zero.status).toBe(400);
    expect(await zero.json()).toMatchObject({ type: "/problems/validation-error", errors: [{ field: "items.0.quantity" }] });
    expect((await listOrders("?limit=100")).items.map((item) => item.id)).toEqual(before);
  });

  test("[spec 006 [3.5]] código já cadastrado na Circulação: 409 barcode-taken; o mesmo código duas vezes no corpo: 400 validation-error", async () => {
    const workId = await createWork("Obra do código repetido");
    const order = await openSentOrder(workId, 2);
    const itemId = order.items[0]!.id;
    expect((await call(libToken, "POST", "/api/v1/circulation/copies", { workId, barcode: "CICLO-EXISTE" })).status).toBe(201);

    const taken = await call(libToken, "POST", `${BASE}/${order.id}/receipts`, {
      version: order.version,
      copies: [{ itemId, barcode: "ciclo-existe" }],
    });
    expect(taken.status).toBe(409);
    expect(((await taken.json()) as { type: string }).type).toBe("/problems/barcode-taken");

    const repeated = await call(libToken, "POST", `${BASE}/${order.id}/receipts`, {
      version: order.version,
      copies: [{ itemId, barcode: "CICLO-01" }, { itemId, barcode: "ciclo-01" }],
    });
    expect(repeated.status).toBe(400);
    expect(((await repeated.json()) as { type: string }).type).toBe("/problems/validation-error");

    // Nenhuma das duas recusas gravou nada: o pedido segue como estava
    const unchanged = (await (await call(libToken, "GET", `${BASE}/${order.id}`)).json()) as PurchaseOrderDto;
    expect(unchanged).toMatchObject({ status: "sent", version: order.version });
    expect(unchanged.receipts).toEqual([]);
  });

  test("[spec 006 [7.2]] detalhe do pedido com título do Acervo, saldo e recebimentos; id inexistente: 404", async () => {
    const workId = await createWork("Obra do detalhe");
    const received = await receiveOne(await openSentOrder(workId, 2), "DET-01");
    expect(received).toMatchObject({ status: "partially-received" });

    const detail = await call(libToken, "GET", `${BASE}/${received.id}`);

    expect(detail.status).toBe(200);
    const body = (await detail.json()) as PurchaseOrderDto;
    expect(body.items[0]).toMatchObject({ workTitle: "Obra do detalhe", receivedQuantity: 1, remainingQuantity: 1 });
    expect(body.receipts[0]!.copies.map((copy) => copy.barcode)).toEqual(["DET-01"]);
    expect((await call(libToken, "GET", `${BASE}/${NOT_FOUND_ID}`)).status).toBe(404);
  });

  test("[spec 006 [7.1]] a lista filtra por estado e a paginação por nextCursor percorre cada pedido uma só vez, do mais novo ao mais antigo", async () => {
    const workId = await createWork("Obra da lista");
    const toClose = await receiveOne(await openSentOrder(workId, 2), "LST-01");
    const closed = await call(libToken, "POST", `${BASE}/${toClose.id}/close`, { version: toClose.version });
    expect(closed.status).toBe(200);
    expect(await closed.json()).toMatchObject({ status: "closed" });
    const another = (await (
      await call(libToken, "POST", BASE, { supplierName: "Outra", items: [{ workId, quantity: 1, unitPriceCents: 1 }] })
    ).json()) as PurchaseOrderDto;
    const cancelled = await call(libToken, "POST", `${BASE}/${another.id}/cancel`, { version: another.version });
    expect(await cancelled.json()).toMatchObject({ status: "cancelled" });

    const closedOnly = (await listOrders("?status=closed")).items;
    expect(closedOnly.length).toBeGreaterThanOrEqual(1);
    expect(closedOnly.map((item) => item.id)).toContain(toClose.id);
    expect(closedOnly.every((item) => item.status === "closed")).toBe(true);
    expect((await listOrders("?status=cancelled")).items.map((item) => item.id)).toContain(another.id);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await listOrders(`?limit=1${cursor ? `&cursor=${cursor}` : ""}`);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual([...seen].sort().reverse());
    expect(seen).toEqual(expect.arrayContaining([toClose.id, another.id]));
    expect((await call(libToken, "GET", `${BASE}?limit=0`)).status).toBe(400);
  });
});

describe("Composição da Aquisição (spec 006, plano §2.6)", () => {
  test.each([
    ["acquisitions", "catalog"],
    ["acquisitions,catalog", "circulation"],
    ["acquisitions,circulation", "catalog"],
  ])("MODULES=%s não sobe: a Aquisição exige %s no mesmo processo", async (modules, missing) => {
    await expect(createLibraryApp({ databaseUrl: "pglite://memory", modules })).rejects.toThrow(new RegExp(`'${missing}'`));
  });
});
