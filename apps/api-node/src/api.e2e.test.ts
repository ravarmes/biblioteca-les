import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { PedidoDto, ReceberExemplaresResultadoDto, ReservaDto, ResumoDoAlunoDto } from "@biblioteca/contract";
import { FixedClock } from "@biblioteca/module-circulacao/publico";
import { type BibliotecaAppInstance, criarBibliotecaApp } from "./composition.ts";

function extractCookieValue(setCookies: string[], name: string): string | null {
  for (const header of setCookies) {
    const match = header.match(new RegExp(`^${name}=([^;]+)`));
    if (match) return match[1]!;
  }
  return null;
}

describe("API HTTP ponta a ponta (specs 001 a 004 e 007)", () => {
  let instance: BibliotecaAppInstance;
  const clock = new FixedClock("2026-11-10T10:00:00.000Z");

  beforeAll(async () => {
    instance = await criarBibliotecaApp({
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
    expect(liveBody.modules).toContain("circulacao");

    const ready = await instance.app.request("/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.headers.get("x-request-id")).toBeTruthy();

    const devAccounts = await instance.app.request("/api/v1/auth/dev-accounts");
    expect(devAccounts.status).toBe(200);
    const accountsJson = (await devAccounts.json()) as { items: Array<{ email: string }> };
    expect(accountsJson.items.some((a) => a.email === "bibliotecaria@bib.edu.br")).toBe(true);

    const acervoAnonimo = await instance.app.request("/api/v1/acervo/obras");
    expect(acervoAnonimo.status).toBe(401);
    expect(acervoAnonimo.headers.get("content-type")).toContain("application/problem+json");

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
    const missingCsrf = await instance.app.request("/api/v1/acervo/obras", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `lib_sid=${sid}; lib_csrf=${csrf}`,
      },
      body: JSON.stringify({ titulo: "Teste CSRF", autores: ["Autor"], assunto: "Teste" }),
    });
    expect(missingCsrf.status).toBe(403);
    const csrfProblem = (await missingCsrf.json()) as { type: string };
    expect(csrfProblem.type).toBe("/problems/csrf-invalid");

    // Mutação COM header X-CSRF-Token -> 201 Created
    const okCreate = await instance.app.request("/api/v1/acervo/obras", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `lib_sid=${sid}; lib_csrf=${csrf}`,
        "X-CSRF-Token": csrf!,
      },
      body: JSON.stringify({ titulo: "Patterns of Enterprise Architecture", autores: ["Martin Fowler"], assunto: "Arquitetura" }),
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

  test("[specs 002-004 e 007] jornada completa: cadastro -> empréstimo -> reserva -> devolução atrasada + aviso -> quitação -> auditoria", async () => {
    const loginAs = async (email: string): Promise<string> => {
      const res = await instance.app.request("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = (await res.json()) as { accessToken: string };
      return json.accessToken;
    };

    const tokenDaBibliotecaria = await loginAs("bibliotecaria@bib.edu.br");
    const tokenDaAna = await loginAs("ana@alu.edu.br");
    const tokenDoBruno = await loginAs("bruno@alu.edu.br");

    // 1. Cria obra e exemplar via HTTP
    const obraRes = await instance.app.request("/api/v1/acervo/obras", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({
        titulo: "Implementando Domain-Driven Design",
        autores: ["Vaughn Vernon"],
        assunto: "Arquitetura",
        isbn: "9780321834577",
      }),
    });
    expect(obraRes.status).toBe(201);
    const obra = (await obraRes.json()) as { id: string; versao: number };

    const exemplarRes = await instance.app.request("/api/v1/circulacao/exemplares", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({ obraId: obra.id, codigoDeBarras: "IDDD-01" }),
    });
    expect(exemplarRes.status).toBe(201);

    // 2. Ana empresta o exemplar
    const emprestimoRes = await instance.app.request("/api/v1/circulacao/emprestimos", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({ matriculaAluno: "2026-0001", codigoDeBarras: "IDDD-01" }),
    });
    expect(emprestimoRes.status).toBe(201);
    const emprestimo = (await emprestimoRes.json()) as { dataPrevista: string };

    // 3. Bruno reserva a obra enquanto emprestada
    const reservaRes = await instance.app.request("/api/v1/circulacao/reservas", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDoBruno}` },
      body: JSON.stringify({ obraId: obra.id }),
    });
    expect(reservaRes.status).toBe(201);

    // 4. Ana vê o valor vigente da multa e não pode mudá-lo [7.1]
    const tabelaVistaPelaAna = await instance.app.request("/api/v1/circulacao/tabela-de-multa", {
      headers: { Authorization: `Bearer ${tokenDaAna}` },
    });
    expect(tabelaVistaPelaAna.status).toBe(200);
    expect(await tabelaVistaPelaAna.json()).toMatchObject({ id: "padrao", valorDiarioCentavos: 100, versao: 1 });

    const patchDaAna = await instance.app.request("/api/v1/circulacao/tabela-de-multa", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaAna}` },
      body: JSON.stringify({ valorDiarioCentavos: 1, versao: 1 }),
    });
    expect(patchDaAna.status).toBe(403);

    // Bibliotecária reajusta multa diária para R$ 2,00 (200 centavos) e verifica conflito 409 [7.2] [7.3]
    const tabelaPatch = await instance.app.request("/api/v1/circulacao/tabela-de-multa", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({ valorDiarioCentavos: 200, versao: 1 }),
    });
    expect(tabelaPatch.status).toBe(200);
    expect(await tabelaPatch.json()).toMatchObject({ valorDiarioCentavos: 200, versao: 2 });

    const stalePatch = await instance.app.request("/api/v1/circulacao/tabela-de-multa", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({ valorDiarioCentavos: 300, versao: 1 }),
    });
    expect(stalePatch.status).toBe(409);
    expect(await stalePatch.json()).toMatchObject({ currentVersion: 2 });

    // 5. Ana devolve 4 dias após o vencimento -> multa de 4 * 200 = 800 centavos + aviso enviado para Bruno
    clock.setNow(`${emprestimo.dataPrevista}T14:00:00.000Z`);
    clock.advanceDays(4);

    const devolucaoRes = await instance.app.request("/api/v1/circulacao/devolucoes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({ codigoDeBarras: "IDDD-01" }),
    });
    expect(devolucaoRes.status).toBe(200);
    const devolucaoJson = (await devolucaoRes.json()) as {
      multa: { id: string; valorCentavos: number; versao: number } | null;
      reservaAtendida: { id: string; situacao: string } | null;
    };
    expect(devolucaoJson.multa?.valorCentavos).toBe(800);
    expect(devolucaoJson.reservaAtendida?.situacao).toBe("pronta");

    // 6. Bruno vê seu aviso em GET /api/v1/avisos, mas Ana não pode consultar avisos de Bruno
    const avisosDoBruno = await instance.app.request("/api/v1/avisos", {
      headers: { Authorization: `Bearer ${tokenDoBruno}` },
    });
    expect(avisosDoBruno.status).toBe(200);
    const avisosDoBrunoJson = (await avisosDoBruno.json()) as { items: Array<{ matriculaAluno: string }> };
    expect(avisosDoBrunoJson.items.some((aviso) => aviso.matriculaAluno === "2026-0002")).toBe(true);

    const avisosNegadosDaAna = await instance.app.request("/api/v1/avisos?matriculaAluno=2026-0002", {
      headers: { Authorization: `Bearer ${tokenDaAna}` },
    });
    expect(avisosNegadosDaAna.status).toBe(403);

    // 7. Quita a multa de Ana e verifica trilha de auditoria acessível só à bibliotecária
    const quitacaoRes = await instance.app.request(`/api/v1/circulacao/multas/${devolucaoJson.multa!.id}/quitar`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDaBibliotecaria}` },
      body: JSON.stringify({ versao: devolucaoJson.multa!.versao }),
    });
    expect(quitacaoRes.status).toBe(200);

    const auditoriaDoAluno = await instance.app.request("/api/v1/eventos-de-auditoria", {
      headers: { Authorization: `Bearer ${tokenDaAna}` },
    });
    expect(auditoriaDoAluno.status).toBe(403);

    const auditoriaDaBibliotecaria = await instance.app.request("/api/v1/eventos-de-auditoria?limit=30", {
      headers: { Authorization: `Bearer ${tokenDaBibliotecaria}` },
    });
    expect(auditoriaDaBibliotecaria.status).toBe(200);
    const auditoriaJson = (await auditoriaDaBibliotecaria.json()) as { items: Array<{ acao: string }> };
    const actions = new Set(auditoriaJson.items.map((evento) => evento.acao));
    expect(actions.has("obra.catalogada")).toBe(true);
    expect(actions.has("emprestimo.criado")).toBe(true);
    expect(actions.has("exemplar.devolvido")).toBe(true);
    expect(actions.has("aviso.enviado")).toBe(true);
    expect(actions.has("tabela_de_multa.atualizada")).toBe(true);
    expect(actions.has("multa.quitada")).toBe(true);
  });
});

describe("Aquisição de exemplares ponta a ponta (spec 006)", () => {
  const BASE = "/api/v1/aquisicao/pedidos";
  const NOT_FOUND_ID = "0193b2c0-0000-7f00-8000-000000000999";
  let instance: BibliotecaAppInstance;
  let tokenDaBibliotecaria: string;
  let tokenDaAna: string;
  let tokenDoBruno: string;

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

  const inserirObra = async (titulo: string): Promise<string> => {
    const res = await call(tokenDaBibliotecaria, "POST", "/api/v1/acervo/obras", { titulo, autores: ["Autor"], assunto: "Teste" });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };

  /** Abre e envia um pedido de `quantidade` exemplares da obra; devolve o pedido já `enviado`. */
  const inserirPedidoEnviado = async (obraId: string, quantidade: number): Promise<PedidoDto> => {
    const aberto = await call(tokenDaBibliotecaria, "POST", BASE, {
      nomeFornecedor: "Livraria Central",
      itens: [{ obraId, quantidade, precoUnitarioCentavos: 8990 }],
    });
    expect(aberto.status).toBe(201);
    const pedido = (await aberto.json()) as PedidoDto;
    const enviado = await call(tokenDaBibliotecaria, "POST", `${BASE}/${pedido.id}/enviar`, { versao: pedido.versao });
    expect(enviado.status).toBe(200);
    return (await enviado.json()) as PedidoDto;
  };

  /** Obra com 1 exemplar emprestado a `C`, e as reservas `aguardando` de Ana (A) e Bruno (B), nessa ordem. */
  const prepararObraComFila = async (titulo: string, codigoDeBarras: string): Promise<string> => {
    const obraId = await inserirObra(titulo);
    expect((await call(tokenDaBibliotecaria, "POST", "/api/v1/circulacao/exemplares", { obraId, codigoDeBarras })).status).toBe(201);
    instance.secretaria.definirRegistroBruto({
      ra: "2026-0009",
      nome_civil: "Caio Prado Neto",
      sit_matricula: "MATRICULADO",
      cod_curso: "CC-01",
      email_institucional: "caio@alu.edu.br",
    });
    const emprestado = await call(tokenDaBibliotecaria, "POST", "/api/v1/circulacao/emprestimos", { matriculaAluno: "2026-0009", codigoDeBarras });
    expect(emprestado.status).toBe(201);
    expect((await call(tokenDaAna, "POST", "/api/v1/circulacao/reservas", { obraId })).status).toBe(201);
    expect((await call(tokenDoBruno, "POST", "/api/v1/circulacao/reservas", { obraId })).status).toBe(201);
    return obraId;
  };

  const reservasDe = async (matricula: string, obraId: string): Promise<ReservaDto[]> => {
    const res = await call(tokenDaBibliotecaria, "GET", `/api/v1/circulacao/alunos/${matricula}/resumo`);
    expect(res.status).toBe(200);
    return ((await res.json()) as ResumoDoAlunoDto).reservas.filter((reserva) => reserva.obraId === obraId);
  };

  const avisosDe = async (token: string): Promise<Array<{ matriculaAluno: string; assunto: string }>> => {
    const res = await call(token, "GET", "/api/v1/avisos");
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: Array<{ matriculaAluno: string; assunto: string }> }).items;
  };

  beforeAll(async () => {
    instance = await criarBibliotecaApp({
      databaseUrl: "pglite://memory",
      clock: new FixedClock("2026-12-21T10:00:00.000Z"),
      seedDemoData: true,
    });
    tokenDaBibliotecaria = await loginAs("bibliotecaria@bib.edu.br");
    tokenDaAna = await loginAs("ana@alu.edu.br");
    tokenDoBruno = await loginAs("bruno@alu.edu.br");
  });

  afterAll(async () => {
    await instance.close();
  });

  test("[spec 006 [1.5]] a Aquisição sobe com os demais módulos e o aluno recebe 403 forbidden nas sete rotas, sem alterar o pedido", async () => {
    expect(instance.activeModules).toContain("aquisicao");
    const obraId = await inserirObra("Obra do teste de papel");
    const pedido = await inserirPedidoEnviado(obraId, 2);
    const itemId = pedido.itens[0]!.id;
    const routes: Array<[string, string, string, unknown]> = [
      ["aquisicao.inserir-pedido", "POST", BASE, { nomeFornecedor: "X", itens: [{ obraId, quantidade: 1, precoUnitarioCentavos: 100 }] }],
      ["aquisicao.enviar-pedido", "POST", `${BASE}/${pedido.id}/enviar`, { versao: pedido.versao }],
      ["aquisicao.receber-exemplares", "POST", `${BASE}/${pedido.id}/recebimentos`, { versao: pedido.versao, exemplares: [{ itemId, codigoDeBarras: "NEGADO-01" }] }],
      ["aquisicao.cancelar-pedido", "POST", `${BASE}/${pedido.id}/cancelar`, { versao: pedido.versao }],
      ["aquisicao.encerrar-pedido", "POST", `${BASE}/${pedido.id}/encerrar`, { versao: pedido.versao }],
      ["aquisicao.listar-pedidos", "GET", BASE, undefined],
      ["aquisicao.visualizar-pedido", "GET", `${BASE}/${pedido.id}`, undefined],
    ];

    for (const [, method, path, body] of routes) {
      const res = await call(tokenDaAna, method, path, body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.headers.get("content-type")).toContain("application/problem+json");
      expect(((await res.json()) as { type: string }).type).toBe("/problems/forbidden");
    }

    const inalterado = await call(tokenDaBibliotecaria, "GET", `${BASE}/${pedido.id}`);
    expect(await inalterado.json()).toEqual(pedido);
    const auditoria = await call(tokenDaBibliotecaria, "GET", "/api/v1/eventos-de-auditoria?acao=authz.denied&limit=100");
    const negado = new Set(((await auditoria.json()) as { items: Array<{ recursoId: string }> }).items.map((e) => e.recursoId));
    for (const [handlerName] of routes) expect(negado.has(handlerName), handlerName).toBe(true);
  });

  test("[spec 006 [5.3]] recebimento de obra com fila: o primeiro da fila ganha a reserva pronta com o código e 1 aviso; o segundo, nada", async () => {
    const obraId = await prepararObraComFila("Obra com fila de reservas", "FILA-C01");
    const pedido = await inserirPedidoEnviado(obraId, 1);

    const recebido = await call(tokenDaBibliotecaria, "POST", `${BASE}/${pedido.id}/recebimentos`, {
      versao: pedido.versao,
      exemplares: [{ itemId: pedido.itens[0]!.id, codigoDeBarras: "fila-n01" }],
    });
    expect(recebido.status).toBe(201);
    const result = (await recebido.json()) as ReceberExemplaresResultadoDto;
    expect(result.pedido.situacao).toBe("recebido");

    const [reservaDaAna] = await reservasDe("2026-0001", obraId);
    expect(reservaDaAna).toMatchObject({ situacao: "pronta", codigoDeBarrasAtribuido: "FILA-N01" });
    const [reservaDoBruno] = await reservasDe("2026-0002", obraId);
    expect(reservaDoBruno).toMatchObject({ situacao: "aguardando", codigoDeBarrasAtribuido: null });

    const avisosDaAna = (await avisosDe(tokenDaAna)).filter((aviso) => aviso.assunto.includes("Obra com fila de reservas"));
    expect(avisosDaAna).toHaveLength(1);
    expect(avisosDaAna[0]!.assunto).toContain("Exemplar novo reservado");
    expect((await avisosDe(tokenDoBruno)).filter((aviso) => aviso.assunto.includes("Obra com fila de reservas"))).toHaveLength(0);

    const exemplares = await call(tokenDaBibliotecaria, "GET", `/api/v1/circulacao/exemplares?obraId=${obraId}`);
    const items = ((await exemplares.json()) as { items: Array<{ codigoDeBarras: string; situacao: string }> }).items;
    expect(items.find((exemplar) => exemplar.codigoDeBarras === "FILA-N01")).toMatchObject({ situacao: "reservado" });
  });

  test("[spec 006 [9.1]] cadastro manual de exemplar de obra com fila: 201 reservado, reserva de Ana pronta e 1 aviso", async () => {
    const obraId = await prepararObraComFila("Obra do cadastro manual", "MAN-C01");

    const cadastrado = await call(tokenDaBibliotecaria, "POST", "/api/v1/circulacao/exemplares", { obraId, codigoDeBarras: "MAN-N01" });
    expect(cadastrado.status).toBe(201);
    expect(await cadastrado.json()).toMatchObject({ situacao: "reservado", codigoDeBarras: "MAN-N01" });

    expect((await reservasDe("2026-0001", obraId))[0]).toMatchObject({ situacao: "pronta", codigoDeBarrasAtribuido: "MAN-N01" });
    expect((await reservasDe("2026-0002", obraId))[0]).toMatchObject({ situacao: "aguardando" });
    expect((await avisosDe(tokenDaAna)).filter((aviso) => aviso.assunto.includes("Obra do cadastro manual"))).toHaveLength(1);
    expect((await avisosDe(tokenDoBruno)).filter((aviso) => aviso.assunto.includes("Obra do cadastro manual"))).toHaveLength(0);
  });

  test("[spec 003 [5.2]] a baixa pela rota /excluir: 200 com o exemplar baixado, e a repetição recebe 409", async () => {
    const obraId = await inserirObra("Obra do exemplar perdido");
    const inserido = await call(tokenDaBibliotecaria, "POST", "/api/v1/circulacao/exemplares", { obraId, codigoDeBarras: "PER-01" });
    const exemplar = (await inserido.json()) as { id: string; versao: number };
    const rota = `/api/v1/circulacao/exemplares/${exemplar.id}/excluir`;

    const baixado = await call(tokenDaBibliotecaria, "POST", rota, { versao: exemplar.versao });
    expect(baixado.status).toBe(200);
    expect(await baixado.json()).toMatchObject({ id: exemplar.id, situacao: "baixado" });

    expect((await call(tokenDaBibliotecaria, "POST", rota, { versao: exemplar.versao })).status).toBe(409);
  });

  test("[ADR-0031] falha na entrega depois do COMMIT: o recebimento fica (201), e a composição registra a falha numa linha JSON, sem dado pessoal", async () => {
    const obraId = await prepararObraComFila("Obra da entrega que falha", "FALHA-C01");
    const pedido = await inserirPedidoEnviado(obraId, 1);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const enviar = vi.spyOn(instance.envioDeEmail, "enviar").mockRejectedValue(new Error("SMTP fora do ar para ana@alu.edu.br"));
    let linhas: string[];
    try {
      const recebido = await call(tokenDaBibliotecaria, "POST", `${BASE}/${pedido.id}/recebimentos`, {
        versao: pedido.versao,
        exemplares: [{ itemId: pedido.itens[0]!.id, codigoDeBarras: "falha-n01" }],
      });
      expect(recebido.status).toBe(201);
      linhas = logged.mock.calls.map(([linha]) => String(linha));
    } finally {
      enviar.mockRestore();
      logged.mockRestore();
    }

    expect(linhas.length).toBeGreaterThanOrEqual(1);
    const entry = JSON.parse(linhas[0]!) as Record<string, string>;
    expect(entry).toMatchObject({ level: "error", useCase: expect.stringContaining("circulacao") });
    expect(entry.errorMessage).not.toContain("ana@alu.edu.br");
    for (const linha of linhas) {
      expect(linha).not.toContain("ana@alu.edu.br");
      expect(linha).not.toContain("2026-0001");
    }
  });

  /** Recebe 1 exemplar do primeiro item de um pedido `enviado`; devolve o pedido já `recebido-em-parte`. */
  const receberUm = async (pedido: PedidoDto, codigoDeBarras: string): Promise<PedidoDto> => {
    const res = await call(tokenDaBibliotecaria, "POST", `${BASE}/${pedido.id}/recebimentos`, {
      versao: pedido.versao,
      exemplares: [{ itemId: pedido.itens[0]!.id, codigoDeBarras }],
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as ReceberExemplaresResultadoDto).pedido;
  };

  const listarPedidos = async (query = ""): Promise<{ items: PedidoDto[]; nextCursor: string | null }> => {
    const res = await call(tokenDaBibliotecaria, "GET", `${BASE}${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as { items: PedidoDto[]; nextCursor: string | null };
  };

  test("[spec 006 [1.2]] quantidade 0 na abertura: 400 validation-error apontando o campo, e nenhum pedido é gravado", async () => {
    const obraId = await inserirObra("Obra da quantidade zero");
    const antes = (await listarPedidos("?limit=100")).items.map((item) => item.id);

    const zero = await call(tokenDaBibliotecaria, "POST", BASE, {
      nomeFornecedor: "Livraria",
      itens: [{ obraId, quantidade: 0, precoUnitarioCentavos: 100 }],
    });

    expect(zero.status).toBe(400);
    expect(await zero.json()).toMatchObject({ type: "/problems/validation-error", errors: [{ field: "itens.0.quantidade" }] });
    expect((await listarPedidos("?limit=100")).items.map((item) => item.id)).toEqual(antes);
  });

  test("[spec 006 [3.5]] código já cadastrado na Circulação: 409 codigo-de-barras-ja-cadastrado; o mesmo código duas vezes no corpo: 400 validation-error", async () => {
    const obraId = await inserirObra("Obra do código repetido");
    const pedido = await inserirPedidoEnviado(obraId, 2);
    const itemId = pedido.itens[0]!.id;
    expect((await call(tokenDaBibliotecaria, "POST", "/api/v1/circulacao/exemplares", { obraId, codigoDeBarras: "CICLO-EXISTE" })).status).toBe(201);

    const jaRecebidos = await call(tokenDaBibliotecaria, "POST", `${BASE}/${pedido.id}/recebimentos`, {
      versao: pedido.versao,
      exemplares: [{ itemId, codigoDeBarras: "ciclo-existe" }],
    });
    expect(jaRecebidos.status).toBe(409);
    expect(((await jaRecebidos.json()) as { type: string }).type).toBe("/problems/codigo-de-barras-ja-cadastrado");

    const repetido = await call(tokenDaBibliotecaria, "POST", `${BASE}/${pedido.id}/recebimentos`, {
      versao: pedido.versao,
      exemplares: [{ itemId, codigoDeBarras: "CICLO-01" }, { itemId, codigoDeBarras: "ciclo-01" }],
    });
    expect(repetido.status).toBe(400);
    expect(((await repetido.json()) as { type: string }).type).toBe("/problems/validation-error");

    // Nenhuma das duas recusas gravou nada: o pedido segue como estava
    const inalterado = (await (await call(tokenDaBibliotecaria, "GET", `${BASE}/${pedido.id}`)).json()) as PedidoDto;
    expect(inalterado).toMatchObject({ situacao: "enviado", versao: pedido.versao });
    expect(inalterado.recebimentos).toEqual([]);
  });

  test("[spec 006 [7.2]] detalhe do pedido com título do Acervo, saldo e recebimentos; id inexistente: 404", async () => {
    const obraId = await inserirObra("Obra do detalhe");
    const recebido = await receberUm(await inserirPedidoEnviado(obraId, 2), "DET-01");
    expect(recebido).toMatchObject({ situacao: "recebido-em-parte" });

    const detail = await call(tokenDaBibliotecaria, "GET", `${BASE}/${recebido.id}`);

    expect(detail.status).toBe(200);
    const body = (await detail.json()) as PedidoDto;
    expect(body.itens[0]).toMatchObject({ tituloObra: "Obra do detalhe", quantidadeRecebida: 1, saldo: 1 });
    expect(body.recebimentos[0]!.exemplares.map((exemplar) => exemplar.codigoDeBarras)).toEqual(["DET-01"]);
    expect((await call(tokenDaBibliotecaria, "GET", `${BASE}/${NOT_FOUND_ID}`)).status).toBe(404);
  });

  test("[spec 006 [7.1]] a lista filtra por estado e a paginação por nextCursor percorre cada pedido uma só vez, do mais novo ao mais antigo", async () => {
    const obraId = await inserirObra("Obra da lista");
    const paraEncerrar = await receberUm(await inserirPedidoEnviado(obraId, 2), "LST-01");
    const encerrado = await call(tokenDaBibliotecaria, "POST", `${BASE}/${paraEncerrar.id}/encerrar`, { versao: paraEncerrar.versao });
    expect(encerrado.status).toBe(200);
    expect(await encerrado.json()).toMatchObject({ situacao: "encerrado" });
    const outroPedido = (await (
      await call(tokenDaBibliotecaria, "POST", BASE, { nomeFornecedor: "Outra", itens: [{ obraId, quantidade: 1, precoUnitarioCentavos: 1 }] })
    ).json()) as PedidoDto;
    const cancelado = await call(tokenDaBibliotecaria, "POST", `${BASE}/${outroPedido.id}/cancelar`, { versao: outroPedido.versao });
    expect(await cancelado.json()).toMatchObject({ situacao: "cancelado" });

    const soEncerrados = (await listarPedidos("?situacao=encerrado")).items;
    expect(soEncerrados.length).toBeGreaterThanOrEqual(1);
    expect(soEncerrados.map((item) => item.id)).toContain(paraEncerrar.id);
    expect(soEncerrados.every((item) => item.situacao === "encerrado")).toBe(true);
    expect((await listarPedidos("?situacao=cancelado")).items.map((item) => item.id)).toContain(outroPedido.id);

    const vistos: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await listarPedidos(`?limit=1${cursor ? `&cursor=${cursor}` : ""}`);
      vistos.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(vistos.length).toBeGreaterThanOrEqual(2);
    expect(new Set(vistos).size).toBe(vistos.length);
    expect(vistos).toEqual([...vistos].sort().reverse());
    expect(vistos).toEqual(expect.arrayContaining([paraEncerrar.id, outroPedido.id]));
    expect((await call(tokenDaBibliotecaria, "GET", `${BASE}?limit=0`)).status).toBe(400);
  });
});

describe("Composição da Aquisição (spec 006, plano §2.6)", () => {
  test.each([
    ["aquisicao", "acervo"],
    ["aquisicao,acervo", "circulacao"],
    ["aquisicao,circulacao", "acervo"],
  ])("MODULES=%s não sobe: a Aquisição exige %s no mesmo processo", async (modules, missing) => {
    await expect(criarBibliotecaApp({ databaseUrl: "pglite://memory", modules })).rejects.toThrow(new RegExp(`'${missing}'`));
  });
});
