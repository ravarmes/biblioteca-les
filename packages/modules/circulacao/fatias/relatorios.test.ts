import type { ResumoInternoDaObra, SituacaoDaReserva, SituacaoDoEmprestimo } from "@biblioteca/contract";
import { newUuidV7, type UseCase } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { Aluno } from "../dominio/aluno.ts";
import { Exemplar } from "../dominio/exemplar.ts";
import { Dinheiro, Email, Matricula } from "../dominio/objetos-de-valor.ts";
import { InMemoryCirculacaoRepository } from "../infraestrutura/in-memory-circulacao-repo.ts";
import type { CirculacaoDeps } from "./compartilhado.ts";
import { criarRelatarObrasMaisEmprestadasHandler } from "./relatar-obras-mais-emprestadas/handler.ts";
import { criarRelatarReservasPorAlunoHandler } from "./relatar-reservas-por-aluno/handler.ts";

const NOVEMBRO = { dataInicio: "2026-11-01", dataTermino: "2026-11-30" };

function buildHarness() {
  const repo = new InMemoryCirculacaoRepository();
  const obras = new Map<string, ResumoInternoDaObra>();
  const naoUsado = async (): Promise<never> => {
    throw new Error("relatório não usa esta porta");
  };
  const deps: CirculacaoDeps = {
    acervo: {
      buscarObra: async (id) => obras.get(id) ?? null,
      buscarObrasPorIds: async (ids) => new Map(ids.flatMap((id) => (obras.has(id) ? [[id, obras.get(id)!] as const] : []))),
    },
    avisos: { tratarExemplarDevolvido: naoUsado, tratarExemplarNovoReservado: naoUsado },
    secretaria: { buscarPorMatricula: naoUsado },
    calendario: { obterCalendario: naoUsado },
    repositoryFor: () => repo,
  };
  const { mediator, audit } = createInMemoryMediator();

  const umAluno = (matricula: string, nome: string): string => {
    const { props } = Aluno.daSecretaria(
      {
        matricula: Matricula.de(matricula),
        nome,
        email: Email.de(`${matricula}@alu.edu.br`),
        situacaoMatricula: "ativa",
        situacaoBruta: "MATRICULADO",
        codigoCurso: "CC-01",
      },
      "2026-01-01T00:00:00.000Z",
    );
    repo.alunos.set(props.id, props);
    return props.id;
  };
  const umaObra = (titulo: string): string => {
    const id = newUuidV7();
    obras.set(id, { id, titulo, autores: ["Autor"], assunto: "Engenharia de Software", isbn: null });
    return id;
  };
  const umaReserva = (alunoId: string, dia: string, situacao: SituacaoDaReserva): void => {
    const id = newUuidV7();
    repo.reservas.set(id, {
      id,
      obraId: newUuidV7(),
      alunoId,
      exemplarAtribuidoId: null,
      situacao,
      criadoEm: dia.includes("T") ? dia : `${dia}T12:00:00.000Z`,
      expiraEm: null,
      versao: 1,
    });
  };
  const umEmprestimo = (
    obraId: string,
    dataEmprestimo: string,
    situacao: SituacaoDoEmprestimo,
    extra: { devolvidoEm?: string; renovacoes?: number; multa?: number } = {},
  ): void => {
    const id = newUuidV7();
    const alunoId = newUuidV7();
    // A obra do empréstimo é a do exemplar (ADR-0037)
    const exemplar = Exemplar.cadastrar({ obraId, codigoDeBarras: `REL-${id.slice(-12)}` }, "2026-01-01T00:00:00.000Z").props;
    repo.exemplares.set(exemplar.id, exemplar);
    repo.emprestimos.set(id, {
      id,
      exemplarId: exemplar.id,
      alunoId,
      dataEmprestimo,
      dataPrevista: "2026-11-30",
      dataDevolucao: extra.devolvidoEm ?? null,
      quantidadeRenovacoes: extra.renovacoes ?? 0,
      situacao,
      versao: 1,
    });
    if (extra.multa) {
      const multaId = newUuidV7();
      repo.multas.set(multaId, {
        id: multaId,
        alunoId,
        emprestimoId: id,
        diasDeAtraso: 1,
        valorDiario: Dinheiro.deCentavos(extra.multa),
        valor: Dinheiro.deCentavos(extra.multa),
        situacao: "pendente",
        criadoEm: "2026-12-01T12:00:00.000Z",
        quitadaEm: null,
        versao: 1,
      });
    }
  };
  const gerar = <I, O, P>(handler: UseCase<I, O, P>, filtro: I, role: "bibliotecaria" | "aluno" = "bibliotecaria") =>
    mediator.send(handler, filtro, { principal: aPrincipal({ role }) });

  return { deps, repo, audit, umAluno, umaObra, umaReserva, umEmprestimo, gerar };
}

describe("Relatório: reservas por aluno (spec 003 História 9, ADR-0036)", () => {
  function comReservas() {
    const h = buildHarness();
    const bruno = h.umAluno("2026-0002", "Bruno Costa");
    const ana = h.umAluno("2026-0001", "Ana Beatriz");
    const carla = h.umAluno("2026-0003", "Carla Dias");
    h.umaReserva(bruno, "2026-11-10", "aguardando");
    h.umaReserva(ana, "2026-11-11", "cancelada");
    h.umaReserva(carla, "2026-11-05", "concluida");
    h.umaReserva(carla, "2026-11-12", "pronta");
    h.umaReserva(carla, "2026-11-20", "expirada");
    const relatar = criarRelatarReservasPorAlunoHandler(h.deps);
    return { ...h, ana, relatar };
  }

  test("[9.1] uma linha por aluno, de quem mais reservou a quem menos reservou, com a contagem por situação e os totais", async () => {
    const h = comReservas();
    expect(h.relatar).toMatchObject({ name: "circulacao.relatar-reservas-por-aluno", readOnly: true });

    const relatorio = await h.gerar(h.relatar, NOVEMBRO);
    expect(relatorio).toEqual({
      ...NOVEMBRO,
      situacao: null,
      linhas: [
        { matriculaAluno: "2026-0003", nomeAluno: "Carla Dias", reservas: 3, aguardando: 0, prontas: 1, concluidas: 1, expiradas: 1, canceladas: 0 },
        { matriculaAluno: "2026-0001", nomeAluno: "Ana Beatriz", reservas: 1, aguardando: 0, prontas: 0, concluidas: 0, expiradas: 0, canceladas: 1 },
        { matriculaAluno: "2026-0002", nomeAluno: "Bruno Costa", reservas: 1, aguardando: 1, prontas: 0, concluidas: 0, expiradas: 0, canceladas: 0 },
      ],
      totais: { reservas: 5, aguardando: 1, prontas: 1, concluidas: 1, expiradas: 1, canceladas: 1 },
    });
    expect(h.audit.events).toHaveLength(0);
  });

  test("[9.2] com situação no filtro, só ela conta, e o aluno sem nenhuma não aparece", async () => {
    const h = comReservas();
    const relatorio = await h.gerar(h.relatar, { ...NOVEMBRO, situacao: "cancelada" });
    expect(relatorio.situacao).toBe("cancelada");
    expect(relatorio.linhas.map((linha) => [linha.nomeAluno, linha.reservas, linha.canceladas])).toEqual([["Ana Beatriz", 1, 1]]);
    expect(relatorio.totais).toEqual({ reservas: 1, aguardando: 0, prontas: 0, concluidas: 0, expiradas: 0, canceladas: 1 });
  });

  test("[9.3] o primeiro e o último dia do período entram; a véspera e o dia seguinte, não", async () => {
    const h = buildHarness();
    const ana = h.umAluno("2026-0001", "Ana Beatriz");
    h.umaReserva(ana, "2026-10-31T23:59:59.999Z", "aguardando");
    h.umaReserva(ana, "2026-11-01T00:00:00.000Z", "pronta");
    h.umaReserva(ana, "2026-11-30T23:59:59.999Z", "expirada");
    h.umaReserva(ana, "2026-12-01T00:00:00.000Z", "concluida");
    const { totais } = await h.gerar(criarRelatarReservasPorAlunoHandler(h.deps), NOVEMBRO);
    expect(totais).toEqual({ reservas: 2, aguardando: 0, prontas: 1, concluidas: 0, expiradas: 1, canceladas: 0 });
  });

  test("[9.5] [9.6] período sem reserva sai vazio e com os totais em zero; aluno não gera", async () => {
    const h = comReservas();
    const vazio = await h.gerar(h.relatar, { dataInicio: "2025-01-01", dataTermino: "2025-01-31" });
    expect(vazio.linhas).toEqual([]);
    expect(vazio.totais).toEqual({ reservas: 0, aguardando: 0, prontas: 0, concluidas: 0, expiradas: 0, canceladas: 0 });
    await expect(h.gerar(h.relatar, NOVEMBRO, "aluno")).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("Relatório: obras mais emprestadas (spec 003 História 10, ADR-0036)", () => {
  function comEmprestimos() {
    const h = buildHarness();
    const refatoracao = h.umaObra("Refatoração");
    const arquitetura = h.umaObra("Arquitetura Limpa");
    const ddd = h.umaObra("Domain-Driven Design");
    h.umEmprestimo(refatoracao, "2026-11-03", "ativo");
    h.umEmprestimo(arquitetura, "2026-11-04", "devolvido", { devolvidoEm: "2026-11-30" });
    h.umEmprestimo(ddd, "2026-11-01", "devolvido", { devolvidoEm: "2026-12-02", renovacoes: 2, multa: 200 });
    h.umEmprestimo(ddd, "2026-11-30", "devolvido", { devolvidoEm: "2026-12-05", renovacoes: 1, multa: 350 });
    h.umEmprestimo(ddd, "2026-11-10", "ativo");
    h.umEmprestimo(ddd, "2026-11-10", "cancelado", { renovacoes: 9 });
    return { ...h, ddd, relatar: criarRelatarObrasMaisEmprestadasHandler(h.deps) };
  }

  test("[10.1] [10.2] uma linha por obra, da mais emprestada à menos, com renovações, atrasos, multas e totais; o cancelado não conta", async () => {
    const h = comEmprestimos();
    expect(h.relatar).toMatchObject({ name: "circulacao.relatar-obras-mais-emprestadas", readOnly: true });
    const relatorio = await h.gerar(h.relatar, NOVEMBRO);
    expect(relatorio).toMatchObject({ ...NOVEMBRO, situacao: null });
    expect(relatorio.linhas).toEqual([
      { obraId: h.ddd, tituloObra: "Domain-Driven Design", emprestimos: 3, renovacoes: 3, devolvidosComAtraso: 2, multasCentavos: 550 },
      { obraId: expect.any(String), tituloObra: "Arquitetura Limpa", emprestimos: 1, renovacoes: 0, devolvidosComAtraso: 0, multasCentavos: 0 },
      { obraId: expect.any(String), tituloObra: "Refatoração", emprestimos: 1, renovacoes: 0, devolvidosComAtraso: 0, multasCentavos: 0 },
    ]);
    expect(relatorio.totais).toEqual({ emprestimos: 5, renovacoes: 3, devolvidosComAtraso: 2, multasCentavos: 550 });
  });

  test("[10.2] com situação no filtro, só ela conta", async () => {
    const h = comEmprestimos();
    const relatorio = await h.gerar(h.relatar, { ...NOVEMBRO, situacao: "ativo" });
    expect(relatorio.situacao).toBe("ativo");
    expect(relatorio.linhas.map((linha) => [linha.tituloObra, linha.emprestimos])).toEqual([
      ["Domain-Driven Design", 1],
      ["Refatoração", 1],
    ]);
  });

  test("[10.3] vale a data do empréstimo, com os dois dias do período incluídos, e só a bibliotecária gera", async () => {
    const h = comEmprestimos();
    const relatorio = await h.gerar(h.relatar, { dataInicio: "2026-11-02", dataTermino: "2026-11-29" });
    expect(relatorio.linhas.find((linha) => linha.obraId === h.ddd)?.emprestimos).toBe(1);
    await expect(h.gerar(h.relatar, NOVEMBRO, "aluno")).rejects.toMatchObject({ code: "forbidden" });
  });

  test("obra que saiu do Acervo continua na conta, sem o título", async () => {
    const h = buildHarness();
    h.umEmprestimo(newUuidV7(), "2026-11-10", "ativo");
    const relatorio = await h.gerar(criarRelatarObrasMaisEmprestadasHandler(h.deps), NOVEMBRO);
    expect(relatorio.linhas[0]).toMatchObject({ tituloObra: "Obra não identificada", emprestimos: 1 });
  });
});
