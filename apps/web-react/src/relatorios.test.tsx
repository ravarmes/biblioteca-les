import type { ReservaDto } from "@biblioteca/contract";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import "./i18n/index.ts";
import { mockState } from "./mocks/handlers.ts";
import { server } from "./mocks/server.ts";
import { BibliotecaApp } from "./router.tsx";

function renderApp(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<BibliotecaApp queryClient={qc} history={createMemoryHistory({ initialEntries: [initialPath] })} />);
}

function entrarComo(role: "bibliotecaria" | "aluno"): void {
  mockState.currentUser = {
    userId: "0193b2c0-0000-7000-8000-000000000001",
    role,
    displayName: role === "bibliotecaria" ? "Helena — Bibliotecária" : "Ana Beatriz Silva",
    email: "conta@bib.edu.br",
    matriculaAluno: role === "aluno" ? "2026-0001" : null,
  };
}

function semearReserva(overrides: Partial<ReservaDto> = {}): ReservaDto {
  const reserva: ReservaDto = {
    id: "0193b2c0-0000-7700-8000-000000000001",
    obraId: "0193b2c0-0000-7100-8000-000000000001",
    tituloObra: "Domain-Driven Design",
    alunoId: "0193b2c0-0000-7000-8000-000000000002",
    matriculaAluno: "2026-0001",
    exemplarAtribuidoId: null,
    codigoDeBarrasAtribuido: null,
    situacao: "aguardando",
    criadoEm: "2026-11-10T10:00:00.000Z",
    expiraEm: null,
    versao: 1,
    ...overrides,
  };
  mockState.reservas.push(reserva);
  return reserva;
}

/** Responde à rota do relatório e guarda os filtros recebidos em cada chamada. */
function responderRelatorio(rota: string, corpo: object): string[] {
  const consultas: string[] = [];
  server.use(
    http.get(`/api/v1/${rota}`, ({ request }) => {
      consultas.push(new URL(request.url).search);
      return HttpResponse.json(corpo);
    }),
  );
  return consultas;
}

const celulas = (linha: HTMLElement) => [...linha.querySelectorAll("th, td")].map((celula) => celula.textContent?.replace(/\u00a0/g, " "));

describe("Tela Relatórios (spec 003 Histórias 9 e 10, spec 006 História 10)", () => {
  test("[spec 003 [9.7]] a bibliotecária escolhe período e situação, gera e vê uma linha por aluno e a linha de totais", async () => {
    const user = userEvent.setup();
    entrarComo("bibliotecaria");
    const zeros = { aguardando: 0, prontas: 0, concluidas: 0, expiradas: 0 };
    const consultas = responderRelatorio("circulacao/relatorios/reservas-por-aluno", {
      dataInicio: "2026-11-01",
      dataTermino: "2026-11-30",
      situacao: "cancelada",
      linhas: [
        { matriculaAluno: "2026-0002", nomeAluno: "Bruno Costa", ...zeros, reservas: 2, canceladas: 2 },
        { matriculaAluno: "2026-0001", nomeAluno: "Ana Beatriz", ...zeros, reservas: 1, canceladas: 1 },
      ],
      totais: { ...zeros, reservas: 3, canceladas: 3 },
    });
    renderApp("/relatorios");

    expect(await screen.findByRole("heading", { name: "Reservas por aluno" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Relatórios" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(consultas).toHaveLength(0);

    const preencher = async (rotulo: string, data: string) => {
      await user.clear(screen.getByLabelText(rotulo));
      await user.type(screen.getByLabelText(rotulo), data);
    };
    await preencher("Data de início", "2026-11-01");
    await preencher("Data de término", "2026-11-30");
    await user.selectOptions(screen.getByLabelText("Situação"), "Cancelada");
    await user.click(screen.getByRole("button", { name: "Gerar relatório" }));

    const linhas = within(await screen.findByRole("table")).getAllByRole("row");
    expect(consultas).toEqual(["?dataInicio=2026-11-01&dataTermino=2026-11-30&situacao=cancelada"]);
    expect(linhas.map(celulas)).toEqual([
      ["Aluno", "Reservas", "Na fila", "Prontas", "Retiradas", "Expiradas", "Canceladas"],
      ["Bruno Costa2026-0002", "2", "0", "0", "0", "0", "2"],
      ["Ana Beatriz2026-0001", "1", "0", "0", "0", "0", "1"],
      ["Total (2 alunos)", "3", "0", "0", "0", "0", "3"],
    ]);

    // Gerar de novo com os mesmos filtros lê os dados de agora
    await user.click(screen.getByRole("button", { name: "Gerar relatório" }));
    await waitFor(() => expect(consultas).toHaveLength(2));
  });

  test("[spec 003 [10.4]] [spec 006 [10.4]] os outros dois relatórios mostram os valores em reais e só as situações que contam", async () => {
    const user = userEvent.setup();
    entrarComo("bibliotecaria");
    const totaisDasObras = { emprestimos: 3, renovacoes: 1, devolvidosComAtraso: 1, multasCentavos: 550 };
    responderRelatorio("circulacao/relatorios/obras-mais-emprestadas", {
      linhas: [{ obraId: "o1", tituloObra: "Domain-Driven Design", ...totaisDasObras }],
      totais: totaisDasObras,
    });
    const totaisDasCompras = {
      pedidos: 1,
      exemplaresEncomendados: 1200,
      exemplaresRecebidos: 2,
      valorEncomendadoCentavos: 10_788_000,
      valorRecebidoCentavos: 17_980,
    };
    const consultasDeCompras = responderRelatorio("aquisicao/relatorios/compras-por-fornecedor", {
      linhas: [{ nomeFornecedor: "Livraria Central", ...totaisDasCompras }],
      totais: totaisDasCompras,
    });
    renderApp("/relatorios");

    await user.click(await screen.findByRole("button", { name: "Obras mais emprestadas" }));
    const situacoes = () => within(screen.getByLabelText("Situação")).getAllByRole("option").map((opcao) => opcao.textContent);
    expect(situacoes()).toEqual(["Todas", "Ativo", "Devolvido"]);
    await user.click(screen.getByRole("button", { name: "Gerar relatório" }));
    expect(celulas(await screen.findByRole("row", { name: /^Total/ }))).toEqual(["Total (1 obra)", "3", "1", "1", "R$ 5,50"]);

    await user.click(screen.getByRole("button", { name: "Compras por fornecedor" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(situacoes()).toEqual(["Todas", "Aberto", "Enviado", "Recebido em parte", "Recebido", "Encerrado"]);
    await user.click(screen.getByRole("button", { name: "Gerar relatório" }));
    expect(celulas(await screen.findByRole("row", { name: /^Livraria Central/ }))).toEqual([
      "Livraria Central",
      "1",
      "1.200",
      "2",
      "R$ 107.880,00",
      "R$ 179,80",
    ]);
    expect(consultasDeCompras).toHaveLength(1);
    expect(consultasDeCompras[0]).not.toContain("situacao");
  });

  test("[spec 003 [9.5] [9.7]] período sem nada diz que não há nada, e o período recusado mostra o motivo", async () => {
    const user = userEvent.setup();
    entrarComo("bibliotecaria");
    responderRelatorio("circulacao/relatorios/reservas-por-aluno", { linhas: [], totais: {} });
    renderApp("/relatorios");
    await user.click(await screen.findByRole("button", { name: "Gerar relatório" }));
    expect(await screen.findByText("Nada encontrado neste período com estes filtros.")).toBeInTheDocument();

    server.use(
      http.get("/api/v1/circulacao/relatorios/reservas-por-aluno", () =>
        HttpResponse.json(
          {
            type: "/problems/validation-error",
            title: "Dados inválidos",
            status: 400,
            errors: [{ field: "dataTermino", message: "data de término é anterior à de início" }],
          },
          { status: 400, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Gerar relatório" }));
    expect(await screen.findByText(/data de término é anterior à de início/)).toBeInTheDocument();
  });

  test("[spec 003 [9.6]] o aluno não vê Relatórios no menu e, na rota, vê o aviso de área exclusiva", async () => {
    entrarComo("aluno");
    renderApp("/relatorios");
    expect(await screen.findByText("Esta área é exclusiva da bibliotecária.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Relatórios" })).not.toBeInTheDocument();
  });
});

describe("Cancelar reserva na tela (spec 003 [8.8])", () => {
  test("[spec 003 [8.8]] o aluno cancela a própria reserva, depois de confirmar que perde o lugar na fila", async () => {
    const user = userEvent.setup();
    entrarComo("aluno");
    semearReserva();
    semearReserva({ id: "0193b2c0-0000-7700-8000-000000000002", tituloObra: "Refatoração", situacao: "concluida" });
    renderApp("/meus-emprestimos");

    await user.click(await screen.findByRole("button", { name: "Cancelar reserva de Domain-Driven Design" }));
    expect(screen.getByText("Quem cancela perde o lugar na fila.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar reserva de Refatoração" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Manter reserva" }));
    expect(mockState.reservas[0]?.situacao).toBe("aguardando");

    await user.click(screen.getByRole("button", { name: "Cancelar reserva de Domain-Driven Design" }));
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText("Cancelada")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cancelar reserva/ })).not.toBeInTheDocument();
  });

  test("[spec 003 [8.8]] no balcão, a reserva que mudou em outra tela mostra o conflito, recarrega e então cancela", async () => {
    const user = userEvent.setup();
    entrarComo("bibliotecaria");
    const reserva = semearReserva();
    renderApp("/balcao");
    await user.click(await screen.findByRole("button", { name: "Cancelar reserva de Domain-Driven Design" }));

    mockState.reservas[0] = { ...reserva, situacao: "pronta", codigoDeBarrasAtribuido: "DDD-001", versao: 2 };
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText(/Conflito de edição detectado/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Recarregar dados atuais" }));
    expect(await screen.findByText("Pronta para retirada")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancelar reserva de Domain-Driven Design" }));
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText("Cancelada")).toBeInTheDocument();
  });

  test("[spec 003 [8.8]] a reserva já encerrada em outra tela mostra o motivo e a lista recarrega sozinha", async () => {
    const user = userEvent.setup();
    entrarComo("aluno");
    const reserva = semearReserva();
    renderApp("/meus-emprestimos");
    await user.click(await screen.findByRole("button", { name: "Cancelar reserva de Domain-Driven Design" }));

    mockState.reservas[0] = { ...reserva, situacao: "expirada", versao: 3 };
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText("Expirada")).toBeInTheDocument();
    expect(screen.getByText(/Só uma reserva na fila ou pronta para retirada pode ser cancelada/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar cancelamento" })).not.toBeInTheDocument();
  });

  test.each([
    { tela: "/meus-emprestimos", role: "aluno", prazo: /Retirar até/ },
    { tela: "/balcao", role: "bibliotecaria", prazo: /Limite:/ },
  ] as const)("[spec 003 [8.8]] em $tela, a reserva cancelada não mostra mais o exemplar nem o prazo de retirada", async ({ tela, role, prazo }) => {
    const user = userEvent.setup();
    entrarComo(role);
    semearReserva({ situacao: "pronta", codigoDeBarrasAtribuido: "SEP-077", expiraEm: "2026-11-13T10:00:00.000Z" });
    renderApp(tela);
    expect(await screen.findByText(prazo)).toBeInTheDocument();
    expect(screen.getByText(/SEP-077/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancelar reserva de Domain-Driven Design" }));
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText("Cancelada")).toBeInTheDocument();
    expect(screen.queryByText(prazo)).not.toBeInTheDocument();
    expect(screen.queryByText(/SEP-077/)).not.toBeInTheDocument();
  });
});
