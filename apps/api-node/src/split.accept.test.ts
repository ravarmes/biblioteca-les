import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type BibliotecaAppInstance, criarBibliotecaApp } from "./composition.ts";

describe("Modo separado (ADR-0015): Acervo em processo próprio atendendo Circulação via HTTP", () => {
  const SERVICE_TOKEN = "token-interno-de-teste";
  let acervoService: BibliotecaAppInstance;
  let circulacaoService: BibliotecaAppInstance;

  beforeAll(async () => {
    acervoService = await criarBibliotecaApp({
      databaseUrl: "pglite://memory",
      modules: "acervo",
      internalServiceToken: SERVICE_TOKEN,
      seedDemoData: true,
    });

    circulacaoService = await criarBibliotecaApp({
      databaseUrl: "pglite://memory",
      modules: "circulacao,configuracao,avisos,auditoria",
      acervoAdapter: "http",
      acervoUrl: "http://acervo.internal",
      internalServiceToken: SERVICE_TOKEN,
      seedDemoData: true,
      fetchFn: async (input, init) => {
        const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const parsed = new URL(rawUrl);
        return acervoService.app.request(`${parsed.pathname}${parsed.search}`, init);
      },
    });
  });

  afterAll(async () => {
    await circulacaoService.close();
    await acervoService.close();
  });

  test("[CS-002] [ADR-0015] rota interna rejeita acesso sem token e Circulação lê obras via HTTP", async () => {
    const anonInternal = await acervoService.app.request("/internal/v1/acervo/obras/0193b2c0-0000-7100-8000-000000000001");
    expect(anonInternal.status).toBe(401);

    const loginRes = await circulacaoService.app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bibliotecaria@bib.edu.br" }),
    });
    const { accessToken } = (await loginRes.json()) as { accessToken: string };

    // Circulação cadastra exemplar vinculando obra que existe apenas no processo do Acervo!
    const cadastrarExemplar = await circulacaoService.app.request("/api/v1/circulacao/exemplares", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        obraId: "0193b2c0-0000-7100-8000-000000000001",
        codigoDeBarras: "SPLIT-01",
      }),
    });
    expect(cadastrarExemplar.status).toBe(201);
    const exemplarJson = (await cadastrarExemplar.json()) as { tituloObra: string };
    expect(exemplarJson.tituloObra).toContain("Domain-Driven Design");

    // Consulta resumo de aluno após empréstimo enriquecendo título via /internal/v1/acervo/obras/lote
    const emprestimoRes = await circulacaoService.app.request("/api/v1/circulacao/emprestimos", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ matriculaAluno: "2026-0001", codigoDeBarras: "SPLIT-01" }),
    });
    expect(emprestimoRes.status).toBe(201);

    const resumoRes = await circulacaoService.app.request("/api/v1/circulacao/alunos/2026-0001/resumo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(resumoRes.status).toBe(200);
    const resumoJson = (await resumoRes.json()) as { emprestimosAtivos: Array<{ tituloObra: string }> };
    expect(resumoJson.emprestimosAtivos[0]?.tituloObra).toContain("Domain-Driven Design");
  });

  test("[spec 006] MODULES=acervo não sobe a Aquisição: o módulo fica fora da lista ativa e as rotas respondem 404", async () => {
    expect(acervoService.activeModules).toEqual(["acervo"]);
    const loginRes = await acervoService.app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bibliotecaria@bib.edu.br" }),
    });
    const { accessToken } = (await loginRes.json()) as { accessToken: string };
    const res = await acervoService.app.request("/api/v1/aquisicao/pedidos", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(res.status).toBe(404);
  });

  test("[ADR-0015] responde 503 service-unavailable se o serviço de Acervo estiver fora do ar", async () => {
    const circulacaoQuebrada = await criarBibliotecaApp({
      databaseUrl: "pglite://memory",
      modules: "circulacao,configuracao,avisos,auditoria",
      acervoAdapter: "http",
      acervoUrl: "http://acervo.down",
      internalServiceToken: SERVICE_TOKEN,
      seedDemoData: true,
      fetchFn: async () => {
        throw new Error("ECONNREFUSED");
      },
    });

    try {
      const loginRes = await circulacaoQuebrada.app.request("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "bibliotecaria@bib.edu.br" }),
      });
      const { accessToken } = (await loginRes.json()) as { accessToken: string };

      const res = await circulacaoQuebrada.app.request("/api/v1/circulacao/exemplares", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          obraId: "0193b2c0-0000-7100-8000-000000000001",
          codigoDeBarras: "DOWN-01",
        }),
      });
      expect(res.status).toBe(503);
      const body = (await res.json()) as { type: string };
      expect(body.type).toBe("/problems/service-unavailable");
    } finally {
      await circulacaoQuebrada.close();
    }
  });
});
