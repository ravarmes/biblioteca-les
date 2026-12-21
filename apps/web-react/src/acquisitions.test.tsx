import type { PurchaseItemDto, PurchaseOrderDto } from "@biblioteca/contract";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import "./i18n/index.ts";
import { parseBrlToCents } from "./components/ui.tsx";
import { mockState } from "./mocks/handlers.ts";
import { server } from "./mocks/server.ts";
import { LibraryApp } from "./router.tsx";

const WORK_ID = "0193b2c0-0000-7100-8000-000000000001";

function renderApp(initialPath = "/aquisicoes") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  render(<LibraryApp queryClient={qc} history={history} />);
}

function signInAsLibrarian(): void {
  mockState.currentUser = {
    userId: "0193b2c0-0000-7000-8000-000000000001",
    role: "librarian",
    displayName: "Helena — Bibliotecária",
    email: "bibliotecaria@bib.edu.br",
    studentRegistration: null,
  };
}

function anItem(overrides: Partial<PurchaseItemDto> = {}): PurchaseItemDto {
  return {
    id: "0193b2c0-0000-7600-8000-000000000001",
    workId: WORK_ID,
    workTitle: "Domain-Driven Design",
    quantity: 2,
    receivedQuantity: 0,
    remainingQuantity: 2,
    unitPriceCents: 8990,
    totalCents: 17980,
    ...overrides,
  };
}

/** Pedido já gravado no estado do MSW, com a obra, o fornecedor e o estado pedidos. */
function seedOrder(overrides: Partial<PurchaseOrderDto> = {}): PurchaseOrderDto {
  const order: PurchaseOrderDto = {
    id: "0193b2c0-0000-7600-8000-0000000000a1",
    supplierName: "Livraria Central",
    status: "sent",
    version: 2,
    items: [anItem()],
    receipts: [],
    totalCents: 17980,
    createdAt: "2026-12-20T09:00:00.000Z",
    sentAt: "2026-12-20T10:00:00.000Z",
    cancelledAt: null,
    closedAt: null,
    updatedAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
  mockState.purchaseOrders.push(order);
  return order;
}

describe("Tela Aquisições (spec 006)", () => {
  test("[spec 006 [7.3]] abre o pedido com obra do catálogo e preço em reais (enviado em centavos), envia e recebe lendo os códigos um a um com a contagem do que falta", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    renderApp();

    expect(await screen.findByRole("heading", { name: "Aquisições" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Fornecedor"), "Livraria Central");
    await screen.findByRole("option", { name: "Domain-Driven Design" });
    await user.selectOptions(screen.getByLabelText("Obra do catálogo"), "Domain-Driven Design");
    await user.clear(screen.getByLabelText("Quantidade"));
    await user.type(screen.getByLabelText("Quantidade"), "2");
    await user.type(screen.getByLabelText("Preço unitário (R$)"), "89,90");
    await user.click(screen.getByRole("button", { name: "Adicionar item ao pedido" }));
    expect(within(screen.getByRole("list", { name: "Itens do pedido" })).getByText(/Domain-Driven Design — 2 × R\$\s*89,90/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Abrir pedido" }));

    const order = await screen.findByRole("article", { name: "Pedido de Livraria Central" });
    expect(within(order).getByText("Aberto")).toBeInTheDocument();
    expect(within(order).getByText(/Total R\$\s*179,80/)).toBeInTheDocument();
    expect(mockState.purchaseOrders[0]?.items[0]).toMatchObject({ quantity: 2, unitPriceCents: 8990 });

    await user.click(within(order).getByRole("button", { name: "Enviar pedido" }));
    expect(await within(order).findByText("Enviado")).toBeInTheDocument();

    await user.click(within(order).getByRole("button", { name: "Receber exemplares" }));
    expect(await within(order).findByText("Domain-Driven Design: faltam 2")).toBeInTheDocument();
    await user.type(within(order).getByLabelText("Código de barras do exemplar"), "ab-0001");
    await user.click(within(order).getByRole("button", { name: "Ler código" }));
    expect(within(order).getByText("AB-0001")).toBeInTheDocument();
    expect(within(order).getByText("Domain-Driven Design: faltam 1")).toBeInTheDocument();

    await user.click(within(order).getByRole("button", { name: "Confirmar recebimento" }));
    expect(await within(order).findByText("Recebido em parte")).toBeInTheDocument();
    expect(await screen.findByText(/Recebimento registrado: 1 exemplar\(es\)/)).toBeInTheDocument();
    expect(within(order).getByText("Recebimentos")).toBeInTheDocument();
    expect(mockState.purchaseOrders[0]?.items[0]).toMatchObject({ receivedQuantity: 1, remainingQuantity: 1 });
  });

  test("[spec 006 [7.3]] preço e quantidade inválidos não entram no pedido e a tela explica o motivo em pt-BR", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    renderApp();

    await screen.findByRole("option", { name: "Domain-Driven Design" });
    await user.selectOptions(screen.getByLabelText("Obra do catálogo"), "Domain-Driven Design");
    await user.type(screen.getByLabelText("Preço unitário (R$)"), "0,00");
    await user.click(screen.getByRole("button", { name: "Adicionar item ao pedido" }));
    expect(screen.getByText(/Informe o preço em reais, a partir de R\$ 0,01/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Preço unitário (R$)"));
    await user.type(screen.getByLabelText("Preço unitário (R$)"), "0,01");
    await user.clear(screen.getByLabelText("Quantidade"));
    await user.type(screen.getByLabelText("Quantidade"), "0");
    await user.click(screen.getByRole("button", { name: "Adicionar item ao pedido" }));
    expect(screen.getByText(/Informe uma quantidade inteira, a partir de 1/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Itens do pedido" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir pedido" })).toBeDisabled();
  });

  test("[spec 006 [7.3]] cancela um pedido enviado", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    seedOrder();
    renderApp();

    const order = await screen.findByRole("article", { name: "Pedido de Livraria Central" });
    await user.click(within(order).getByRole("button", { name: "Cancelar pedido" }));
    expect(await within(order).findByText("Cancelado")).toBeInTheDocument();
    expect(within(order).queryByRole("button", { name: "Receber exemplares" })).not.toBeInTheDocument();
  });

  test("[spec 006 [7.3]] mostra em pt-BR as recusas do recebimento: acima do pedido, código repetido e já cadastrado, e estado inválido", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    const seeded = seedOrder({ items: [anItem({ quantity: 1, remainingQuantity: 1, totalCents: 8990 })], totalCents: 8990 });
    renderApp();

    const order = await screen.findByRole("article", { name: "Pedido de Livraria Central" });
    await user.click(within(order).getByRole("button", { name: "Receber exemplares" }));
    const field = await within(order).findByLabelText("Código de barras do exemplar");
    const read = async (code: string) => {
      await user.type(field, code);
      await user.click(within(order).getByRole("button", { name: "Ler código" }));
    };

    // acima do pedido: 2 códigos para 1 exemplar encomendado
    await read("NOVO-0001");
    await read("NOVO-0002");
    expect(within(order).getByText("Domain-Driven Design: faltam 0")).toBeInTheDocument();
    await user.click(within(order).getByRole("button", { name: "Confirmar recebimento" }));
    expect(await screen.findByText(/Recebimento maior do que o encomendado/)).toBeInTheDocument();
    expect(mockState.purchaseOrders[0]?.receipts).toHaveLength(0);

    // o mesmo código lido duas vezes: recusa de borda (400) com o campo apontado
    await user.click(within(order).getByRole("button", { name: "Remover código NOVO-0002" }));
    await read("novo-0001");
    await user.click(within(order).getByRole("button", { name: "Confirmar recebimento" }));
    expect(await screen.findByText(/código de barras repetido na mesma confirmação/)).toBeInTheDocument();

    // código que já pertence a um exemplar do acervo
    await user.click(within(order).getAllByRole("button", { name: "Remover código NOVO-0001" })[0]!);
    await user.click(within(order).getByRole("button", { name: "Remover código NOVO-0001" }));
    await read("DDD-001");
    await user.click(within(order).getByRole("button", { name: "Confirmar recebimento" }));
    expect(await screen.findByText(/Código de barras já cadastrado/)).toBeInTheDocument();

    // estado inválido: o pedido foi cancelado por outra pessoa, com a mesma versão
    mockState.purchaseOrders[0]!.status = "cancelled";
    await user.click(within(order).getByRole("button", { name: "Confirmar recebimento" }));
    expect(await screen.findByText(/Estado do pedido de compra não permite a operação/)).toBeInTheDocument();
    expect(seeded.receipts).toHaveLength(0);
  });

  test("[spec 006 [7.3]] conflito de versão mostra o VersionConflict com recarga segura", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    seedOrder({ status: "open", version: 1, sentAt: null });
    renderApp();

    const order = await screen.findByRole("article", { name: "Pedido de Livraria Central" });
    // outra pessoa envia o pedido depois de a tela carregar: a versão mudou
    mockState.purchaseOrders[0]!.version = 2;
    await user.click(within(order).getByRole("button", { name: "Enviar pedido" }));

    expect(await screen.findByText(/Conflito de edição detectado/)).toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Recarregar dados atuais" }));
    await waitFor(() => expect(screen.queryByText(/Conflito de edição detectado/)).not.toBeInTheDocument());

    const reloaded = await screen.findByRole("article", { name: "Pedido de Livraria Central" });
    await user.click(within(reloaded).getByRole("button", { name: "Enviar pedido" }));
    expect(await within(reloaded).findByText("Enviado")).toBeInTheDocument();
  });

  test("[spec 006 [8.4]] 'Encerrar pedido' só aparece no pedido recebido em parte e, depois de encerrar, o saldo vira 'não entregue'", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    seedOrder({ supplierName: "Aberta Ltda", status: "open", version: 1, id: "0193b2c0-0000-7600-8000-0000000000a2" });
    seedOrder({ supplierName: "Enviada Ltda", status: "sent", id: "0193b2c0-0000-7600-8000-0000000000a3" });
    seedOrder({
      supplierName: "Parcial Ltda",
      status: "partially-received",
      version: 3,
      id: "0193b2c0-0000-7600-8000-0000000000a4",
      items: [anItem({ quantity: 3, receivedQuantity: 1, remainingQuantity: 2, totalCents: 26970 })],
      totalCents: 26970,
    });
    seedOrder({ supplierName: "Completa Ltda", status: "received", version: 4, id: "0193b2c0-0000-7600-8000-0000000000a5", items: [anItem({ receivedQuantity: 2, remainingQuantity: 0 })] });
    renderApp();

    for (const supplier of ["Aberta Ltda", "Enviada Ltda", "Completa Ltda"]) {
      const other = await screen.findByRole("article", { name: `Pedido de ${supplier}` });
      expect(within(other).queryByRole("button", { name: "Encerrar pedido" })).not.toBeInTheDocument();
    }

    const partial = await screen.findByRole("article", { name: "Pedido de Parcial Ltda" });
    expect(within(partial).queryByText(/não entregue/)).not.toBeInTheDocument();
    await user.click(within(partial).getByRole("button", { name: "Encerrar pedido" }));

    expect(await within(partial).findByText("Encerrado")).toBeInTheDocument();
    expect(within(partial).getByText("não entregue: 2")).toBeInTheDocument();
    expect(within(partial).queryByRole("button", { name: "Encerrar pedido" })).not.toBeInTheDocument();
  });

  test("[spec 006 [7.3]] 'Ver mais pedidos' acrescenta a página seguinte à lista, sem trocar os pedidos já mostrados", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    // 22 pedidos, mais novo primeiro: a primeira página traz 20 e a segunda os 2 últimos
    for (let position = 1; position <= 22; position += 1) {
      seedOrder({
        id: `0193b2c0-0000-7600-8000-${String(position).padStart(12, "0")}`,
        supplierName: `Fornecedor ${String(position).padStart(2, "0")}`,
      });
    }
    renderApp();

    await screen.findByRole("article", { name: "Pedido de Fornecedor 01" });
    expect(screen.getAllByRole("article")).toHaveLength(20);
    expect(screen.queryByRole("article", { name: "Pedido de Fornecedor 21" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ver mais pedidos" }));

    expect(await screen.findByRole("article", { name: "Pedido de Fornecedor 22" })).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(22);
    expect(screen.getByRole("article", { name: "Pedido de Fornecedor 01" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver mais pedidos" })).not.toBeInTheDocument();
  });

  test("[spec 006 [7.3]] o rótulo 'Enviando...' aparece só no pedido que está sendo enviado", async () => {
    const user = userEvent.setup();
    signInAsLibrarian();
    seedOrder({ supplierName: "Primeira Ltda", status: "open", version: 1, id: "0193b2c0-0000-7600-8000-0000000000b1" });
    seedOrder({ supplierName: "Segunda Ltda", status: "open", version: 1, id: "0193b2c0-0000-7600-8000-0000000000b2" });
    server.use(
      http.post("/api/v1/acquisitions/purchase-orders/:orderId/send", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderApp();

    const first = await screen.findByRole("article", { name: "Pedido de Primeira Ltda" });
    const second = await screen.findByRole("article", { name: "Pedido de Segunda Ltda" });
    await user.click(within(first).getByRole("button", { name: "Enviar pedido" }));

    expect(await within(first).findByRole("button", { name: "Enviando..." })).toBeDisabled();
    expect(within(second).queryByRole("button", { name: "Enviando..." })).not.toBeInTheDocument();
    expect(within(second).getByRole("button", { name: "Enviar pedido" })).toBeDisabled();
  });

  test("[spec 006 [7.3]] o aluno não vê o item 'Aquisições' no menu e, na rota, vê o aviso de área exclusiva", async () => {
    mockState.currentUser = {
      userId: "0193b2c0-0000-7000-8000-000000000002",
      role: "student",
      displayName: "Ana Beatriz Silva (RA 2026-0001)",
      email: "ana@alu.edu.br",
      studentRegistration: "2026-0001",
    };
    renderApp();

    expect(await screen.findByText("Esta área é exclusiva da bibliotecária.")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    expect(within(nav).queryByRole("link", { name: "Aquisições" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Aquisições" })).not.toBeInTheDocument();
  });

  test("[spec 006 [7.3]] a bibliotecária vê o item 'Aquisições' no menu", async () => {
    signInAsLibrarian();
    renderApp("/balcao");

    const nav = await screen.findByRole("navigation", { name: "Navegação principal" });
    expect(within(nav).getByRole("link", { name: "Aquisições" })).toHaveAttribute("href", "/aquisicoes");
  });
});

describe("parseBrlToCents (reais digitados -> centavos inteiros)", () => {
  test.each([
    ["89,90", 8990],
    ["89.90", 8990],
    ["90", 9000],
    ["0,05", 5],
    ["1,5", 150],
    [" 12,34 ", 1234],
    ["0", 0],
  ])("'%s' vira %i centavos", (input, cents) => {
    expect(parseBrlToCents(input)).toBe(cents);
  });

  test.each(["", "abc", "-1", "1,234", "1,", ",5", "R$ 9,90", "99999999999999999999"])("'%s' é recusado", (input) => {
    expect(parseBrlToCents(input)).toBeNull();
  });
});
