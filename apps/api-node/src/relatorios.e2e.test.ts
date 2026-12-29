import type {
  CancelarReservaResultadoDto,
  PaginaDeExemplaresDto,
  PaginaDeObrasDto,
  RelatorioDeComprasPorFornecedorDto,
  RelatorioDeObrasMaisEmprestadasDto,
  RelatorioDeReservasPorAlunoDto,
  ReservaDto,
} from "@biblioteca/contract";
import { createManagedDatabase, runInUnitOfWork } from "@biblioteca/core";
import { FixedClock } from "@biblioteca/module-circulacao/publico";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type BibliotecaAppInstance, criarBibliotecaApp } from "./composition.ts";

describe("API HTTP: cancelar reserva e os três relatórios (spec 003 Histórias 8 a 10, spec 006 História 10)", () => {
  let instance: BibliotecaAppInstance;

  beforeAll(async () => {
    instance = await criarBibliotecaApp({
      databaseUrl: "pglite://memory",
      clock: new FixedClock("2026-11-10T10:00:00.000Z"),
      seedDemoData: true,
    });
  });

  afterAll(async () => {
    await instance.close();
  });

  async function chamarComo(email: string) {
    const login = await instance.app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const { accessToken } = (await login.json()) as { accessToken: string };
    return (caminho: string, body?: unknown) =>
      instance.app.request(`/api/v1${caminho}`, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
  }

  test("[8.1] [8.5] [9.1] [9.4] [9.6] [10.1] a reserva cancelada pelo aluno e o empréstimo aparecem nos relatórios da bibliotecária", async () => {
    const bibliotecaria = await chamarComo("bibliotecaria@bib.edu.br");
    const ana = await chamarComo("ana@alu.edu.br");
    const bruno = await chamarComo("bruno@alu.edu.br");
    const { items } = (await (await bibliotecaria("/acervo/obras?q=Refatora")).json()) as PaginaDeObrasDto;
    const obra = items[0]!;
    expect((await bibliotecaria("/circulacao/emprestimos", { matriculaAluno: "2026-0002", codigoDeBarras: "REF-001" })).status).toBe(201);

    const reserva = (await (await ana("/circulacao/reservas", { obraId: obra.id })).json()) as ReservaDto;
    const rota = `/circulacao/reservas/${reserva.id}/cancelar`;
    expect((await bruno(rota, { versao: 1 })).status).toBe(403);
    expect((await ana(rota, {})).status).toBe(400);
    const cancelada = await ana(rota, { versao: 1 });
    expect(cancelada.status).toBe(200);
    expect((await cancelada.json()) as CancelarReservaResultadoDto).toMatchObject({
      reservaCancelada: { id: reserva.id, situacao: "cancelada", versao: 2 },
      exemplar: null,
      reservaPromovida: null,
    });

    const novembro = "dataInicio=2026-11-01&dataTermino=2026-11-30";
    const porAluno = await bibliotecaria(`/circulacao/relatorios/reservas-por-aluno?${novembro}&situacao=cancelada`);
    expect(porAluno.status).toBe(200);
    expect((await porAluno.json()) as RelatorioDeReservasPorAlunoDto).toMatchObject({
      situacao: "cancelada",
      linhas: [{ matriculaAluno: "2026-0001", reservas: 1, canceladas: 1 }],
      totais: { reservas: 1, canceladas: 1 },
    });

    const porObra = await bibliotecaria(`/circulacao/relatorios/obras-mais-emprestadas?${novembro}`);
    expect((await porObra.json()) as RelatorioDeObrasMaisEmprestadasDto).toMatchObject({
      situacao: null,
      linhas: [{ obraId: obra.id, tituloObra: obra.titulo, emprestimos: 1, multasCentavos: 0 }],
      totais: { emprestimos: 1 },
    });

    const invertido = await bibliotecaria("/circulacao/relatorios/reservas-por-aluno?dataInicio=2026-11-30&dataTermino=2026-11-01");
    expect(invertido.status).toBe(400);
    expect(await invertido.json()).toMatchObject({
      type: "/problems/validation-error",
      errors: [{ field: "dataTermino", message: "data de término é anterior à de início" }],
    });
    for (const relatorio of ["reservas-por-aluno", "obras-mais-emprestadas"]) {
      expect((await ana(`/circulacao/relatorios/${relatorio}?${novembro}`)).status, relatorio).toBe(403);
    }
  });

  test("[spec 006 [10.1] [10.3]] o pedido aberto no período entra no relatório de compras, que o aluno não vê", async () => {
    const bibliotecaria = await chamarComo("bibliotecaria@bib.edu.br");
    const { items } = (await (await bibliotecaria("/acervo/obras?q=Refatora")).json()) as PaginaDeObrasDto;
    const pedido = { nomeFornecedor: "Livraria Central", itens: [{ obraId: items[0]!.id, quantidade: 2, precoUnitarioCentavos: 8990 }] };
    expect((await bibliotecaria("/aquisicao/pedidos", pedido)).status).toBe(201);

    const rota = "/aquisicao/relatorios/compras-por-fornecedor?dataInicio=2026-11-10&dataTermino=2026-11-10";
    const resposta = await bibliotecaria(rota);
    expect(resposta.status).toBe(200);
    const compras = { pedidos: 1, exemplaresEncomendados: 2, exemplaresRecebidos: 0, valorEncomendadoCentavos: 17_980, valorRecebidoCentavos: 0 };
    expect((await resposta.json()) as RelatorioDeComprasPorFornecedorDto).toMatchObject({
      linhas: [{ nomeFornecedor: "Livraria Central", ...compras }],
      totais: compras,
    });
    expect((await (await chamarComo("ana@alu.edu.br"))(rota)).status).toBe(403);
  });

  test("a demonstração começa com movimento nos três relatórios, sem deixar nada em aberto, e não o repete", async () => {
    const managedDb = createManagedDatabase({ databaseUrl: "pglite://memory" });
    try {
      const subir = () => criarBibliotecaApp({ managedDb, semearHistorico: true });
      await subir();
      const demonstracao = await subir();
      const login = await demonstracao.app.request("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "bibliotecaria@bib.edu.br" }),
      });
      const { accessToken } = (await login.json()) as { accessToken: string };
      const ler = async (caminho: string) =>
        (await demonstracao.app.request(`/api/v1${caminho}`, { headers: { Authorization: `Bearer ${accessToken}` } })).json();
      const dia = (atras: number) => new Date(Date.now() - atras * 86_400_000).toISOString().slice(0, 10);
      const ultimoMes = `dataInicio=${dia(29)}&dataTermino=${dia(0)}`;

      expect(await ler(`/circulacao/relatorios/reservas-por-aluno?${ultimoMes}`)).toMatchObject({
        linhas: [
          { nomeAluno: "Daniela Rocha Lima", reservas: 3, concluidas: 1, expiradas: 1, canceladas: 1 },
          { nomeAluno: "Bruno Costa Oliveira", reservas: 1, canceladas: 1 },
        ],
        totais: { reservas: 4 },
      });
      expect(await ler(`/circulacao/relatorios/obras-mais-emprestadas?${ultimoMes}`)).toMatchObject({
        linhas: [{ emprestimos: 3 }, { emprestimos: 2 }, { emprestimos: 1 }],
        totais: { emprestimos: 6, renovacoes: 1, devolvidosComAtraso: 2, multasCentavos: 700 },
      });
      expect(await ler(`/aquisicao/relatorios/compras-por-fornecedor?${ultimoMes}`)).toMatchObject({
        linhas: [
          { nomeFornecedor: "Livraria Central", pedidos: 2, valorEncomendadoCentavos: 44_960, valorRecebidoCentavos: 28_980 },
          { nomeFornecedor: "Distribuidora Acadêmica", pedidos: 1, valorEncomendadoCentavos: 38_970 },
        ],
        totais: { pedidos: 3 },
      });
      const { items } = (await ler("/circulacao/exemplares?limit=100")) as PaginaDeExemplaresDto;
      expect(new Set(items.map((exemplar) => exemplar.situacao))).toEqual(new Set(["disponivel"]));
    } finally {
      await managedDb.close();
    }
  });

  test("um banco sem os exemplares de demonstração sobe normalmente e não recebe movimento inventado", async () => {
    const managedDb = createManagedDatabase({ databaseUrl: "pglite://memory" });
    try {
      const acervoProprio = await criarBibliotecaApp({ managedDb, seedDemoData: false, semearHistorico: true });
      expect(acervoProprio.activeModules).toContain("circulacao");
      const contar = (role: string, schema: string, tabela: string) =>
        runInUnitOfWork(managedDb.db, { role, searchPath: schema }, async (trx) => {
          const linhas = await sql<{ total: number }>`SELECT COUNT(*)::int AS total FROM ${sql.table(`${schema}.${tabela}`)}`.execute(trx);
          return linhas.rows[0]?.total;
        });
      expect(await contar("mod_circulacao", "circulacao", "emprestimos")).toBe(0);
      expect(await contar("mod_circulacao", "circulacao", "alunos")).toBe(0);
      expect(await contar("mod_aquisicao", "aquisicao", "pedidos")).toBe(0);
    } finally {
      await managedDb.close();
    }
  });
});
