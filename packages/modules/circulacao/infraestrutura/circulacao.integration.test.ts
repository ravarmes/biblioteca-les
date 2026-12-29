import { resolve } from "node:path";
import type { ExemplaresRecebidosEventV1 } from "@biblioteca/contract";
import {
  createManagedDatabase,
  type ManagedDatabase,
  Mediator,
  newUuidV7,
  runInUnitOfWork,
} from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { aPrincipal } from "@biblioteca/core/testing";
import { criarAcervoFacadeEmProcesso } from "@biblioteca/module-acervo/publico";
import { criarAvisosFacadeEmProcesso, type MensagemDeEmail } from "@biblioteca/module-avisos/publico";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Exemplar, type ExemplarProps } from "../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE, type CirculacaoRepository } from "../dominio/ports.ts";
import type { EmprestimoProps } from "../dominio/emprestimo.ts";
import { CodigoDeBarras, Dinheiro, FixedClock, Matricula } from "../dominio/objetos-de-valor.ts";
import { Reserva, type ReservaProps } from "../dominio/reserva.ts";
import { InMemorySecretaria } from "./tradutor-da-secretaria.ts";
import { CalendarioConformistaClient, gerarDiasLetivos } from "./calendario-client.ts";
import { InMemoryCirculacaoRepository } from "./in-memory-circulacao-repo.ts";
import { KyselyCirculacaoRepository, kyselyCirculacaoRepository } from "./kysely-circulacao-repo.ts";
import { kyselyTabelaDeMultaRepository } from "./tabela-de-multa-repository.ts";
import { criarCirculacaoFacadeEmProcesso } from "../publico/index.ts";
import { criarAtualizarTabelaDeMultaHandler } from "../fatias/atualizar-tabela-de-multa/handler.ts";
import { criarConsultarResumoDoAlunoHandler } from "../fatias/consultar-resumo-do-aluno/handler.ts";
import { criarEmprestarExemplarHandler } from "../fatias/emprestar-exemplar/handler.ts";
import { criarReservarObraHandler } from "../fatias/reservar-obra/handler.ts";
import { criarCadastrarExemplarHandler } from "../fatias/cadastrar-exemplar/handler.ts";
import { criarCancelarEmprestimoHandler } from "../fatias/cancelar-emprestimo/handler.ts";
import { criarCancelarReservaHandler } from "../fatias/cancelar-reserva/handler.ts";
import { criarDevolverExemplarHandler } from "../fatias/devolver-exemplar/handler.ts";
import type { CirculacaoDeps } from "../fatias/compartilhado.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

async function semearObra(db: ManagedDatabase["db"], titulo: string, autor: string): Promise<string> {
  const id = newUuidV7();
  await runInUnitOfWork(db, { role: "mod_acervo", searchPath: "acervo" }, async (trx) => {
    await sql`
      INSERT INTO acervo.obras (id, titulo, autores, assunto, isbn, versao)
      VALUES (${id}::uuid, ${titulo}, ${JSON.stringify([autor])}::jsonb, 'Engenharia de Software', NULL, 1)
    `.execute(trx);
  });
  return id;
}

describe("Integração SQL do módulo Circulação (concorrência, atomicidade e fluxos multi-módulo)", () => {
  let managed: ManagedDatabase;

  beforeEach(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterEach(async () => {
    await managed.close();
  });

  test("[9.1]-[9.3] [10.1]-[10.3] os relatórios contam igual no repositório em memória e no PostgreSQL", async () => {
    const obraA = await semearObra(managed.db, "Redes de Computadores", "Andrew Tanenbaum");
    const obraB = await semearObra(managed.db, "Compiladores", "Alfred Aho");
    const secretaria = new InMemorySecretaria();
    const ana = (await secretaria.buscarPorMatricula(Matricula.de("2026-0001")))!;
    const bruno = (await secretaria.buscarPorMatricula(Matricula.de("2026-0002")))!;
    const novembro = { dataInicio: "2026-11-01", dataTermino: "2026-11-30" };

    const exercise = async (repo: CirculacaoRepository) => {
      const alunoA = await repo.sincronizarAlunoDaSecretaria(ana, "2026-10-01T10:00:00.000Z");
      const alunoB = await repo.sincronizarAlunoDaSecretaria(bruno, "2026-10-01T10:00:00.000Z");
      const reservar = (obraId: string, alunoId: string, criadoEm: string, situacao: ReservaProps["situacao"]) =>
        repo.inserirReserva({ ...Reserva.criar({ obraId, alunoId, nowIso: criadoEm }).props, situacao });
      await reservar(obraA, alunoA.id, "2026-10-31T23:59:59.999Z", "expirada");
      await reservar(obraA, alunoA.id, "2026-11-01T00:00:00.000Z", "cancelada");
      await reservar(obraA, alunoA.id, "2026-11-15T10:00:00.000Z", "aguardando");
      await reservar(obraB, alunoA.id, "2026-11-15T10:00:00.000Z", "concluida");
      await reservar(obraA, alunoB.id, "2026-11-30T23:59:59.999Z", "pronta");
      await reservar(obraB, alunoB.id, "2026-12-01T00:00:00.000Z", "aguardando");

      let codigo = 0;
      const emprestar = async (
        obraId: string,
        dataEmprestimo: string,
        depois?: { devolvidoEm?: string; renovacoes?: number; situacao: EmprestimoProps["situacao"]; multa?: number },
      ) => {
        const t0 = `${dataEmprestimo}T10:00:00.000Z`;
        const exemplar = await repo.inserirExemplar(Exemplar.cadastrar({ obraId, codigoDeBarras: `REL-${++codigo}` }, t0).props);
        const aluno = (await repo.carregarAluno((await repo.sincronizarAlunoDaSecretaria({ ...ana, matricula: Matricula.de(`REL-${codigo}`) }, t0)).id))!;
        const tomado = aluno.tomarEmprestado({ exemplarId: exemplar.id, obraId, dataEmprestimo, dataPrevista: "2026-11-30" }, t0);
        await repo.salvarAluno(tomado.aluno, aluno.props.versao);
        if (!depois) return;
        const { props } = tomado.emprestimo;
        await repo.atualizarEmprestimoComVersao(
          {
            ...props,
            situacao: depois.situacao,
            dataDevolucao: depois.devolvidoEm ?? null,
            quantidadeRenovacoes: depois.renovacoes ?? 0,
            versao: props.versao + 1,
          },
          props.versao,
        );
        if (depois.multa) {
          await repo.inserirMulta({
            id: newUuidV7(),
            alunoId: aluno.props.id,
            emprestimoId: props.id,
            diasDeAtraso: 1,
            valorDiario: Dinheiro.deCentavos(depois.multa),
            valor: Dinheiro.deCentavos(depois.multa),
            situacao: "pendente",
            criadoEm: "2026-12-10T10:00:00.000Z",
            quitadaEm: null,
            versao: 1,
          });
        }
      };
      await emprestar(obraA, "2026-10-31");
      await emprestar(obraA, "2026-11-01", { situacao: "devolvido", devolvidoEm: "2026-12-01", renovacoes: 2, multa: 150 });
      await emprestar(obraA, "2026-11-30", { situacao: "devolvido", devolvidoEm: "2026-11-30" });
      await emprestar(obraA, "2026-11-10", { situacao: "cancelado", renovacoes: 7 });
      await emprestar(obraB, "2026-11-10");
      await emprestar(obraB, "2026-12-01");

      const porAluno = await repo.contarReservasPorAluno(novembro);
      const porObra = await repo.contarEmprestimosPorObra(novembro);
      return {
        porAluno: porAluno.sort((a, b) => a.matriculaAluno.localeCompare(b.matriculaAluno)),
        soConcluidas: await repo.contarReservasPorAluno({ ...novembro, situacao: "concluida" }),
        porObra: porObra.sort((a, b) => b.emprestimos - a.emprestimos),
        soAtivos: await repo.contarEmprestimosPorObra({ ...novembro, situacao: "ativo" }),
        vazio: await repo.contarEmprestimosPorObra({ dataInicio: "2025-01-01", dataTermino: "2025-01-31" }),
      };
    };

    const zeros = { aguardando: 0, prontas: 0, concluidas: 0, expiradas: 0, canceladas: 0 };
    const daAna = { matriculaAluno: "2026-0001", nomeAluno: "Ana Beatriz Silva" };
    const expected = {
      porAluno: [
        { ...daAna, ...zeros, reservas: 3, aguardando: 1, concluidas: 1, canceladas: 1 },
        { matriculaAluno: "2026-0002", nomeAluno: "Bruno Costa Oliveira", ...zeros, reservas: 1, prontas: 1 },
      ],
      soConcluidas: [{ ...daAna, ...zeros, reservas: 1, concluidas: 1 }],
      porObra: [
        { obraId: obraA, emprestimos: 2, renovacoes: 2, devolvidosComAtraso: 1, multasCentavos: 150 },
        { obraId: obraB, emprestimos: 1, renovacoes: 0, devolvidosComAtraso: 0, multasCentavos: 0 },
      ],
      soAtivos: [{ obraId: obraB, emprestimos: 1, renovacoes: 0, devolvidosComAtraso: 0, multasCentavos: 0 }],
      vazio: [],
    };
    expect(await exercise(new InMemoryCirculacaoRepository())).toEqual(expected);
    expect(
      await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) => exercise(new KyselyCirculacaoRepository(trx))),
    ).toEqual(expected);
  });

  test("[4.4] buscarExemplaresPorCodigosDeBarras devolve só os exemplares já cadastrados, igual no repositório em memória e no PostgreSQL", async () => {
    const obraId = await semearObra(managed.db, "Redes de Computadores", "Andrew Tanenbaum");
    const t0 = "2026-12-21T10:00:00.000Z";

    const exercise = async (repo: CirculacaoRepository) => {
      await repo.inserirExemplar(Exemplar.cadastrar({ obraId, codigoDeBarras: "BUS-01" }, t0).props);
      await repo.inserirExemplar(Exemplar.cadastrarReservado({ obraId, codigoDeBarras: "BUS-02" }, t0).props);
      await repo.inserirExemplar(Exemplar.cadastrar({ obraId, codigoDeBarras: "BUS-03" }, t0).props);

      const encontrado = await repo.buscarExemplaresPorCodigosDeBarras([
        CodigoDeBarras.de("bus-02"),
        CodigoDeBarras.de("BUS-01"),
        CodigoDeBarras.de("BUS-404"),
        CodigoDeBarras.de("BUS-01"),
      ]);
      const vazio = await repo.buscarExemplaresPorCodigosDeBarras([]);
      return {
        encontrado: encontrado.map((exemplar) => ({ codigoDeBarras: exemplar.codigoDeBarras.valor, situacao: exemplar.situacao, obraId: exemplar.obraId })).sort((a, b) =>
          a.codigoDeBarras.localeCompare(b.codigoDeBarras),
        ),
        vazio,
      };
    };

    const expected = {
      encontrado: [
        { codigoDeBarras: "BUS-01", situacao: "disponivel", obraId },
        { codigoDeBarras: "BUS-02", situacao: "reservado", obraId },
      ],
      vazio: [],
    };
    expect(await exercise(new InMemoryCirculacaoRepository())).toEqual(expected);
    expect(
      await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) => exercise(kyselyCirculacaoRepository(trx))),
    ).toEqual(expected);
  });

  test("[4.4] inserirExemplarSeAusente grava o exemplar novo e devolve null, sem erro, para um código já cadastrado; inserirExemplar continua recusando com codigo-de-barras-ja-cadastrado (memória e PostgreSQL)", async () => {
    const obraId = await semearObra(managed.db, "Sistemas Distribuídos", "Andrew Tanenbaum");
    const t0 = "2026-12-21T10:00:00.000Z";

    const exercise = async (repo: CirculacaoRepository) => {
      const primeiro = await repo.inserirExemplarSeAusente(Exemplar.cadastrar({ obraId, codigoDeBarras: "ABS-01" }, t0).props);
      // Mesmo código (em outra caixa), com outro id e outro status: não grava nada e não falha
      const deNovo = await repo.inserirExemplarSeAusente(Exemplar.cadastrarReservado({ obraId, codigoDeBarras: "abs-01" }, t0).props);
      const manual = await repo.inserirExemplar(Exemplar.cadastrar({ obraId, codigoDeBarras: "ABS-02" }, t0).props).then(
        () => "ok",
        (error: unknown) => error,
      );
      const gravados = await repo.buscarExemplaresPorCodigosDeBarras([CodigoDeBarras.de("ABS-01"), CodigoDeBarras.de("ABS-02")]);
      // Por último: no PostgreSQL a violação de unicidade aborta a transação
      const manualDeNovo = await repo.inserirExemplar(Exemplar.cadastrar({ obraId, codigoDeBarras: "ABS-02" }, t0).props).then(
        () => "ok",
        (error: unknown) => error,
      );
      return {
        primeiro: primeiro && { codigoDeBarras: primeiro.codigoDeBarras.valor, situacao: primeiro.situacao, versao: primeiro.versao },
        deNovo,
        manual,
        manualDeNovo: (manualDeNovo as { code?: string }).code,
        gravados: gravados.map((exemplar) => [exemplar.codigoDeBarras.valor, exemplar.situacao]).sort(),
      };
    };

    const expected = {
      primeiro: { codigoDeBarras: "ABS-01", situacao: "disponivel", versao: 1 },
      deNovo: null,
      manual: "ok",
      manualDeNovo: "codigo-de-barras-ja-cadastrado",
      gravados: [
        ["ABS-01", "disponivel"],
        ["ABS-02", "disponivel"],
      ],
    };
    expect(await exercise(new InMemoryCirculacaoRepository())).toEqual(expected);
    expect(
      await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) => exercise(kyselyCirculacaoRepository(trx))),
    ).toEqual(expected);
  });

  test("[1.6] duas chamadas concorrentes emprestarExemplar para o mesmo exemplar: apenas uma vence", async () => {
    const mediator = new Mediator({ db: managed.db });
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const clock = new FixedClock("2026-11-10T10:00:00.000Z");

    const obraId = await semearObra(managed.db, "Concorrência em Bancos", "Martin Kleppmann");

    const deps: CirculacaoDeps = {
      acervo: criarAcervoFacadeEmProcesso(managed.db),
      avisos: criarAvisosFacadeEmProcesso(mediator, { enviar: async () => undefined }),
      secretaria: new InMemorySecretaria(),
      calendario: new CalendarioConformistaClient({ dias_letivos: gerarDiasLetivos(2026, 2027) }),
      clock,
    };

    await mediator.send(criarCadastrarExemplarHandler(deps), { obraId, codigoDeBarras: "CONC-01" }, { principal: bibliotecaria });

    const emprestar = criarEmprestarExemplarHandler(deps);
    const results = await Promise.allSettled([
      mediator.send(emprestar, { matriculaAluno: "2026-0001", codigoDeBarras: "CONC-01" }, { principal: bibliotecaria }),
      mediator.send(emprestar, { matriculaAluno: "2026-0002", codigoDeBarras: "CONC-01" }, { principal: bibliotecaria }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  test("[1.2] [RN-02] duas requisições ao mesmo tempo para o aluno com 2 ativos: a versão do Aluno barra a segunda, que refaz e é recusada", async () => {
    const mediator = new Mediator({ db: managed.db });
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const clock = new FixedClock("2026-11-10T10:00:00.000Z");
    const obraId = await semearObra(managed.db, "Domain-Driven Design", "Eric Evans");

    const deps: CirculacaoDeps = {
      acervo: criarAcervoFacadeEmProcesso(managed.db),
      avisos: criarAvisosFacadeEmProcesso(mediator, { enviar: async () => undefined }),
      secretaria: new InMemorySecretaria(),
      calendario: new CalendarioConformistaClient({ dias_letivos: gerarDiasLetivos(2026, 2027) }),
      clock,
    };
    const cadastrar = criarCadastrarExemplarHandler(deps);
    const emprestar = criarEmprestarExemplarHandler(deps);
    for (const codigoDeBarras of ["AGR-1", "AGR-2", "AGR-3", "AGR-4"]) {
      await mediator.send(cadastrar, { obraId, codigoDeBarras }, { principal: bibliotecaria });
    }
    const exemplarDoTotem = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) =>
      kyselyCirculacaoRepository(trx).buscarExemplarPorCodigoDeBarras(CodigoDeBarras.de("AGR-4")),
    );
    await mediator.send(emprestar, { matriculaAluno: "2026-0001", codigoDeBarras: "AGR-1" }, { principal: bibliotecaria });
    const segundo = await mediator.send(emprestar, { matriculaAluno: "2026-0001", codigoDeBarras: "AGR-2" }, { principal: bibliotecaria });

    // O totem lê o Aluno: 2 ativos
    const lidoPeloTotem = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) =>
      kyselyCirculacaoRepository(trx).carregarAluno(segundo.alunoId),
    );
    expect(lidoPeloTotem?.emprestimosAtivos).toHaveLength(2);

    // O balcão empresta o 3º antes de o totem gravar: a versão do Aluno sobe
    await mediator.send(emprestar, { matriculaAluno: "2026-0001", codigoDeBarras: "AGR-3" }, { principal: bibliotecaria });

    // O totem pede à raiz com o que leu (2 ativos, a raiz aceita) e tenta gravar com a versão lida: recusado
    const peloTotem = lidoPeloTotem!.tomarEmprestado(
      { exemplarId: exemplarDoTotem!.id, obraId, dataEmprestimo: "2026-11-10", dataPrevista: "2026-11-30" },
      clock.nowIso(),
    );
    await expect(
      runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) =>
        kyselyCirculacaoRepository(trx).salvarAluno(peloTotem.aluno, lidoPeloTotem!.props.versao),
      ),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: lidoPeloTotem!.props.versao + 1 });

    // Nada muda: continuam 3 ativos; o totem refaz, a raiz conta 3 e recusa
    const depoisDoConflito = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) =>
      kyselyCirculacaoRepository(trx).carregarAluno(segundo.alunoId),
    );
    expect(depoisDoConflito?.emprestimosAtivos).toHaveLength(3);
    await expect(
      mediator.send(emprestar, { matriculaAluno: "2026-0001", codigoDeBarras: "AGR-4" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "limite-de-emprestimos-atingido" });
  });

  test("[2.2] [7.5] [1.3 spec 004] falha ao gravar multa faz rollback total e preserva afterCommit; tarifa antiga fica imutável", async () => {
    const mensagensEnviadas: MensagemDeEmail[] = [];
    const envioDeEmail = {
      enviar: async (msg: MensagemDeEmail) => {
        mensagensEnviadas.push(msg);
      },
    };
    const mediator = new Mediator({ db: managed.db });
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const bruno = aPrincipal({ role: "aluno", matriculaAluno: "2026-0002" });
    const clock = new FixedClock("2026-11-10T10:00:00.000Z");

    const obraId = await semearObra(managed.db, "Refactoring", "Martin Fowler");

    const baseDeps: CirculacaoDeps = {
      acervo: criarAcervoFacadeEmProcesso(managed.db),
      avisos: criarAvisosFacadeEmProcesso(mediator, envioDeEmail),
      secretaria: new InMemorySecretaria(),
      calendario: new CalendarioConformistaClient({ dias_letivos: gerarDiasLetivos(2026, 2027) }),
      clock,
    };

    await mediator.send(criarCadastrarExemplarHandler(baseDeps), { obraId, codigoDeBarras: "REF-01" }, { principal: bibliotecaria });
    const emprestimo1 = await mediator.send(
      criarEmprestarExemplarHandler(baseDeps),
      { matriculaAluno: "2026-0001", codigoDeBarras: "REF-01" },
      { principal: bibliotecaria },
    );

    // Bruno reserva para forçar também tentativa de agendar afterCommit caso a transação não falhasse
    await mediator.send(criarReservarObraHandler(baseDeps), { obraId }, { principal: bruno });

    // Avança 2 dias após o vencimento
    clock.setNow(`${emprestimo1.dataPrevista}T12:00:00.000Z`);
    clock.advanceDays(2);

    // Repositório que falha exatamente ao tentar inserir a multa (depois do UPDATE do empréstimo para devolvido)
    const failingDeps: CirculacaoDeps = {
      ...baseDeps,
      repositoryFor: (trx) => {
        const inner = kyselyCirculacaoRepository(trx);
        return {
          ...inner,
          inserirMulta: async () => {
            throw new Error("falha simulada ao gravar multa");
          },
          sincronizarAlunoDaSecretaria: (aluno, nowIso) => inner.sincronizarAlunoDaSecretaria(aluno, nowIso),
          buscarAlunoPorId: (id) => inner.buscarAlunoPorId(id),
          buscarAlunoPorMatricula: (matricula) => inner.buscarAlunoPorMatricula(matricula),
          carregarAluno: (alunoId) => inner.carregarAluno(alunoId),
          salvarAluno: (aluno, versaoEsperada) => inner.salvarAluno(aluno, versaoEsperada),
          inserirExemplar: (exemplar) => inner.inserirExemplar(exemplar),
          inserirExemplarSeAusente: (exemplar) => inner.inserirExemplarSeAusente(exemplar),
          buscarExemplarPorId: (id) => inner.buscarExemplarPorId(id),
          buscarExemplaresPorIds: (ids) => inner.buscarExemplaresPorIds(ids),
          buscarExemplarPorCodigoDeBarras: (codigoDeBarras) => inner.buscarExemplarPorCodigoDeBarras(codigoDeBarras),
          buscarExemplaresPorCodigosDeBarras: (codigosDeBarras) => inner.buscarExemplaresPorCodigosDeBarras(codigosDeBarras),
          atualizarExemplarComVersao: (exemplar, versaoEsperada) => inner.atualizarExemplarComVersao(exemplar, versaoEsperada),
          listarExemplares: (filter) => inner.listarExemplares(filter),
          contarPorObra: (obraId) => inner.contarPorObra(obraId),
          buscarEmprestimoPorId: (id) => inner.buscarEmprestimoPorId(id),
          buscarEmprestimoAtivoPorExemplar: (exemplarId) => inner.buscarEmprestimoAtivoPorExemplar(exemplarId),
          atualizarEmprestimoComVersao: (emprestimo, versaoEsperada) => inner.atualizarEmprestimoComVersao(emprestimo, versaoEsperada),
          registrarCancelamentoDeEmprestimo: (cancelamento) => inner.registrarCancelamentoDeEmprestimo(cancelamento),
          listarEmprestimosAtivosPorAluno: (alunoId) => inner.listarEmprestimosAtivosPorAluno(alunoId),
          buscarMultaPorId: (multaId) => inner.buscarMultaPorId(multaId),
          atualizarMultaComVersao: (multa, versaoEsperada) => inner.atualizarMultaComVersao(multa, versaoEsperada),
          listarMultasPorAluno: (alunoId) => inner.listarMultasPorAluno(alunoId),
          inserirReserva: (reserva) => inner.inserirReserva(reserva),
          buscarReservaPorId: (reservaId) => inner.buscarReservaPorId(reservaId),
          atualizarReservaComVersao: (reserva, versaoEsperada) => inner.atualizarReservaComVersao(reserva, versaoEsperada),
          temReservaAtiva: (alunoId, obraId) => inner.temReservaAtiva(alunoId, obraId),
          temReservaAguardandoNaObra: (obraId) => inner.temReservaAguardandoNaObra(obraId),
          buscarProximaReservaDaFila: (obraId) => inner.buscarProximaReservaDaFila(obraId),
          listarReservasAtivasPorAluno: (alunoId) => inner.listarReservasAtivasPorAluno(alunoId),
          listarReservasPorAluno: (alunoId) => inner.listarReservasPorAluno(alunoId),
        };
      },
    };

    await expect(
      mediator.send(criarDevolverExemplarHandler(failingDeps), { codigoDeBarras: "REF-01" }, { principal: bibliotecaria }),
    ).rejects.toThrowError(/falha simulada/);

    // Prova que o empréstimo continua ativo e NENHUM e-mail foi enviado pós-rollback!
    expect(mensagensEnviadas).toHaveLength(0);
    const resumoDuranteRollback = await mediator.send(
      criarConsultarResumoDoAlunoHandler(baseDeps),
      { matricula: "2026-0001" },
      { principal: bibliotecaria },
    );
    expect(resumoDuranteRollback.emprestimosAtivos).toHaveLength(1);
    expect(resumoDuranteRollback.multas).toHaveLength(0);

    // Agora devolve sem falha usando tarifa inicial de 100 centavos/dia -> gera multa de 200 centavos e envia 1 e-mail para Bruno
    const devolucao = await mediator.send(criarDevolverExemplarHandler(baseDeps), { codigoDeBarras: "REF-01" }, { principal: bibliotecaria });
    expect(devolucao.multa?.valorDiarioCentavos).toBe(100);
    expect(devolucao.multa?.valorCentavos).toBe(200);
    expect(devolucao.reservaAtendida?.situacao).toBe("pronta");
    expect(mensagensEnviadas).toHaveLength(1);

    // A bibliotecária muda o valor diário para 250 centavos: a multa anterior de Ana continua 200 centavos
    const atualizarTabelaDeMulta = criarAtualizarTabelaDeMultaHandler(baseDeps);
    await mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 250, versao: 1 }, { principal: bibliotecaria });

    const resumoDaAnaDepoisDaTabela = await mediator.send(
      criarConsultarResumoDoAlunoHandler(baseDeps),
      { matricula: "2026-0001" },
      { principal: bibliotecaria },
    );
    expect(resumoDaAnaDepoisDaTabela.multas[0]?.valorDiarioCentavos).toBe(100);
    expect(resumoDaAnaDepoisDaTabela.multas[0]?.valorCentavos).toBe(200);
    expect(CIRCULACAO_SCOPE.role).toBe("mod_circulacao");
  });

  /** Obra com o único exemplar (`EMP-01`) emprestado a Bruno e Ana na fila; e-mails e Avisos reais. */
  async function umaObraComAnaAguardando() {
    const mensagensEnviadas: MensagemDeEmail[] = [];
    const mediator = new Mediator({ db: managed.db });
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const clock = new FixedClock("2026-12-21T09:00:00.000Z");
    const obraId = await semearObra(managed.db, "Sistemas Distribuídos", "Maarten van Steen");
    const deps: CirculacaoDeps = {
      acervo: criarAcervoFacadeEmProcesso(managed.db),
      avisos: criarAvisosFacadeEmProcesso(mediator, {
        enviar: async (mensagem) => {
          mensagensEnviadas.push(mensagem);
        },
      }),
      secretaria: new InMemorySecretaria(),
      calendario: new CalendarioConformistaClient({ dias_letivos: gerarDiasLetivos(2026, 2027) }),
      clock,
    };
    await mediator.send(criarCadastrarExemplarHandler(deps), { obraId, codigoDeBarras: "EMP-01" }, { principal: bibliotecaria });
    await mediator.send(criarEmprestarExemplarHandler(deps), { matriculaAluno: "2026-0002", codigoDeBarras: "EMP-01" }, { principal: bibliotecaria });
    await mediator.send(criarReservarObraHandler(deps), { obraId, matriculaAluno: "2026-0001" }, { principal: bibliotecaria });
    clock.setNow("2026-12-21T10:00:00.000Z");

    const resumoDaAna = () =>
      mediator.send(criarConsultarResumoDoAlunoHandler(deps), { matricula: "2026-0001" }, { principal: bibliotecaria });
    const auditoriaDaAquisicao = () =>
      runInUnitOfWork(managed.db, { role: "auditoria_reader", searchPath: "auditoria" }, async (trx) => {
        const result = await sql<{ recurso_id: string; alteracoes: Record<string, unknown> }>`
          SELECT recurso_id, alteracoes FROM auditoria.eventos
          WHERE acao = 'exemplar.cadastrado' AND alteracoes->>'origem' = 'aquisicao'
          ORDER BY id
        `.execute(trx);
        return result.rows;
      });
    const evento = (codigosDeBarras: readonly string[]): ExemplaresRecebidosEventV1 => ({
      eventoId: newUuidV7(),
      versaoEsquema: 1,
      ocorridoEm: "2026-12-21T09:59:00.000Z",
      pedidoId: newUuidV7(),
      recebimentoId: newUuidV7(),
      exemplares: codigosDeBarras.map((codigoDeBarras) => ({ obraId, codigoDeBarras })),
    });
    return { mediator, deps, mensagensEnviadas, resumoDaAna, auditoriaDaAquisicao, evento };
  }

  test("[7.3] duas alterações do valor da multa a partir da mesma versão: o SQL grava a primeira e recusa a segunda", async () => {
    // Direto no repositório: pela fatia, o domínio barraria a versão antiga antes de o SQL rodar.
    const alterar = (valorDiarioCentavos: number) =>
      runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, async (trx) =>
        kyselyTabelaDeMultaRepository(trx).atualizarComVersao(
          { id: "padrao", valorDiarioCentavos, versao: 1, atualizadoEm: "2026-11-10T10:00:00.000Z" },
          1,
        ),
      );

    expect(await alterar(250)).toMatchObject({ valorDiarioCentavos: 250, versao: 2 });
    await expect(alterar(300)).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });

    const vigente = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) => kyselyTabelaDeMultaRepository(trx).obterAtual());
    expect(vigente).toMatchObject({ valorDiarioCentavos: 250, versao: 2 });
  });

  test("[4.2] [4.4] [4.5] CirculacaoFacade em processo: buscarCodigosDeBarrasCadastrados lê só o cadastrado e tratarExemplaresRecebidos atende a fila uma vez só", async () => {
    const { mediator, deps, mensagensEnviadas, resumoDaAna, auditoriaDaAquisicao, evento } = await umaObraComAnaAguardando();
    const facade = criarCirculacaoFacadeEmProcesso(mediator, managed.db, deps);

    await expect(facade.buscarCodigosDeBarrasCadastrados([])).resolves.toEqual([]);
    await expect(facade.buscarCodigosDeBarrasCadastrados(["AQ-0002", "EMP-01", "AQ-0001"])).resolves.toEqual(["EMP-01"]);

    const recebido = evento(["AQ-0001", "AQ-0002"]);
    await expect(facade.tratarExemplaresRecebidos(recebido)).resolves.toBeUndefined();

    await expect(facade.buscarCodigosDeBarrasCadastrados(["AQ-0002", "AQ-9999", "AQ-0001"])).resolves.toEqual(["AQ-0002", "AQ-0001"]);
    const resumo = await resumoDaAna();
    expect(resumo.reservas).toMatchObject([{ situacao: "pronta", codigoDeBarrasAtribuido: "AQ-0001", expiraEm: "2026-12-24T10:00:00.000Z" }]);
    expect(mensagensEnviadas).toHaveLength(1);
    expect(mensagensEnviadas[0]).toMatchObject({
      para: "ana@alu.edu.br",
      assunto: "Exemplar novo reservado para você: Sistemas Distribuídos",
      chaveDeIdempotencia: `res-${resumo.reservas[0]!.id}`,
    });
    const auditados = await auditoriaDaAquisicao();
    expect(auditados.map((row) => [row.alteracoes.codigoDeBarras, row.alteracoes.situacao, row.alteracoes.reservaAtendidaId])).toEqual([
      ["AQ-0001", "reservado", resumo.reservas[0]!.id],
      ["AQ-0002", "disponivel", null],
    ]);
    expect(auditados[0]?.alteracoes).toMatchObject({ pedidoId: recebido.pedidoId, recebimentoId: recebido.recebimentoId });

    // [4.4] Reentrega do mesmo evento: nada muda, nenhum e-mail a mais
    await facade.tratarExemplaresRecebidos(recebido);
    expect(await auditoriaDaAquisicao()).toHaveLength(2);
    expect(mensagensEnviadas).toHaveLength(1);

    // [4.5] Fora do contrato v1: validation-error antes de qualquer gravação
    const v2 = { ...evento(["AQ-0003"]), versaoEsquema: 2 } as unknown as ExemplaresRecebidosEventV1;
    await expect(facade.tratarExemplaresRecebidos(v2)).rejects.toMatchObject({ code: "validation-error" });
    await expect(facade.buscarCodigosDeBarrasCadastrados(["AQ-0003"])).resolves.toEqual([]);
  });

  test("[4.6] falha ao gravar o segundo exemplar no PostgreSQL: nenhum dos dois fica, a reserva não muda e ninguém é avisado; a reentrega cadastra os dois", async () => {
    const { mediator, deps, mensagensEnviadas, resumoDaAna, auditoriaDaAquisicao, evento } = await umaObraComAnaAguardando();

    class FalhaNoSegundoExemplarRepository extends KyselyCirculacaoRepository {
      override async inserirExemplarSeAusente(exemplar: ExemplarProps): Promise<ExemplarProps | null> {
        if (exemplar.codigoDeBarras.valor === "AQ-0602") throw new Error("falha simulada ao gravar o segundo exemplar");
        return super.inserirExemplarSeAusente(exemplar);
      }
    }
    const failing = criarCirculacaoFacadeEmProcesso(mediator, managed.db, {
      ...deps,
      repositoryFor: (trx) => new FalhaNoSegundoExemplarRepository(trx),
    });
    const facade = criarCirculacaoFacadeEmProcesso(mediator, managed.db, deps);
    const recebido = evento(["AQ-0601", "AQ-0602"]);

    await expect(failing.tratarExemplaresRecebidos(recebido)).rejects.toThrowError(/falha simulada/);

    await expect(facade.buscarCodigosDeBarrasCadastrados(["AQ-0601", "AQ-0602"])).resolves.toEqual([]);
    expect((await resumoDaAna()).reservas).toMatchObject([{ situacao: "aguardando", codigoDeBarrasAtribuido: null }]);
    expect(await auditoriaDaAquisicao()).toEqual([]);
    expect(mensagensEnviadas).toEqual([]);

    await facade.tratarExemplaresRecebidos(recebido);
    await expect(facade.buscarCodigosDeBarrasCadastrados(["AQ-0601", "AQ-0602"])).resolves.toEqual(["AQ-0601", "AQ-0602"]);
    expect((await resumoDaAna()).reservas).toMatchObject([{ situacao: "pronta", codigoDeBarrasAtribuido: "AQ-0601" }]);
    expect(mensagensEnviadas).toHaveLength(1);
  });

  test("[6.1] [6.2] [6.3] cancelar no PostgreSQL: o empréstimo fica com situação cancelado, o cancelamento guarda quem, quando e por quê, a reserva da Ana é atendida e o e-mail sai depois do COMMIT", async () => {
    const { mediator, deps, mensagensEnviadas, resumoDaAna } = await umaObraComAnaAguardando();
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const [ativo] = (
      await mediator.send(criarConsultarResumoDoAlunoHandler(deps), { matricula: "2026-0002" }, { principal: bibliotecaria })
    ).emprestimosAtivos;

    const resultado = await mediator.send(
      criarCancelarEmprestimoHandler(deps),
      { emprestimoId: ativo!.id, motivo: "Lido o código do livro errado.", versao: ativo!.versao },
      { principal: bibliotecaria },
    );
    expect(resultado.exemplar.situacao).toBe("reservado");
    expect(mensagensEnviadas).toHaveLength(1);
    expect((await resumoDaAna()).reservas[0]?.situacao).toBe("pronta");

    const gravado = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, async (trx) => {
      const linhas = await sql<Record<string, unknown>>`
        SELECT e.situacao, e.data_devolucao, c.motivo, c.cancelado_por, c.cancelado_em
        FROM circulacao.emprestimos e JOIN circulacao.cancelamentos_de_emprestimo c ON c.emprestimo_id = e.id
        WHERE e.id = ${ativo!.id}::uuid
      `.execute(trx);
      return linhas.rows;
    });
    expect(gravado).toEqual([
      {
        situacao: "cancelado",
        data_devolucao: null,
        motivo: "Lido o código do livro errado.",
        cancelado_por: bibliotecaria.userId,
        cancelado_em: new Date("2026-12-21T10:00:00.000Z"),
      },
    ]);
  });

  test("[8.2] [8.3] cancelar reserva no PostgreSQL: o exemplar passa à próxima da fila, com aviso depois do COMMIT, e sem fila volta a disponível", async () => {
    const { mediator, deps, mensagensEnviadas, resumoDaAna } = await umaObraComAnaAguardando();
    const principal = aPrincipal({ role: "bibliotecaria" });
    const [daAna] = (await resumoDaAna()).reservas;
    const doBruno = await (async () => {
      await mediator.send(criarDevolverExemplarHandler(deps), { codigoDeBarras: "EMP-01" }, { principal });
      return mediator.send(criarReservarObraHandler(deps), { obraId: daAna!.obraId, matriculaAluno: "2026-0002" }, { principal });
    })();
    mensagensEnviadas.length = 0;
    const cancelar = (reservaId: string, versao: number) =>
      mediator.send(criarCancelarReservaHandler(deps), { reservaId, versao }, { principal });

    // Se a transação não fecha, ninguém é avisado e a fila fica como estava.
    const falha = new Error("falha ao gravar o exemplar");
    const comFalha: CirculacaoDeps = {
      ...deps,
      repositoryFor: (trx) => {
        const repo = kyselyCirculacaoRepository(trx);
        repo.atualizarExemplarComVersao = async () => {
          throw falha;
        };
        return repo;
      },
    };
    await expect(
      mediator.send(criarCancelarReservaHandler(comFalha), { reservaId: daAna!.id, versao: 2 }, { principal }),
    ).rejects.toThrow(falha);
    expect(mensagensEnviadas).toHaveLength(0);
    expect((await resumoDaAna()).reservas[0]).toMatchObject({ situacao: "pronta", versao: 2 });

    const primeira = await cancelar(daAna!.id, 2);
    expect(primeira).toMatchObject({
      reservaCancelada: { situacao: "cancelada", versao: 3 },
      exemplar: { codigoDeBarras: "EMP-01", situacao: "reservado" },
      reservaPromovida: { id: doBruno.id, situacao: "pronta", expiraEm: "2026-12-24T10:00:00.000Z" },
    });
    expect(mensagensEnviadas.map((mensagem) => mensagem.para)).toEqual(["bruno@alu.edu.br"]);

    const segunda = await cancelar(doBruno.id, 2);
    expect(segunda).toMatchObject({ exemplar: { situacao: "disponivel" }, reservaPromovida: null });
    expect(mensagensEnviadas).toHaveLength(1);
  });

  test("a fila de uma obra fica presa só até o fim da transação", async () => {
    const travas = (trx: Parameters<typeof kyselyCirculacaoRepository>[0]) =>
      sql<{ total: number }>`SELECT COUNT(*)::int AS total FROM pg_locks WHERE locktype = 'advisory'`
        .execute(trx)
        .then((linhas) => linhas.rows[0]?.total);
    await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, async (trx) => {
      const repo = kyselyCirculacaoRepository(trx);
      const [obra, outraObra] = [newUuidV7(), newUuidV7()];
      await repo.bloquearFilaDaObra(obra);
      await repo.bloquearFilaDaObra(obra);
      expect(await travas(trx)).toBe(1);
      await repo.bloquearFilaDaObra(outraObra);
      expect(await travas(trx)).toBe(2);
    });
    expect(await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, travas)).toBe(0);
  });

  test("[6.2] o cancelamento só se acrescenta: a aplicação não altera, não apaga e não grava um segundo para o mesmo empréstimo", async () => {
    const { mediator, deps } = await umaObraComAnaAguardando();
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const [ativo] = (
      await mediator.send(criarConsultarResumoDoAlunoHandler(deps), { matricula: "2026-0002" }, { principal: bibliotecaria })
    ).emprestimosAtivos;
    const cancelar = () =>
      mediator.send(
        criarCancelarEmprestimoHandler(deps),
        { emprestimoId: ativo!.id, motivo: "Matrícula errada.", versao: ativo!.versao },
        { principal: bibliotecaria },
      );

    // Dois cliques: o segundo encontra o empréstimo já cancelado.
    const respostas = await Promise.allSettled([cancelar(), cancelar()]);
    expect(respostas.filter((resposta) => resposta.status === "fulfilled")).toHaveLength(1);
    expect(respostas.find((resposta) => resposta.status === "rejected")).toMatchObject({ reason: { code: "sem-emprestimo-ativo" } });

    const naCirculacao = (comando: ReturnType<typeof sql>) =>
      runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, async (trx) => comando.execute(trx));
    await expect(naCirculacao(sql`UPDATE circulacao.cancelamentos_de_emprestimo SET motivo = 'outro'`)).rejects.toThrowError(/permission denied/);
    await expect(naCirculacao(sql`DELETE FROM circulacao.cancelamentos_de_emprestimo`)).rejects.toThrowError(/permission denied/);
    await expect(
      naCirculacao(sql`
        INSERT INTO circulacao.cancelamentos_de_emprestimo (emprestimo_id, motivo, cancelado_por, cancelado_em)
        VALUES (${ativo!.id}::uuid, 'de novo', ${bibliotecaria.userId}::uuid, now())
      `),
    ).rejects.toThrowError(/duplicate key/);
  });

  test("[6.9] devolver e cancelar ao mesmo tempo: a versão do empréstimo barra quem grava por último", async () => {
    const { mediator, deps } = await umaObraComAnaAguardando();
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const [ativo] = (
      await mediator.send(criarConsultarResumoDoAlunoHandler(deps), { matricula: "2026-0002" }, { principal: bibliotecaria })
    ).emprestimosAtivos;

    // Um balcão lê o empréstimo para devolver, e o outro o cancela antes de o primeiro gravar
    const lido = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) => kyselyCirculacaoRepository(trx).buscarEmprestimoPorId(ativo!.id));
    await mediator.send(
      criarCancelarEmprestimoHandler(deps),
      { emprestimoId: ativo!.id, motivo: "Matrícula errada.", versao: ativo!.versao },
      { principal: bibliotecaria },
    );

    await expect(
      runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) =>
        kyselyCirculacaoRepository(trx).atualizarEmprestimoComVersao(
          { ...lido!, situacao: "devolvido", dataDevolucao: "2026-12-21", versao: lido!.versao + 1 },
          lido!.versao,
        ),
      ),
    ).rejects.toMatchObject({ code: "version-conflict" });
    const depois = await runInUnitOfWork(managed.db, CIRCULACAO_SCOPE, (trx) => kyselyCirculacaoRepository(trx).buscarEmprestimoPorId(ativo!.id));
    expect(depois).toMatchObject({ situacao: "cancelado", dataDevolucao: null });
  });
});
