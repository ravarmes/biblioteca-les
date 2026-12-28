import type { CancelarEmprestimoResultadoDto, EmprestimoDto, PaginaDeEventosDeAuditoriaDto } from "@biblioteca/contract";
import { FixedClock } from "@biblioteca/module-circulacao/publico";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type BibliotecaAppInstance, criarBibliotecaApp } from "./composition.ts";

describe("API HTTP: cancelar empréstimo registrado por engano (spec 003 História 6)", () => {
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

  test("[6.1] [6.2] [6.4] [6.5] [6.8] a rota cancela uma vez só, exige motivo e bibliotecária, e a trilha guarda o motivo", async () => {
    const bibliotecaria = await chamarComo("bibliotecaria@bib.edu.br");
    const ana = await chamarComo("ana@alu.edu.br");
    const emprestimo = (await (
      await bibliotecaria("/circulacao/emprestimos", { matriculaAluno: "2026-0001", codigoDeBarras: "DDD-001" })
    ).json()) as EmprestimoDto;
    const rota = `/circulacao/emprestimos/${emprestimo.id}/cancelar`;

    expect((await ana(rota, { motivo: "Não quero mais", versao: 1 })).status).toBe(403);

    const semMotivo = await bibliotecaria(rota, { motivo: " ", versao: 1 });
    expect(semMotivo.status).toBe(400);
    expect(await semMotivo.json()).toMatchObject({
      type: "/problems/validation-error",
      errors: [{ field: "motivo", message: "motivo é obrigatório" }],
    });

    const resposta = await bibliotecaria(rota, { motivo: "Matrícula errada", versao: 1 });
    expect(resposta.status).toBe(200);
    const resultado = (await resposta.json()) as CancelarEmprestimoResultadoDto;
    expect(resultado).toMatchObject({
      emprestimo: { situacao: "cancelado", dataDevolucao: null, versao: 2 },
      exemplar: { codigoDeBarras: "DDD-001", situacao: "disponivel" },
      cancelamento: { motivo: "Matrícula errada", canceladoEm: "2026-11-10T10:00:00.000Z" },
      reservaAtendida: null,
    });

    const deNovo = await bibliotecaria(rota, { motivo: "Matrícula errada", versao: 2 });
    expect(deNovo.status).toBe(409);
    expect(await deNovo.json()).toMatchObject({ type: "/problems/sem-emprestimo-ativo" });

    const trilha = (await (
      await bibliotecaria("/eventos-de-auditoria?acao=emprestimo.cancelado")
    ).json()) as PaginaDeEventosDeAuditoriaDto;
    const sucesso = trilha.items.find((evento) => evento.resultado === "sucesso");
    expect(sucesso).toMatchObject({
      recursoId: emprestimo.id,
      atorId: resultado.cancelamento.canceladoPor,
      alteracoes: { matriculaAluno: "2026-0001", motivo: "Matrícula errada" },
    });
  });
});
