import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import "./i18n/index.ts";
import { mockState } from "./mocks/handlers.ts";
import { BibliotecaApp } from "./router.tsx";

function renderApp(initialPath = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  render(<BibliotecaApp queryClient={qc} history={history} />);
}

describe("Frontend React da Biblioteca Universitária (MSW + Testing Library)", () => {
  test("[spec 001 [2.1]] [spec 002 [2.6]] login como bibliotecária, busca e cadastro de nova obra no acervo", async () => {
    const user = userEvent.setup();
    renderApp("/");

    expect(await screen.findByText(/Helena — Bibliotecária/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Helena — Bibliotecária/i }));

    expect(await screen.findByText("Domain-Driven Design")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Título da obra"), "Arquitetura Limpa");
    await user.type(screen.getByLabelText(/Autores/i), "Robert C. Martin");
    await user.type(screen.getByLabelText(/Assunto/i), "Engenharia de Software");
    await user.click(screen.getByRole("button", { name: "Cadastrar Obra" }));

    expect(await screen.findByText("Arquitetura Limpa")).toBeInTheDocument();
  });

  test("[spec 003 [5.5]] balcão empresta, devolve com multa gerada e quita a multa na ficha do aluno", async () => {
    const user = userEvent.setup();
    mockState.currentUser = {
      userId: "0193b2c0-0000-7000-8000-000000000001",
      role: "bibliotecaria",
      displayName: "Helena — Bibliotecária",
      email: "bibliotecaria@bib.edu.br",
      matriculaAluno: null,
    };
    renderApp("/balcao");

    expect(await screen.findByText("Registrar Empréstimo")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar Empréstimo" }));
    expect(await screen.findByText(/Empréstimo registrado para matrícula 2026-0001/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Registrar Devolução" }));
    expect(await screen.findByText(/Multa gerada por 3 dia\(s\) de atraso/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Consultar matrícula" }));
    expect(await screen.findByRole("button", { name: "Quitar multa" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Quitar multa" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Quitar multa" })).not.toBeInTheDocument();
    });
  });

  test("[spec 003 [6.10]] balcão cancela o empréstimo registrado por engano: pede o motivo, tira da lista e não gera multa", async () => {
    const user = userEvent.setup();
    mockState.currentUser = {
      userId: "0193b2c0-0000-7000-8000-000000000001",
      role: "bibliotecaria",
      displayName: "Helena — Bibliotecária",
      email: "bibliotecaria@bib.edu.br",
      matriculaAluno: null,
    };
    renderApp("/balcao");

    await user.click(await screen.findByRole("button", { name: "Confirmar Empréstimo" }));
    await user.click(await screen.findByRole("button", { name: "Cancelar empréstimo de DDD-001" }));

    // Sem motivo não dá para confirmar; "Manter empréstimo" fecha a pergunta sem cancelar nada
    expect(screen.getByRole("button", { name: "Confirmar cancelamento" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Manter empréstimo" }));
    expect(screen.queryByLabelText("Motivo do cancelamento")).not.toBeInTheDocument();

    // Outra pessoa mexeu no empréstimo: conflito de versão, e recarregar traz a versão atual
    const emprestimo = mockState.emprestimos.find((emprestimo) => emprestimo.situacao === "ativo")!;
    const versaoNaTela = emprestimo.versao;
    emprestimo.versao = versaoNaTela + 1;
    await user.click(screen.getByRole("button", { name: "Cancelar empréstimo de DDD-001" }));
    await user.type(screen.getByLabelText("Motivo do cancelamento"), "Matrícula errada");
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText(/Conflito de edição detectado/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Recarregar dados atuais" }));
    await waitFor(() => {
      expect(screen.queryByText(/Conflito de edição detectado/i)).not.toBeInTheDocument();
    });

    // O motivo digitado continua no campo, e a segunda tentativa passa
    expect(screen.getByLabelText("Motivo do cancelamento")).toHaveValue("Matrícula errada");
    const multasAntes = mockState.multas.length;
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Confirmar cancelamento" })).toBeEnabled();
    });
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText(/Empréstimo de DDD-001 cancelado, sem multa/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Cancelar empréstimo de DDD-001" })).not.toBeInTheDocument();
    });
    expect(emprestimo.situacao).toBe("cancelado");
    expect(mockState.multas).toHaveLength(multasAntes);
  });

  test("[spec 003 [6.10]] o empréstimo que outro balcão já encerrou sai da lista, e a recusa continua na tela", async () => {
    const user = userEvent.setup();
    mockState.currentUser = {
      userId: "0193b2c0-0000-7000-8000-000000000001",
      role: "bibliotecaria",
      displayName: "Helena — Bibliotecária",
      email: "bibliotecaria@bib.edu.br",
      matriculaAluno: null,
    };
    renderApp("/balcao");

    await user.click(await screen.findByRole("button", { name: "Confirmar Empréstimo" }));
    await user.click(await screen.findByRole("button", { name: "Cancelar empréstimo de DDD-001" }));
    await user.type(screen.getByLabelText("Motivo do cancelamento"), "Matrícula errada");

    // O outro balcão registra a devolução com esta lista aberta
    mockState.emprestimos.find((emprestimo) => emprestimo.situacao === "ativo")!.situacao = "devolvido";
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));

    expect(await screen.findByText(/Só um empréstimo ativo pode ser cancelado/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByLabelText("Motivo do cancelamento")).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Só um empréstimo ativo pode ser cancelado/i)).toBeInTheDocument();
  });

  test("[spec 005 [1.6]] [spec 007 [1.4]] tela de multa trata 409 version-conflict com recarga segura e exibe trilha de auditoria", async () => {
    const user = userEvent.setup();
    mockState.currentUser = {
      userId: "0193b2c0-0000-7000-8000-000000000001",
      role: "bibliotecaria",
      displayName: "Helena — Bibliotecária",
      email: "bibliotecaria@bib.edu.br",
      matriculaAluno: null,
    };
    mockState.forcarConflitoNoProximoPatchDaTabelaDeMulta = true;
    renderApp("/configuracoes-auditoria");

    expect(await screen.findByText(/Tarifa vigente:/i)).toBeInTheDocument();

    const valorDiarioInput = screen.getByLabelText("Novo valor diário (em centavos)");
    await user.clear(valorDiarioInput);
    await user.type(valorDiarioInput, "250");
    await user.click(screen.getByRole("button", { name: "Atualizar tarifa" }));

    expect(await screen.findByText(/Conflito de edição detectado/i)).toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Recarregar dados atuais" }));

    await waitFor(() => {
      expect(screen.getByText(/Versão atual:/)).toHaveTextContent("v2");
    });

    await user.clear(valorDiarioInput);
    await user.type(valorDiarioInput, "300");
    await user.click(screen.getByRole("button", { name: "Atualizar tarifa" }));

    expect(await screen.findByText(/Valor diário atualizado para/i)).toBeInTheDocument();
    expect(await screen.findByText("tabela_de_multa.atualizada")).toBeInTheDocument();
  });

  test("[spec 001 [2.5] [2.6]] botão Sair encerra sessão na tela, limpa cache e permite novo login em outro perfil", async () => {
    const user = userEvent.setup();
    renderApp("/balcao");

    expect(await screen.findByText(/Helena — Bibliotecária/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Helena — Bibliotecária/i }));
    expect(await screen.findByText("Registrar Empréstimo")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sair" }));

    expect(await screen.findByText("Acesso Institucional")).toBeInTheDocument();
    expect(mockState.currentUser).toBeNull();
    expect(screen.queryByRole("button", { name: "Sair" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Ana Beatriz Silva/i }));
    expect(await screen.findByText(/Meus Empréstimos e Avisos/i)).toBeInTheDocument();
    expect(screen.queryByText(/Esta área é exclusiva da bibliotecária/i)).not.toBeInTheDocument();

    // Mesmo se a sessão tiver expirado antes no servidor (401 em /logout), Sair também retorna ao login
    mockState.currentUser = null;
    await user.click(screen.getByRole("button", { name: "Sair" }));
    expect(await screen.findByText("Acesso Institucional")).toBeInTheDocument();
  });
});
