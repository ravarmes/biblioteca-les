import {
  type AvisoDto,
  type ExemplarDevolvidoEventV1,
  type ExemplaresRecebidosEventV1,
  type ExemplarNovoReservadoEventV1,
  ExemplarNovoReservadoEventV1Schema,
  type ResumoInternoDaObra,
} from "@biblioteca/contract";
import { Mediator, newUuidV7 } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator, InMemoryAuditRecorder } from "@biblioteca/core/testing";
import type { Kysely } from "kysely";
import { describe, expect, test } from "vitest";
import { Exemplar } from "../dominio/exemplar.ts";
import { FixedClock } from "../dominio/objetos-de-valor.ts";
import { CalendarioConformistaClient } from "../infraestrutura/calendario-client.ts";
import { InMemoryCirculacaoRepository } from "../infraestrutura/in-memory-circulacao-repo.ts";
import { InMemoryTabelaDeMultaRepository } from "../infraestrutura/tabela-de-multa-repository.ts";
import { InMemorySecretaria } from "../infraestrutura/tradutor-da-secretaria.ts";
import { criarAtualizarTabelaDeMultaHandler } from "./atualizar-tabela-de-multa/handler.ts";
import { criarCadastrarExemplarHandler } from "./cadastrar-exemplar/handler.ts";
import { criarCadastrarExemplaresRecebidosHandler } from "./cadastrar-exemplares-recebidos/handler.ts";
import { criarCancelarEmprestimoHandler } from "./cancelar-emprestimo/handler.ts";
import type { CirculacaoDeps } from "./compartilhado.ts";
import { criarConsultarDisponibilidadeDaObraHandler } from "./consultar-disponibilidade-da-obra/handler.ts";
import { criarConsultarResumoDoAlunoHandler } from "./consultar-resumo-do-aluno/handler.ts";
import { criarConsultarTabelaDeMultaHandler } from "./consultar-tabela-de-multa/handler.ts";
import { criarDarBaixaEmExemplarHandler } from "./dar-baixa-em-exemplar/handler.ts";
import { criarDevolverExemplarHandler } from "./devolver-exemplar/handler.ts";
import { criarEmprestarExemplarHandler } from "./emprestar-exemplar/handler.ts";
import { criarExpirarReservaHandler } from "./expirar-reserva/handler.ts";
import { criarListarExemplaresHandler } from "./listar-exemplares/handler.ts";
import { criarQuitarMultaHandler } from "./quitar-multa/handler.ts";
import { criarRenovarEmprestimoHandler } from "./renovar-emprestimo/handler.ts";
import { criarReservarObraHandler } from "./reservar-obra/handler.ts";
import { criarRetirarExemplarReservadoHandler } from "./retirar-exemplar-reservado/handler.ts";

/** O despacho que a AvisosFacade falsa devolve: a Circulação não usa a resposta, só entrega o evento. */
function umAvisoEnviadoPara(evento: ExemplarNovoReservadoEventV1): AvisoDto {
  const reserva = evento.reservaAtendida;
  return {
    id: newUuidV7(),
    eventoId: evento.eventoId,
    reservaId: reserva.reservaId,
    obraId: evento.obraId,
    tituloObra: evento.tituloObra,
    alunoId: reserva.alunoId,
    matriculaAluno: reserva.matriculaAluno,
    emailDestinatario: reserva.emailDestinatario,
    chaveDeIdempotencia: `res-${reserva.reservaId}`,
    assunto: "Exemplar novo reservado",
    corpo: "Aviso falso dos testes da Circulação.",
    situacao: "enviado",
    criadoEm: evento.ocorridoEm,
  };
}

function buildTestHarness(initialNow = "2026-11-10T10:00:00.000Z") {
  const repo = new InMemoryCirculacaoRepository();
  const clock = new FixedClock(initialNow);
  const obras = new Map<string, ResumoInternoDaObra>();
  const eventosEntregues: ExemplarDevolvidoEventV1[] = [];
  const eventosDeExemplarNovoEntregues: ExemplarNovoReservadoEventV1[] = [];
  const tabelaDeMulta = new InMemoryTabelaDeMultaRepository();

  const obra1: ResumoInternoDaObra = {
    id: newUuidV7(),
    titulo: "Domain-Driven Design",
    autores: ["Eric Evans"],
    assunto: "Arquitetura de Software",
    isbn: "9780321125217",
  };
  const obra2: ResumoInternoDaObra = {
    id: newUuidV7(),
    titulo: "Clean Architecture",
    autores: ["Robert C. Martin"],
    assunto: "Engenharia de Software",
    isbn: null,
  };
  obras.set(obra1.id, obra1);
  obras.set(obra2.id, obra2);

  // Dias letivos suficientes de nov/2026 a jan/2027 (pula sábados/domingos)
  const diasLetivos: string[] = [];
  const start = Date.UTC(2026, 10, 2);
  for (let i = 0; i < 90; i++) {
    const d = new Date(start + i * 86_400_000);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) diasLetivos.push(d.toISOString().slice(0, 10));
  }

  const deps: CirculacaoDeps = {
    acervo: {
      buscarObra: async (id) => obras.get(id) ?? null,
      buscarObrasPorIds: async (ids) => {
        const encontradas = new Map<string, ResumoInternoDaObra>();
        for (const id of ids) {
          const encontrado = obras.get(id);
          if (encontrado) encontradas.set(id, encontrado);
        }
        return encontradas;
      },
    },
    avisos: {
      tratarExemplarDevolvido: async (evento) => {
        eventosEntregues.push(evento);
        return null;
      },
      tratarExemplarNovoReservado: async (evento) => {
        eventosDeExemplarNovoEntregues.push(evento);
        return umAvisoEnviadoPara(evento);
      },
    },
    secretaria: new InMemorySecretaria(),
    calendario: new CalendarioConformistaClient({ dias_letivos: diasLetivos }),
    clock,
    repositoryFor: () => repo,
    tabelaDeMultaRepositoryFor: () => tabelaDeMulta,
  };

  const { mediator, audit } = createInMemoryMediator();
  return {
    deps,
    mediator,
    audit,
    repo,
    clock,
    obras,
    obra1,
    obra2,
    eventosEntregues,
    eventosDeExemplarNovoEntregues,
  };
}

describe("Fatias verticais do módulo Circulação (spec 003)", () => {
  test("[1.1]-[1.5] [5.1] [5.2] cadastra exemplares, empresta 3, bloqueia 4º/trancado/indisponível e dá baixa", async () => {
    const { deps, mediator, audit, obras, obra1, obra2 } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const aluno = aPrincipal({ role: "aluno" });

    const cadastrarExemplar = criarCadastrarExemplarHandler(deps);
    const darBaixaEmExemplar = criarDarBaixaEmExemplarHandler(deps);
    const listarExemplares = criarListarExemplaresHandler(deps);
    const emprestarExemplar = criarEmprestarExemplarHandler(deps);

    expect(cadastrarExemplar.name).toBe("circulacao.cadastrar-exemplar");
    expect(darBaixaEmExemplar.name).toBe("circulacao.dar-baixa-em-exemplar");
    expect(listarExemplares.name).toBe("circulacao.listar-exemplares");
    expect(listarExemplares.readOnly).toBe(true);
    expect(emprestarExemplar.name).toBe("circulacao.emprestar-exemplar");

    // Obra e exemplar inexistentes falham com not-found e detalhe claro
    await expect(
      mediator.send(cadastrarExemplar, { obraId: newUuidV7(), codigoDeBarras: "EX-999" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Obra não encontrada no catálogo para vincular exemplar." });

    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-404" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Exemplar com código de barras 'EX-404' não encontrado." });

    await expect(
      mediator.send(darBaixaEmExemplar, { exemplarId: newUuidV7(), versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Exemplar não encontrado." });

    // Obra sem fila de reserva: o exemplar nasce disponível (com fila, nasce reservado: spec 006 [9.1])
    const exemplar1 = await mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "ex-01" }, { principal: bibliotecaria });
    expect(exemplar1.situacao).toBe("disponivel");
    expect(audit.events.at(-1)).toEqual(
      expect.objectContaining({
        action: "exemplar.cadastrado",
        resourceType: "exemplar",
        resourceId: exemplar1.id,
        changes: { obraId: obra1.id, codigoDeBarras: "EX-01", situacao: "disponivel", reservaAtendidaId: null },
      }),
    );

    const exemplar2 = await mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-02" }, { principal: bibliotecaria });
    const exemplar3 = await mediator.send(cadastrarExemplar, { obraId: obra2.id, codigoDeBarras: "EX-03" }, { principal: bibliotecaria });
    const exemplar4 = await mediator.send(cadastrarExemplar, { obraId: obra2.id, codigoDeBarras: "EX-04" }, { principal: bibliotecaria });
    const exemplar5 = await mediator.send(cadastrarExemplar, { obraId: obra2.id, codigoDeBarras: "EX-05" }, { principal: bibliotecaria });

    expect(exemplar1.codigoDeBarras).toBe("EX-01");
    await expect(
      mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-01" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "codigo-de-barras-ja-cadastrado" });

    const listados = await mediator.send(listarExemplares, { obraId: obra1.id, limit: 20 }, { principal: aluno });
    expect(listados.items).toHaveLength(2);
    expect(listados.items[0]?.tituloObra).toBe("Domain-Driven Design");

    // Aluno não pode emprestar no balcão
    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-01" }, { principal: aluno }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Matrícula trancada na Secretaria bloqueia sem gravar aluno local
    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0003", codigoDeBarras: "EX-01" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "matricula-inativa" });

    // Aluno ativo empresta 3 exemplares -> vencimento em 14 dias letivos (2026-11-30)
    const emprestimo1 = await mediator.send(
      emprestarExemplar,
      { matriculaAluno: "2026-0001", codigoDeBarras: "EX-01" },
      { principal: bibliotecaria },
    );
    expect(emprestimo1.situacao).toBe("ativo");
    expect(emprestimo1.dataPrevista).toBe("2026-11-30");
    expect(emprestimo1.tituloObra).toBe("Domain-Driven Design");
    expect(emprestimo1.obraId).toBe(obra1.id); // vem do exemplar: o empréstimo não guarda a obra (ADR-0037)
    expect(audit.events.at(-1)).toMatchObject({
      action: "emprestimo.criado",
      resourceType: "emprestimo",
      resourceId: emprestimo1.id,
      changes: { codigoDeBarras: "EX-01", matriculaAluno: "2026-0001", dataPrevista: "2026-11-30" },
    });

    // Tentar emprestar o mesmo exemplar já emprestado -> situacao-do-exemplar-invalida
    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0002", codigoDeBarras: "EX-01" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "situacao-do-exemplar-invalida" });

    // Não pode dar baixa em exemplar emprestado
    await expect(mediator.send(darBaixaEmExemplar, { exemplarId: exemplar1.id, versao: 2 }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "situacao-do-exemplar-invalida",
    });

    // Dá baixa definitiva em EX-05 disponível, registra auditoria e bloqueia empréstimo dele
    const baixado = await mediator.send(darBaixaEmExemplar, { exemplarId: exemplar5.id, versao: 1 }, { principal: bibliotecaria });
    expect(baixado.situacao).toBe("baixado");
    expect(audit.events.at(-1)).toMatchObject({
      action: "exemplar.baixado",
      resourceType: "exemplar",
      resourceId: exemplar5.id,
      changes: { codigoDeBarras: "EX-05", situacao: { antes: "disponivel", depois: "baixado" } },
    });
    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0002", codigoDeBarras: "EX-05" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "situacao-do-exemplar-invalida" });

    // Completa 3 empréstimos para Ana e bloqueia o 4º
    await mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-02" }, { principal: bibliotecaria });
    await mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-03" }, { principal: bibliotecaria });
    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-04" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "limite-de-emprestimos-atingido" });
    expect(exemplar4.situacao).toBe("disponivel");

    // Paginação de listarExemplares e fallback quando a obra foi removida do catálogo em cache
    const page1 = await mediator.send(listarExemplares, { situacao: "emprestado", limit: 2 }, { principal: bibliotecaria });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();

    obras.delete(obra1.id);
    const listadosSemObra = await mediator.send(listarExemplares, { obraId: obra1.id, limit: 20 }, { principal: aluno });
    expect(listadosSemObra.items.every((exemplar) => exemplar.tituloObra === "Obra não identificada")).toBe(true);
  });

  test("[2.1]-[2.4] [5.3] [5.4] [7.5] devolução no prazo/atraso, resumo completo do aluno, fallback de obra ausente e quitação", async () => {
    const { deps, mediator, audit, clock, obras, obra1 } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const principalDaAna = aPrincipal({ role: "aluno", matriculaAluno: "2026-0001" });
    const principalSemMatricula = aPrincipal({ role: "aluno", matriculaAluno: null });

    const cadastrarExemplar = criarCadastrarExemplarHandler(deps);
    const emprestarExemplar = criarEmprestarExemplarHandler(deps);
    const devolverExemplar = criarDevolverExemplarHandler(deps);
    const quitarMulta = criarQuitarMultaHandler(deps);
    const consultarResumo = criarConsultarResumoDoAlunoHandler(deps);
    expect(devolverExemplar.name).toBe("circulacao.devolver-exemplar");
    expect(quitarMulta.name).toBe("circulacao.quitar-multa");
    expect(consultarResumo.name).toBe("circulacao.consultar-resumo-do-aluno");

    // Aluno ainda não cadastrado localmente, mas existente na Secretaria -> cria via upsert e retorna resumo vazio
    const primeiroResumo = await mediator.send(
      consultarResumo,
      { matricula: "2026-0002" },
      { principal: bibliotecaria },
    );
    expect(primeiroResumo).toMatchObject({
      matricula: "2026-0002",
      nome: "Bruno Costa Oliveira",
      email: "bruno@alu.edu.br",
      quantidadeEmprestimosAtivos: 0,
      limiteEmprestimos: 3,
      emprestimosAtivos: [],
      reservas: [],
      multas: [],
    });

    // Aluno inexistente tanto localmente quanto na Secretaria -> not-found
    await expect(
      mediator.send(consultarResumo, { matricula: "9999-9999" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Aluno com matrícula '9999-9999' não encontrado." });

    // Aluno sem matriculaAluno no principal -> forbidden
    await expect(
      mediator.send(consultarResumo, { matricula: "2026-0001" }, { principal: principalSemMatricula }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Devolver codigoDeBarras inexistente / pagar multa inexistente -> not-found
    await expect(mediator.send(devolverExemplar, { codigoDeBarras: "EX-404" }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "not-found",
      detail: "Exemplar com código de barras 'EX-404' não encontrado.",
    });
    await expect(
      mediator.send(quitarMulta, { multaId: newUuidV7(), versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Multa não encontrada." });

    await mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-10" }, { principal: bibliotecaria });
    await mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-11" }, { principal: bibliotecaria });

    // Tentar devolver exemplar disponível -> sem-emprestimo-ativo
    await expect(mediator.send(devolverExemplar, { codigoDeBarras: "EX-10" }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "sem-emprestimo-ativo",
    });

    await mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-10" }, { principal: bibliotecaria });
    await mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-11" }, { principal: bibliotecaria });

    // Resumo antes da devolução lista os 2 empréstimos com código de barras e título da obra
    const resumoIntermediarioDaAna = await mediator.send(
      consultarResumo,
      { matricula: " 2026-0001 " },
      { principal: principalDaAna },
    );
    expect(resumoIntermediarioDaAna.quantidadeEmprestimosAtivos).toBe(2);
    expect(resumoIntermediarioDaAna.emprestimosAtivos[0]?.codigoDeBarras).toBeTruthy();
    expect(resumoIntermediarioDaAna.emprestimosAtivos[0]?.tituloObra).toBe("Domain-Driven Design");
    expect(resumoIntermediarioDaAna.emprestimosAtivos.map((emprestimo) => emprestimo.obraId)).toEqual([obra1.id, obra1.id]);

    // Devolve EX-10 no prazo -> sem multa, volta para disponível e registra valorMultaCentavos/reservaAtendidaId nulos na auditoria
    clock.setNow("2026-11-20T14:00:00.000Z");
    const devolucaoOk = await mediator.send(devolverExemplar, { codigoDeBarras: "EX-10" }, { principal: bibliotecaria });
    expect(devolucaoOk.multa).toBeNull();
    expect(devolucaoOk.reservaAtendida).toBeNull();
    expect(devolucaoOk.exemplar.situacao).toBe("disponivel");
    expect(devolucaoOk.emprestimo.situacao).toBe("devolvido");
    expect(devolucaoOk.emprestimo.tituloObra).toBe("Domain-Driven Design");
    expect(audit.events.at(-1)).toMatchObject({
      action: "exemplar.devolvido",
      resourceType: "exemplar",
      resourceId: devolucaoOk.exemplar.id,
      changes: {
        codigoDeBarras: "EX-10",
        emprestimoId: devolucaoOk.emprestimo.id,
        situacaoExemplar: "disponivel",
        valorMultaCentavos: null,
        reservaAtendidaId: null,
      },
    });

    // A bibliotecária muda o valor para 250 centavos/dia; devolve EX-11 3 dias após 2026-11-30 (= 2026-12-03)
    await mediator.send(criarAtualizarTabelaDeMultaHandler(deps), { valorDiarioCentavos: 250, versao: 1 }, { principal: bibliotecaria });
    clock.setNow("2026-12-03T15:00:00.000Z");
    const devolucaoAtrasada = await mediator.send(devolverExemplar, { codigoDeBarras: "EX-11" }, { principal: bibliotecaria });
    expect(devolucaoAtrasada.multa).not.toBeNull();
    expect(devolucaoAtrasada.multa?.diasDeAtraso).toBe(3);
    expect(devolucaoAtrasada.multa?.valorDiarioCentavos).toBe(250);
    expect(devolucaoAtrasada.multa?.valorCentavos).toBe(750);
    expect(audit.events.at(-1)).toMatchObject({
      action: "exemplar.devolvido",
      changes: { valorMultaCentavos: 750, reservaAtendidaId: null },
    });

    // Aluno bloqueado por multa pendente: a recusa diz quanto ele deve (RN-01)
    await expect(
      mediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-10" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "multa-pendente", detail: expect.stringContaining("R$ 7,50") });

    // Outro aluno tentando consultar resumo de Ana -> forbidden
    const principalDoBruno = aPrincipal({ role: "aluno", matriculaAluno: "2026-0002" });
    await expect(
      mediator.send(consultarResumo, { matricula: "2026-0001" }, { principal: principalDoBruno }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Ana consulta próprio resumo e vê a multa
    const resumoAntes = await mediator.send(consultarResumo, { matricula: "2026-0001" }, { principal: principalDaAna });
    expect(resumoAntes.multas).toHaveLength(1);
    expect(resumoAntes.multas[0]?.situacao).toBe("pendente");

    // Bibliotecária quita a multa com auditoria completa e Ana volta a poder emprestar
    const quitada = await mediator.send(quitarMulta, { multaId: devolucaoAtrasada.multa!.id, versao: 1 }, { principal: bibliotecaria });
    expect(quitada.situacao).toBe("quitada");
    expect(audit.events.at(-1)).toMatchObject({
      action: "multa.quitada",
      resourceType: "multa",
      resourceId: quitada.id,
      changes: { valorCentavos: 750, situacao: { antes: "pendente", depois: "quitada" } },
    });

    const emprestimoNovo = await mediator.send(
      emprestarExemplar,
      { matriculaAluno: "2026-0001", codigoDeBarras: "EX-10" },
      { principal: bibliotecaria },
    );
    expect(emprestimoNovo.situacao).toBe("ativo");

    // Com obra removida do catálogo, fallback 'Obra não identificada' aparece em resumo e devolverExemplar
    obras.delete(obra1.id);
    const resumoAlternativo = await mediator.send(consultarResumo, { matricula: "2026-0001" }, { principal: principalDaAna });
    expect(resumoAlternativo.emprestimosAtivos[0]?.tituloObra).toBe("Obra não identificada");
    const devolucaoAlternativa = await mediator.send(devolverExemplar, { codigoDeBarras: "EX-10" }, { principal: bibliotecaria });
    expect(devolucaoAlternativa.exemplar.tituloObra).toBe("Obra não identificada");
  });

  test("[3.1]-[3.4] [4.1]-[4.4] fila FIFO de reserva, expiração com e sem próximo da fila, renovação e disponibilidade", async () => {
    const { deps, mediator, audit, clock, obras, obra1, obra2, eventosEntregues } = buildTestHarness(
      "2026-11-10T10:00:00.000Z",
    );
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const ana = aPrincipal({ role: "aluno", matriculaAluno: "2026-0001" });
    const bruno = aPrincipal({ role: "aluno", matriculaAluno: "2026-0002" });
    const alunoSemMatricula = aPrincipal({ role: "aluno", matriculaAluno: null });

    // Adiciona um terceiro aluno ativo na Secretaria para testar empréstimo com fila de 2 reservantes
    const secretaria = deps.secretaria as InMemorySecretaria;
    secretaria.definirRegistroBruto({
      ra: "2026-0004",
      nome_civil: "Diego Ferreira",
      sit_matricula: "MATRICULADO",
      cod_curso: "CC-01",
      email_institucional: "diego@alu.edu.br",
    });

    const cadastrarExemplar = criarCadastrarExemplarHandler(deps);
    const darBaixaEmExemplar = criarDarBaixaEmExemplarHandler(deps);
    const disponibilidade = criarConsultarDisponibilidadeDaObraHandler(deps);
    const emprestarExemplar = criarEmprestarExemplarHandler(deps);
    const renovarEmprestimo = criarRenovarEmprestimoHandler(deps);
    const reservarObra = criarReservarObraHandler(deps);
    const devolverExemplar = criarDevolverExemplarHandler(deps);
    const retirarExemplarReservado = criarRetirarExemplarReservadoHandler(deps);
    const expirarReserva = criarExpirarReservaHandler(deps);
    const consultarResumo = criarConsultarResumoDoAlunoHandler(deps);

    expect(disponibilidade.name).toBe("circulacao.consultar-disponibilidade-da-obra");
    expect(disponibilidade.readOnly).toBe(true);
    expect(renovarEmprestimo.name).toBe("circulacao.renovar-emprestimo");
    expect(reservarObra.name).toBe("circulacao.reservar-obra");
    expect(retirarExemplarReservado.name).toBe("circulacao.retirar-exemplar-reservado");
    expect(expirarReserva.name).toBe("circulacao.expirar-reserva");

    // Erros 404 iniciais em disponibilidade, reservarObra, renovarEmprestimo, retirarExemplarReservado, expirarReserva
    await expect(mediator.send(disponibilidade, { obraId: newUuidV7() }, { principal: ana })).rejects.toMatchObject({
      code: "not-found",
      detail: "Obra não encontrada no catálogo.",
    });
    await expect(mediator.send(reservarObra, { obraId: newUuidV7() }, { principal: ana })).rejects.toMatchObject({
      code: "not-found",
      detail: "Obra não encontrada no catálogo.",
    });
    // Aluno que pede renovarEmprestimo de um empréstimo inexistente recebe 404 (não 403 mascarado)
    await expect(
      mediator.send(renovarEmprestimo, { emprestimoId: newUuidV7(), versao: 1 }, { principal: ana }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Empréstimo não encontrado." });
    await expect(
      mediator.send(retirarExemplarReservado, { reservaId: newUuidV7(), versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });
    await expect(
      mediator.send(expirarReserva, { reservaId: newUuidV7(), versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });

    // Obra sem nenhum exemplar circulante -> podeReservar false e reservarObra rejeita situacao-do-exemplar-invalida
    const semExemplares = await mediator.send(disponibilidade, { obraId: obra1.id }, { principal: ana });
    expect(semExemplares.totalExemplares).toBe(0);
    expect(semExemplares.podeReservar).toBe(false);
    await expect(mediator.send(reservarObra, { obraId: obra1.id }, { principal: ana })).rejects.toMatchObject({
      code: "situacao-do-exemplar-invalida",
      detail: "Esta obra não possui exemplares circulantes ativos para reserva.",
    });

    // Bibliotecária omitindo matrícula falha em validation-error; aluno sem matrícula ou matrícula de outro falha com forbidden
    await expect(mediator.send(reservarObra, { obraId: obra1.id }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "validation-error",
      detail: "Informe a matrícula do aluno para registrar a reserva.",
    });
    await expect(mediator.send(reservarObra, { obraId: obra1.id }, { principal: alunoSemMatricula })).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      mediator.send(reservarObra, { obraId: obra1.id, matriculaAluno: "2026-0002" }, { principal: ana }),
    ).rejects.toMatchObject({ code: "forbidden" });

    await mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-20" }, { principal: bibliotecaria });
    const exemplarBaixado = await mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-20B" }, { principal: bibliotecaria });
    await mediator.send(darBaixaEmExemplar, { exemplarId: exemplarBaixado.id, versao: 1 }, { principal: bibliotecaria });
    const exemplarReservado = await mediator.send(
      cadastrarExemplar,
      { obraId: obra1.id, codigoDeBarras: "EX-21" },
      { principal: bibliotecaria },
    );

    // Enquanto disponível, reservar falha com exemplar-disponivel-para-emprestimo
    await expect(mediator.send(reservarObra, { obraId: obra1.id }, { principal: ana })).rejects.toMatchObject({
      code: "exemplar-disponivel-para-emprestimo",
      detail: "Há exemplares disponíveis no acervo; faça o empréstimo direto no balcão.",
    });

    // Diego e Bruno emprestam os 2 exemplares ativos (EX-20B está baixado)
    const emprestimo = await mediator.send(
      emprestarExemplar,
      { matriculaAluno: "2026-0004", codigoDeBarras: "EX-20" },
      { principal: bibliotecaria },
    );
    await mediator.send(emprestarExemplar, { matriculaAluno: "2026-0002", codigoDeBarras: "EX-21" }, { principal: bibliotecaria });

    // Total inclui exemplaresBaixados (= 3), mas podeReservar usa (total - baixado = 2 > 0) e disponível === 0
    const comExemplares = await mediator.send(disponibilidade, { obraId: obra1.id }, { principal: ana });
    expect(comExemplares).toEqual({
      obraId: obra1.id,
      totalExemplares: 3,
      exemplaresDisponiveis: 0,
      exemplaresEmprestados: 2,
      exemplaresReservados: 0,
      exemplaresBaixados: 1,
      reservasAguardando: 0,
      podeReservar: true,
    });

    // Ana sem matrícula ou tentando renovar empréstimo de Diego -> forbidden
    await expect(
      mediator.send(renovarEmprestimo, { emprestimoId: emprestimo.id, versao: 1 }, { principal: alunoSemMatricula }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      mediator.send(renovarEmprestimo, { emprestimoId: emprestimo.id, versao: 1 }, { principal: ana }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Diego renova o próprio empréstimo como aluno antes de existir reserva
    const principalDoDiego = aPrincipal({ role: "aluno", matriculaAluno: "2026-0004" });
    clock.setNow("2026-11-12T10:00:00.000Z");
    const renovado = await mediator.send(renovarEmprestimo, { emprestimoId: emprestimo.id, versao: 1 }, { principal: principalDoDiego });
    expect(renovado.quantidadeRenovacoes).toBe(1);
    expect(renovado.versao).toBe(2);
    expect(audit.events.at(-1)).toMatchObject({
      action: "emprestimo.renovado",
      resourceType: "emprestimo",
      resourceId: emprestimo.id,
      changes: {
        dataPrevista: { antes: emprestimo.dataPrevista, depois: renovado.dataPrevista },
        quantidadeRenovacoes: 1,
      },
    });

    // Versão defasada ao renovar -> version-conflict
    await expect(
      mediator.send(renovarEmprestimo, { emprestimoId: emprestimo.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });

    // Ana passa matrícula explícita própria para reservar e entra na fila; bibliotecária reserva para Bruno depois
    const reservaAna = await mediator.send(
      reservarObra,
      { obraId: obra1.id, matriculaAluno: "2026-0001" },
      { principal: ana },
    );
    expect(audit.events.at(-1)).toMatchObject({
      action: "reserva.criada",
      resourceType: "reserva",
      resourceId: reservaAna.id,
      changes: { obraId: obra1.id, matriculaAluno: "2026-0001", situacao: "aguardando" },
    });

    await expect(mediator.send(reservarObra, { obraId: obra1.id }, { principal: ana })).rejects.toMatchObject({
      code: "reserva-ja-existe",
    });

    clock.setNow("2026-11-12T10:00:05.000Z");
    const reservaBruno = await mediator.send(
      reservarObra,
      { obraId: obra1.id, matriculaAluno: "2026-0002" },
      { principal: bibliotecaria },
    );
    expect(reservaAna.situacao).toBe("aguardando");
    expect(reservaBruno.situacao).toBe("aguardando");

    // Com reserva aguardando, renovar bloqueia com reserva-ativa-impede-renovacao (RN-06)
    await expect(
      mediator.send(renovarEmprestimo, { emprestimoId: emprestimo.id, versao: 2 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({
      code: "reserva-ativa-impede-renovacao",
      detail: "Há alunos na fila de espera desta obra; devolva o exemplar sem renovar.",
    });

    // Diego devolve EX-20 -> exemplar vai para reservado (emprestado=1, reservado=1), Ana promovida para pronta (+3 dias)
    clock.setNow("2026-11-15T12:00:00.000Z");
    const devolucao = await mediator.send(devolverExemplar, { codigoDeBarras: "EX-20" }, { principal: bibliotecaria });
    expect(devolucao.exemplar.situacao).toBe("reservado");
    expect(devolucao.reservaAtendida?.id).toBe(reservaAna.id);
    expect(devolucao.reservaAtendida?.situacao).toBe("pronta");
    expect(eventosEntregues).toHaveLength(1);
    expect(eventosEntregues[0]?.reservaAtendida?.emailDestinatario).toBe("ana@alu.edu.br");
    expect(audit.events.at(-1)).toMatchObject({
      action: "exemplar.devolvido",
      changes: { situacaoExemplar: "reservado", reservaAtendidaId: reservaAna.id },
    });

    // Enquanto emprestado === 1 e reservado === 1 (emprestado - reservado === 0, mas + === 2!), reservar como Diego funciona!
    const reservaDiego = await mediator.send(reservarObra, { obraId: obra1.id }, { principal: principalDoDiego });
    expect(reservaDiego.situacao).toBe("aguardando");

    // Resumo de Ana mostra reserva pronta com codigoDeBarrasAtribuido, e resumo de Bruno mostra aguardando com codigoDeBarrasAtribuido null
    const reservaNoResumoDaAna = await mediator.send(consultarResumo, { matricula: "2026-0001" }, { principal: ana });
    expect(reservaNoResumoDaAna.reservas[0]?.codigoDeBarrasAtribuido).toBe("EX-20");
    const reservaNoResumoDoBruno = await mediator.send(consultarResumo, { matricula: "2026-0002" }, { principal: bruno });
    expect(reservaNoResumoDoBruno.reservas[0]?.codigoDeBarrasAtribuido).toBeNull();

    // Passam 4 dias (expirou a janela de 3 dias de Ana) -> tentativa de retirar falha com reserva-expirada
    clock.advanceDays(4);
    await expect(
      mediator.send(retirarExemplarReservado, { reservaId: reservaAna.id, versao: 2 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "reserva-expirada" });

    // Bibliotecária expira a reserva vencida de Ana -> a reserva de Bruno passa a pronta e dispara o 2º aviso!
    const reservaExpirada1 = await mediator.send(expirarReserva, { reservaId: reservaAna.id, versao: 2 }, { principal: bibliotecaria });
    expect(reservaExpirada1.reservaExpirada.situacao).toBe("expirada");
    expect(reservaExpirada1.exemplar.situacao).toBe("reservado");
    expect(reservaExpirada1.reservaPromovida?.id).toBe(reservaBruno.id);
    expect(eventosEntregues).toHaveLength(2);
    expect(eventosEntregues[1]?.reservaAtendida?.emailDestinatario).toBe("bruno@alu.edu.br");
    expect(audit.events.at(-1)).toMatchObject({
      action: "reserva.expirada",
      resourceType: "reserva",
      resourceId: reservaAna.id,
      changes: { codigoDeBarras: "EX-20", situacaoExemplar: "reservado", reservaPromovidaId: reservaBruno.id },
    });

    // Dentro do prazo, Bruno retira o exemplar reservado -> cria empréstimo e marca a reserva como concluída
    clock.advanceDays(1);
    const retirada = await mediator.send(
      retirarExemplarReservado,
      { reservaId: reservaBruno.id, versao: 2 },
      { principal: bibliotecaria },
    );
    expect(retirada.reserva.situacao).toBe("concluida");
    expect(retirada.exemplar.situacao).toBe("emprestado");
    expect(retirada.emprestimo.matriculaAluno).toBe("2026-0002");
    expect(audit.events.at(-1)).toMatchObject({
      action: "reserva.concluida",
      resourceType: "reserva",
      resourceId: reservaBruno.id,
      changes: { emprestimoId: retirada.emprestimo.id, codigoDeBarras: "EX-20", matriculaAluno: "2026-0002" },
    });

    // Bruno devolve EX-21 (emprestado no início) -> promove Diego (último da fila), sem mais espera depois dele
    await mediator.send(devolverExemplar, { codigoDeBarras: exemplarReservado.codigoDeBarras }, { principal: bibliotecaria });
    clock.advanceDays(5);
    const ultimaExpirada = await mediator.send(expirarReserva, { reservaId: reservaDiego.id, versao: 2 }, { principal: bibliotecaria });
    expect(ultimaExpirada.reservaExpirada.situacao).toBe("expirada");
    expect(ultimaExpirada.exemplar.situacao).toBe("disponivel");
    expect(ultimaExpirada.reservaPromovida).toBeNull();
    expect(audit.events.at(-1)).toMatchObject({
      action: "reserva.expirada",
      changes: { situacaoExemplar: "disponivel", reservaPromovidaId: null },
    });

    // Quando Bruno devolve EX-20 agora sem fila, exemplar volta a disponível
    const devolucaoFinal = await mediator.send(devolverExemplar, { codigoDeBarras: "EX-20" }, { principal: bibliotecaria });
    expect(devolucaoFinal.exemplar.situacao).toBe("disponivel");
    expect(devolucaoFinal.reservaAtendida).toBeNull();

    // Obra 2 só com exemplar baixado tem podeReservar === false
    const unicoExemplarBaixado = await mediator.send(cadastrarExemplar, { obraId: obra2.id, codigoDeBarras: "EX-W2" }, { principal: bibliotecaria });
    await mediator.send(darBaixaEmExemplar, { exemplarId: unicoExemplarBaixado.id, versao: 1 }, { principal: bibliotecaria });
    const soComBaixado = await mediator.send(disponibilidade, { obraId: obra2.id }, { principal: ana });
    expect(soComBaixado.totalExemplares).toBe(1);
    expect(soComBaixado.exemplaresBaixados).toBe(1);
    expect(soComBaixado.podeReservar).toBe(false);

    // Fallback de título ausente no catálogo em retirarExemplarReservado / expirarReserva / renovarEmprestimo / darBaixaEmExemplar
    const emprestimoAlternativo = await mediator.send(
      emprestarExemplar,
      { matriculaAluno: "2026-0001", codigoDeBarras: "EX-20" },
      { principal: bibliotecaria },
    );
    obras.delete(obra1.id);
    const renovadoSemTitulo = await mediator.send(
      renovarEmprestimo,
      { emprestimoId: emprestimoAlternativo.id, versao: 1 },
      { principal: bibliotecaria },
    );
    expect(renovadoSemTitulo.tituloObra).toBe("Obra não identificada");
    expect(renovadoSemTitulo.obraId).toBe(emprestimoAlternativo.obraId);

    const baixadoAlternativo = await mediator.send(
      darBaixaEmExemplar,
      { exemplarId: exemplarReservado.id, versao: ultimaExpirada.exemplar.versao },
      { principal: bibliotecaria },
    );
    expect(baixadoAlternativo.tituloObra).toBe("Obra não identificada");
  });

  test("trata remoção concorrente entre prepare e handle (TOCTOU) sem mascarar erros", async () => {
    const { deps, repo, obra1 } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const audit = new InMemoryAuditRecorder();
    let onBeforeWrite: (() => void) | undefined;

    const toctouMediator = new Mediator({
      runUnitOfWork: async (_scope, fn, opts) => {
        if (!opts?.readOnly && onBeforeWrite) {
          onBeforeWrite();
        }
        return fn({} as Kysely<unknown>);
      },
      writeAudit: audit.record,
    });

    const cadastrarExemplar = criarCadastrarExemplarHandler(deps);
    const emprestarExemplar = criarEmprestarExemplarHandler(deps);
    const devolverExemplar = criarDevolverExemplarHandler(deps);
    const darBaixaEmExemplar = criarDarBaixaEmExemplarHandler(deps);
    const renovarEmprestimo = criarRenovarEmprestimoHandler(deps);
    const retirarExemplarReservado = criarRetirarExemplarReservadoHandler(deps);
    const expirarReserva = criarExpirarReservaHandler(deps);
    const reservarObra = criarReservarObraHandler(deps);

    const exemplarA = await toctouMediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-90" }, { principal: bibliotecaria });

    // 1. Exemplar removido entre prepare e handle de emprestarExemplar -> not-found
    onBeforeWrite = () => {
      repo.exemplares.delete(exemplarA.id);
    };
    await expect(
      toctouMediator.send(emprestarExemplar, { matriculaAluno: "2026-0001", codigoDeBarras: "EX-90" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({
      code: "not-found",
      detail: "Exemplar com código de barras 'EX-90' não encontrado.",
    });

    // Restaura exemplar para testar devolverExemplar, darBaixaEmExemplar e renovarEmprestimo TOCTOU
    onBeforeWrite = undefined;
    const exemplarB = await toctouMediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "EX-91" }, { principal: bibliotecaria });
    const emprestimoB = await toctouMediator.send(
      emprestarExemplar,
      { matriculaAluno: "2026-0001", codigoDeBarras: "EX-91" },
      { principal: bibliotecaria },
    );

    // Reserva na obra 1 antes da remoção concorrente
    const bruno = aPrincipal({ role: "aluno", matriculaAluno: "2026-0002" });
    const reservaB = await toctouMediator.send(reservarObra, { obraId: obra1.id }, { principal: bruno });

    onBeforeWrite = () => {
      repo.emprestimos.delete(emprestimoB.id);
    };
    await expect(
      toctouMediator.send(renovarEmprestimo, { emprestimoId: emprestimoB.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Empréstimo não encontrado." });

    // Devolve EX-91 mas empréstimo sumiu no banco -> sem-emprestimo-ativo
    await expect(toctouMediator.send(devolverExemplar, { codigoDeBarras: "EX-91" }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "sem-emprestimo-ativo",
      detail: "Não há empréstimo ativo para o exemplar 'EX-91'.",
    });

    // Restaura o empréstimo e apaga o aluno para cobrir internal-error de integridade em devolverExemplar / renovarEmprestimo
    repo.emprestimos.set(emprestimoB.id, emprestimoB);
    onBeforeWrite = () => {
      repo.alunos.delete(emprestimoB.alunoId);
    };
    await expect(
      toctouMediator.send(renovarEmprestimo, { emprestimoId: emprestimoB.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "internal-error", detail: "Registro vinculado ao empréstimo não encontrado." });
    await expect(toctouMediator.send(devolverExemplar, { codigoDeBarras: "EX-91" }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "internal-error",
      detail: "Aluno vinculado ao empréstimo não encontrado.",
    });

    // Reserva removida entre prepare e handle de retirarExemplarReservado / expirarReserva -> not-found
    onBeforeWrite = () => {
      repo.reservas.delete(reservaB.id);
    };
    await expect(
      toctouMediator.send(retirarExemplarReservado, { reservaId: reservaB.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });
    await expect(
      toctouMediator.send(expirarReserva, { reservaId: reservaB.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Reserva não encontrada." });

    // Exemplar removido entre prepare e handle de devolverExemplar / darBaixaEmExemplar -> not-found
    onBeforeWrite = () => {
      repo.exemplares.delete(exemplarB.id);
    };
    await expect(toctouMediator.send(devolverExemplar, { codigoDeBarras: "EX-91" }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "not-found",
      detail: "Exemplar com código de barras 'EX-91' não encontrado.",
    });
    await expect(
      toctouMediator.send(darBaixaEmExemplar, { exemplarId: exemplarB.id, versao: 2 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Exemplar não encontrado." });

    expect(reservaB.situacao).toBe("aguardando");
  });
});

const PEDIDO_ID = "0193b2c0-0000-7000-8000-00000000a001";
const RECEBIMENTO_ID = "0193b2c0-0000-7000-8000-00000000a002";

function umEventoExemplaresRecebidos(
  exemplares: ExemplaresRecebidosEventV1["exemplares"],
  overrides: Partial<ExemplaresRecebidosEventV1> = {},
): ExemplaresRecebidosEventV1 {
  return {
    eventoId: newUuidV7(),
    versaoEsquema: 1,
    ocorridoEm: "2026-12-21T09:59:00.000Z",
    pedidoId: PEDIDO_ID,
    recebimentoId: RECEBIMENTO_ID,
    exemplares,
    ...overrides,
  };
}

/**
 * Obra 1 com o único exemplar (`EMP-01`) emprestado a Diego e a fila de reservas `aguardando` na ordem pedida,
 * uma por segundo (a primeira é a mais antiga). O relógio fica parado em 2026-12-21T10:00:00Z para o cadastro.
 */
async function harnessComFila(matriculas: readonly string[]) {
  const harness = buildTestHarness("2026-12-21T09:00:00.000Z");
  const { deps, mediator, clock, obra1 } = harness;
  const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
  const secretaria = deps.secretaria as InMemorySecretaria;
  secretaria.definirRegistroBruto({
    ra: "2026-0004",
    nome_civil: "Diego Ferreira",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "diego@alu.edu.br",
  });
  secretaria.definirRegistroBruto({
    ra: "2026-0005",
    nome_civil: "Elisa Rocha",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "elisa@alu.edu.br",
  });

  await mediator.send(criarCadastrarExemplarHandler(deps), { obraId: obra1.id, codigoDeBarras: "EMP-01" }, { principal: bibliotecaria });
  await mediator.send(
    criarEmprestarExemplarHandler(deps),
    { matriculaAluno: "2026-0004", codigoDeBarras: "EMP-01" },
    { principal: bibliotecaria },
  );
  const reservarObra = criarReservarObraHandler(deps);
  const reservas = [];
  for (const [position, matriculaAluno] of matriculas.entries()) {
    clock.setNow(`2026-12-21T09:30:0${position}.000Z`);
    reservas.push(await mediator.send(reservarObra, { obraId: obra1.id, matriculaAluno }, { principal: bibliotecaria }));
  }
  clock.setNow("2026-12-21T10:00:00.000Z");
  return { ...harness, reservas, auditoriaAntes: harness.audit.events.length };
}

/** Mediador em memória com transação simulada: se o caso de uso falhar, exemplares e reservas voltam ao que eram. */
function aTransactionalMediator(repo: InMemoryCirculacaoRepository, audit: InMemoryAuditRecorder): Mediator {
  return new Mediator({
    runUnitOfWork: async (_scope, fn) => {
      const exemplares = new Map(repo.exemplares);
      const reservas = new Map(repo.reservas);
      try {
        return await fn({} as Kysely<unknown>);
      } catch (error) {
        repo.exemplares.clear();
        for (const [id, exemplar] of exemplares) repo.exemplares.set(id, exemplar);
        repo.reservas.clear();
        for (const [id, reserva] of reservas) repo.reservas.set(id, reserva);
        throw error;
      }
    },
    writeAudit: audit.record,
  });
}

describe("Assinante do ExemplaresRecebidos v1: cadastra os exemplares recebidos e atende a fila (spec 006 História 4)", () => {
  test("[4.1] obra sem reserva aguardando: os 2 exemplares nascem disponíveis, cada um audita exemplar.cadastrado com origem aquisicao e nenhum aviso sai", async () => {
    const { deps, mediator, audit, repo, obra2, eventosDeExemplarNovoEntregues } = buildTestHarness("2026-12-21T10:00:00.000Z");
    const cadastrarRecebidos = criarCadastrarExemplaresRecebidosHandler(deps);
    expect(cadastrarRecebidos.name).toBe("circulacao.cadastrar-exemplares-recebidos");
    expect(cadastrarRecebidos.readOnly).toBeUndefined();

    const result = await mediator.send(
      cadastrarRecebidos,
      umEventoExemplaresRecebidos([
        { obraId: obra2.id, codigoDeBarras: "AQ-0001" },
        { obraId: obra2.id, codigoDeBarras: "AQ-0002" },
      ]),
    );

    expect(result.codigosDeBarrasIgnorados).toEqual([]);
    expect(result.cadastrados.map((exemplar) => [exemplar.codigoDeBarras, exemplar.situacao, exemplar.obraId, exemplar.tituloObra])).toEqual([
      ["AQ-0001", "disponivel", obra2.id, "Clean Architecture"],
      ["AQ-0002", "disponivel", obra2.id, "Clean Architecture"],
    ]);
    const gravados = [...repo.exemplares.values()];
    expect(gravados.map((exemplar) => [exemplar.codigoDeBarras.valor, exemplar.situacao, exemplar.obraId, exemplar.versao])).toEqual([
      ["AQ-0001", "disponivel", obra2.id, 1],
      ["AQ-0002", "disponivel", obra2.id, 1],
    ]);
    expect(audit.events).toEqual(
      result.cadastrados.map((exemplar) => ({
        action: "exemplar.cadastrado",
        resourceType: "exemplar",
        resourceId: exemplar.id,
        actorId: null,
        actorRole: null,
        changes: {
          obraId: obra2.id,
          codigoDeBarras: exemplar.codigoDeBarras,
          situacao: "disponivel",
          reservaAtendidaId: null,
          origem: "aquisicao",
          pedidoId: PEDIDO_ID,
          recebimentoId: RECEBIMENTO_ID,
        },
      })),
    );
    expect(eventosDeExemplarNovoEntregues).toEqual([]);
  });

  test("[4.2] fila com A (mais antiga) e B: o exemplar nasce reservado, A fica pronta por exatamente 3 dias, B continua aguardando e A é avisado depois do COMMIT", async () => {
    const { deps, mediator, audit, repo, obra1, reservas, auditoriaAntes, eventosDeExemplarNovoEntregues } = await harnessComFila([
      "2026-0001",
      "2026-0002",
    ]);
    const [reservaA, reservaB] = reservas;

    const result = await mediator.send(
      criarCadastrarExemplaresRecebidosHandler(deps),
      umEventoExemplaresRecebidos([{ obraId: obra1.id, codigoDeBarras: "AQ-0101" }]),
    );

    const [exemplar] = result.cadastrados;
    expect(exemplar).toMatchObject({ codigoDeBarras: "AQ-0101", situacao: "reservado", versao: 1, tituloObra: "Domain-Driven Design" });
    expect(repo.reservas.get(reservaA!.id)).toMatchObject({
      situacao: "pronta",
      exemplarAtribuidoId: exemplar!.id,
      expiraEm: "2026-12-24T10:00:00.000Z",
      versao: 2,
    });
    expect(repo.reservas.get(reservaB!.id)).toMatchObject({ situacao: "aguardando", exemplarAtribuidoId: null, expiraEm: null });
    expect(audit.events.slice(auditoriaAntes)).toEqual([
      expect.objectContaining({
        action: "exemplar.cadastrado",
        resourceId: exemplar!.id,
        changes: expect.objectContaining({ situacao: "reservado", reservaAtendidaId: reservaA!.id, origem: "aquisicao" }),
      }),
    ]);

    expect(eventosDeExemplarNovoEntregues).toHaveLength(1);
    const aviso = ExemplarNovoReservadoEventV1Schema.parse(eventosDeExemplarNovoEntregues[0]);
    expect(aviso).toEqual({
      eventoId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      versaoEsquema: 1,
      ocorridoEm: "2026-12-21T10:00:00.000Z",
      exemplarId: exemplar!.id,
      codigoDeBarras: "AQ-0101",
      obraId: obra1.id,
      tituloObra: "Domain-Driven Design",
      reservaAtendida: {
        reservaId: reservaA!.id,
        alunoId: reservaA!.alunoId,
        matriculaAluno: "2026-0001",
        emailDestinatario: "ana@alu.edu.br",
        expiraEm: "2026-12-24T10:00:00.000Z",
      },
    });
  });

  test("[4.3] na ordem do evento: com 1 reserva e 2 exemplares o segundo nasce disponível; com 3 reservas e 2 exemplares a terceira continua aguardando", async () => {
    const umaReserva = await harnessComFila(["2026-0001"]);
    const primeira = await umaReserva.mediator.send(
      criarCadastrarExemplaresRecebidosHandler(umaReserva.deps),
      umEventoExemplaresRecebidos([
        { obraId: umaReserva.obra1.id, codigoDeBarras: "AQ-0202" },
        { obraId: umaReserva.obra1.id, codigoDeBarras: "AQ-0201" },
      ]),
    );
    expect(primeira.cadastrados.map((exemplar) => [exemplar.codigoDeBarras, exemplar.situacao])).toEqual([
      ["AQ-0202", "reservado"],
      ["AQ-0201", "disponivel"],
    ]);
    expect(umaReserva.repo.reservas.get(umaReserva.reservas[0]!.id)?.exemplarAtribuidoId).toBe(primeira.cadastrados[0]!.id);
    expect(umaReserva.eventosDeExemplarNovoEntregues.map((evento) => evento.codigoDeBarras)).toEqual(["AQ-0202"]);

    const tresReservas = await harnessComFila(["2026-0001", "2026-0002", "2026-0005"]);
    const [reservaA, reservaB, reservaE] = tresReservas.reservas;
    const segunda = await tresReservas.mediator.send(
      criarCadastrarExemplaresRecebidosHandler(tresReservas.deps),
      umEventoExemplaresRecebidos([
        { obraId: tresReservas.obra1.id, codigoDeBarras: "AQ-0301" },
        { obraId: tresReservas.obra1.id, codigoDeBarras: "AQ-0302" },
      ]),
    );
    expect(segunda.cadastrados.map((exemplar) => exemplar.situacao)).toEqual(["reservado", "reservado"]);
    expect(tresReservas.repo.reservas.get(reservaA!.id)).toMatchObject({ situacao: "pronta", exemplarAtribuidoId: segunda.cadastrados[0]!.id });
    expect(tresReservas.repo.reservas.get(reservaB!.id)).toMatchObject({ situacao: "pronta", exemplarAtribuidoId: segunda.cadastrados[1]!.id });
    expect(tresReservas.repo.reservas.get(reservaE!.id)).toMatchObject({ situacao: "aguardando", exemplarAtribuidoId: null });
    expect(
      tresReservas.eventosDeExemplarNovoEntregues.map((evento) => [evento.codigoDeBarras, evento.reservaAtendida.matriculaAluno]),
    ).toEqual([
      ["AQ-0301", "2026-0001"],
      ["AQ-0302", "2026-0002"],
    ]);
  });

  test("[4.4] a reentrega do evento (ou outro evento com código já cadastrado) não duplica Exemplar, não muda Reserva e não avisa de novo", async () => {
    const { deps, mediator, audit, repo, obra1, reservas, eventosDeExemplarNovoEntregues } = await harnessComFila([
      "2026-0001",
      "2026-0002",
    ]);
    const cadastrarRecebidos = criarCadastrarExemplaresRecebidosHandler(deps);
    const evento = umEventoExemplaresRecebidos([{ obraId: obra1.id, codigoDeBarras: "AQ-0401" }]);

    await mediator.send(cadastrarRecebidos, evento);
    const exemplaresDepoisDoPrimeiro = new Map(repo.exemplares);
    const reservasDepoisDaPrimeira = new Map(repo.reservas);
    const auditoriaDepoisDaPrimeira = audit.events.length;

    const deNovo = await mediator.send(cadastrarRecebidos, evento);
    expect(deNovo).toEqual({ cadastrados: [], codigosDeBarrasIgnorados: ["AQ-0401"] });
    expect(repo.exemplares).toEqual(exemplaresDepoisDoPrimeiro);
    expect(repo.reservas).toEqual(reservasDepoisDaPrimeira);
    expect(audit.events).toHaveLength(auditoriaDepoisDaPrimeira);
    expect(eventosDeExemplarNovoEntregues).toHaveLength(1);

    // Outro evento: EMP-01 já existe na Circulação (emprestado) e é ignorado; o código novo atende B
    const outro = await mediator.send(
      cadastrarRecebidos,
      umEventoExemplaresRecebidos([
        { obraId: obra1.id, codigoDeBarras: "EMP-01" },
        { obraId: obra1.id, codigoDeBarras: "AQ-0402" },
        { obraId: obra1.id, codigoDeBarras: "AQ-0402" },
      ]),
    );
    expect(outro.codigosDeBarrasIgnorados).toEqual(["EMP-01", "AQ-0402"]);
    expect(outro.cadastrados.map((exemplar) => [exemplar.codigoDeBarras, exemplar.situacao])).toEqual([["AQ-0402", "reservado"]]);
    expect([...repo.exemplares.values()].filter((exemplar) => exemplar.codigoDeBarras.valor === "EMP-01")).toMatchObject([
      { situacao: "emprestado" },
    ]);
    expect(repo.exemplares.size).toBe(3);
    expect(repo.reservas.get(reservas[1]!.id)).toMatchObject({ situacao: "pronta", exemplarAtribuidoId: outro.cadastrados[0]!.id });
    expect(eventosDeExemplarNovoEntregues.map((entregue) => entregue.codigoDeBarras)).toEqual(["AQ-0401", "AQ-0402"]);
  });

  test("[4.4] cadastro manual do mesmo código que vence no meio do caminho: o assinante ignora o código, não atende a fila e não avisa ninguém", async () => {
    const { deps, mediator, audit, repo, obra1, reservas, eventosDeExemplarNovoEntregues } = await harnessComFila(["2026-0001"]);
    const cadastrarRecebidos = criarCadastrarExemplaresRecebidosHandler(deps);

    // Entre a leitura da fila e o INSERT do assinante, o cadastro manual grava o mesmo código
    const inserirExemplarSeAusente = repo.inserirExemplarSeAusente.bind(repo);
    repo.inserirExemplarSeAusente = async (exemplar) => {
      await repo.inserirExemplar(Exemplar.cadastrar({ obraId: exemplar.obraId, codigoDeBarras: exemplar.codigoDeBarras.valor }, exemplar.criadoEm).props);
      return inserirExemplarSeAusente(exemplar);
    };
    const auditoriaAntes = audit.events.length;

    const result = await mediator.send(
      cadastrarRecebidos,
      umEventoExemplaresRecebidos([{ obraId: obra1.id, codigoDeBarras: "AQ-0450" }]),
    );

    expect(result).toEqual({ cadastrados: [], codigosDeBarrasIgnorados: ["AQ-0450"] });
    expect([...repo.exemplares.values()].filter((exemplar) => exemplar.codigoDeBarras.valor === "AQ-0450")).toMatchObject([
      { situacao: "disponivel" },
    ]);
    expect(repo.reservas.get(reservas[0]!.id)).toMatchObject({ situacao: "aguardando", exemplarAtribuidoId: null });
    expect(audit.events).toHaveLength(auditoriaAntes);
    expect(eventosDeExemplarNovoEntregues).toEqual([]);
  });

  test("[4.5] evento com versaoEsquema 2 ou campo fora do contrato é rejeitado com validation-error e nada é gravado", async () => {
    const { deps, mediator, audit, repo, obra1, eventosDeExemplarNovoEntregues } = buildTestHarness("2026-12-21T10:00:00.000Z");
    const cadastrarRecebidos = criarCadastrarExemplaresRecebidosHandler(deps);
    const exemplares = [{ obraId: obra1.id, codigoDeBarras: "AQ-0501" }];

    const v2 = { ...umEventoExemplaresRecebidos(exemplares), versaoEsquema: 2 } as unknown as ExemplaresRecebidosEventV1;
    await expect(mediator.send(cadastrarRecebidos, v2)).rejects.toMatchObject({ code: "validation-error" });
    const extra = { ...umEventoExemplaresRecebidos(exemplares), nomeFornecedor: "Livraria Central" } as unknown as ExemplaresRecebidosEventV1;
    await expect(mediator.send(cadastrarRecebidos, extra)).rejects.toMatchObject({ code: "validation-error" });

    expect(repo.exemplares.size).toBe(0);
    expect(audit.events).toEqual([]);
    expect(eventosDeExemplarNovoEntregues).toEqual([]);
  });

  test("[4.6] falha ao gravar o segundo exemplar: a transação aborta inteira, nenhuma Reserva muda, ninguém é avisado; a reentrega cadastra os dois", async () => {
    const { deps, repo, obra1, reservas, eventosDeExemplarNovoEntregues } = await harnessComFila(["2026-0001"]);
    const audit = new InMemoryAuditRecorder();
    const mediator = aTransactionalMediator(repo, audit);
    const cadastrarRecebidos = criarCadastrarExemplaresRecebidosHandler(deps);
    const evento = umEventoExemplaresRecebidos([
      { obraId: obra1.id, codigoDeBarras: "AQ-0601" },
      { obraId: obra1.id, codigoDeBarras: "AQ-0602" },
    ]);
    const reservasAntes = new Map(repo.reservas);

    const inserirExemplarSeAusente = repo.inserirExemplarSeAusente.bind(repo);
    repo.inserirExemplarSeAusente = async (exemplar) => {
      if (exemplar.codigoDeBarras.valor === "AQ-0602") throw new Error("falha simulada ao gravar o segundo exemplar");
      return inserirExemplarSeAusente(exemplar);
    };
    await expect(mediator.send(cadastrarRecebidos, evento)).rejects.toThrowError(/falha simulada/);

    expect([...repo.exemplares.values()].map((exemplar) => exemplar.codigoDeBarras.valor)).toEqual(["EMP-01"]);
    expect(repo.reservas).toEqual(reservasAntes);
    expect(audit.events).toEqual([]);
    expect(eventosDeExemplarNovoEntregues).toEqual([]);

    repo.inserirExemplarSeAusente = inserirExemplarSeAusente;
    const reentrega = await mediator.send(cadastrarRecebidos, evento);
    expect(reentrega.cadastrados.map((exemplar) => [exemplar.codigoDeBarras, exemplar.situacao])).toEqual([
      ["AQ-0601", "reservado"],
      ["AQ-0602", "disponivel"],
    ]);
    expect(repo.reservas.get(reservas[0]!.id)).toMatchObject({ situacao: "pronta", exemplarAtribuidoId: reentrega.cadastrados[0]!.id });
    expect(audit.events).toHaveLength(2);
    expect(eventosDeExemplarNovoEntregues.map((entregue) => entregue.codigoDeBarras)).toEqual(["AQ-0601"]);
  });

  test("[4.6] integridade: sem o aluno da reserva promovida, internal-error desfaz o evento inteiro e ninguém é avisado", async () => {
    const { deps, repo, obra1, reservas, eventosDeExemplarNovoEntregues } = await harnessComFila(["2026-0001"]);
    const mediator = aTransactionalMediator(repo, new InMemoryAuditRecorder());
    repo.alunos.delete(reservas[0]!.alunoId);

    await expect(
      mediator.send(
        criarCadastrarExemplaresRecebidosHandler(deps),
        umEventoExemplaresRecebidos([{ obraId: obra1.id, codigoDeBarras: "AQ-0801" }]),
      ),
    ).rejects.toMatchObject({
      code: "internal-error",
      detail: "Aluno da reserva promovida não encontrado.",
    });
    expect(repo.reservas.get(reservas[0]!.id)).toMatchObject({ situacao: "aguardando", exemplarAtribuidoId: null });
    expect([...repo.exemplares.values()].map((exemplar) => exemplar.codigoDeBarras.valor)).toEqual(["EMP-01"]);
    expect(eventosDeExemplarNovoEntregues).toEqual([]);
  });

  test("[4.6] corrida: se a reserva lida muda (promovida por uma devolução ou cancelada) antes da gravação, version-conflict desfaz o evento e não sobra exemplar reservado sem reserva", async () => {
    const { deps, repo, obra1, reservas, eventosDeExemplarNovoEntregues } = await harnessComFila(["2026-0001"]);
    const mediator = aTransactionalMediator(repo, new InMemoryAuditRecorder());
    // Outra transação mexe na reserva (versão sobe) logo depois de a Circulação lê-la como a primeira da fila
    const buscarProximaReservaDaFila = repo.buscarProximaReservaDaFila.bind(repo);
    repo.buscarProximaReservaDaFila = async (obraId) => {
      const lida = await buscarProximaReservaDaFila(obraId);
      if (lida) {
        repo.reservas.set(lida.id, { ...lida, situacao: "cancelada", versao: lida.versao + 1 });
      }
      return lida;
    };

    await expect(
      mediator.send(
        criarCadastrarExemplaresRecebidosHandler(deps),
        umEventoExemplaresRecebidos([{ obraId: obra1.id, codigoDeBarras: "AQ-0802" }]),
      ),
    ).rejects.toMatchObject({ code: "version-conflict", status: 409 });
    expect([...repo.exemplares.values()].map((exemplar) => exemplar.codigoDeBarras.valor)).toEqual(["EMP-01"]);
    expect(eventosDeExemplarNovoEntregues).toEqual([]);
  });

  test("obra que saiu do Acervo depois do pedido: o exemplar é cadastrado com o título 'Obra não identificada'", async () => {
    const { deps, mediator, obras, obra2 } = buildTestHarness("2026-12-21T10:00:00.000Z");
    obras.delete(obra2.id);

    const result = await mediator.send(
      criarCadastrarExemplaresRecebidosHandler(deps),
      umEventoExemplaresRecebidos([{ obraId: obra2.id, codigoDeBarras: "AQ-0701" }]),
    );

    expect(result.cadastrados).toMatchObject([{ codigoDeBarras: "AQ-0701", situacao: "disponivel", tituloObra: "Obra não identificada" }]);
  });
});

describe("Cadastro manual de exemplar também atende a fila de reserva (spec 006 História 9, ADR-0032)", () => {
  test("[9.1] obra com 1 exemplar emprestado a C e fila A (mais antiga), B: o exemplar cadastrado nasce reservado para A, audita reservaAtendidaId e avisa A depois do COMMIT", async () => {
    const { deps, mediator, audit, repo, obra1, reservas, auditoriaAntes, eventosDeExemplarNovoEntregues } = await harnessComFila([
      "2026-0001",
      "2026-0002",
    ]);
    const [reservaA, reservaB] = reservas;
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });

    const exemplar = await mediator.send(
      criarCadastrarExemplarHandler(deps),
      { obraId: obra1.id, codigoDeBarras: " doa-0001 " },
      { principal: bibliotecaria },
    );

    expect(exemplar).toMatchObject({ codigoDeBarras: "DOA-0001", situacao: "reservado", versao: 1, tituloObra: "Domain-Driven Design" });
    expect(repo.reservas.get(reservaA!.id)).toMatchObject({
      situacao: "pronta",
      exemplarAtribuidoId: exemplar.id,
      expiraEm: "2026-12-24T10:00:00.000Z",
    });
    expect(repo.reservas.get(reservaB!.id)).toMatchObject({ situacao: "aguardando", exemplarAtribuidoId: null });
    expect(audit.events.slice(auditoriaAntes)).toEqual([
      expect.objectContaining({
        action: "exemplar.cadastrado",
        resourceType: "exemplar",
        resourceId: exemplar.id,
        changes: { obraId: obra1.id, codigoDeBarras: "DOA-0001", situacao: "reservado", reservaAtendidaId: reservaA!.id },
      }),
    ]);
    expect(eventosDeExemplarNovoEntregues).toHaveLength(1);
    expect(eventosDeExemplarNovoEntregues[0]).toMatchObject({
      exemplarId: exemplar.id,
      codigoDeBarras: "DOA-0001",
      tituloObra: "Domain-Driven Design",
      reservaAtendida: { reservaId: reservaA!.id, matriculaAluno: "2026-0001", emailDestinatario: "ana@alu.edu.br" },
    });
  });

  test("[9.2] obra sem reserva aguardando: nasce disponível e ninguém é avisado; código repetido continua codigo-de-barras-ja-cadastrado sem tocar a fila e obra inexistente, not-found", async () => {
    const { deps, mediator, audit, repo, obra1, obra2, reservas, eventosDeExemplarNovoEntregues } = await harnessComFila([
      "2026-0001",
    ]);
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const cadastrarExemplar = criarCadastrarExemplarHandler(deps);

    const exemplar = await mediator.send(cadastrarExemplar, { obraId: obra2.id, codigoDeBarras: "DOA-0002" }, { principal: bibliotecaria });
    expect(exemplar).toMatchObject({ codigoDeBarras: "DOA-0002", situacao: "disponivel", tituloObra: "Clean Architecture" });
    expect(audit.events.at(-1)).toMatchObject({
      action: "exemplar.cadastrado",
      resourceId: exemplar.id,
      changes: { obraId: obra2.id, codigoDeBarras: "DOA-0002", situacao: "disponivel", reservaAtendidaId: null },
    });
    expect(eventosDeExemplarNovoEntregues).toEqual([]);

    // Código já cadastrado na obra com fila: codigo-de-barras-ja-cadastrado, e a reserva de A continua esperando
    await expect(
      mediator.send(cadastrarExemplar, { obraId: obra1.id, codigoDeBarras: "emp-01" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "codigo-de-barras-ja-cadastrado" });
    expect(repo.reservas.get(reservas[0]!.id)).toMatchObject({ situacao: "aguardando", exemplarAtribuidoId: null, versao: 1 });
    expect(eventosDeExemplarNovoEntregues).toEqual([]);

    await expect(
      mediator.send(cadastrarExemplar, { obraId: newUuidV7(), codigoDeBarras: "DOA-0003" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("Cancelar empréstimo registrado por engano (spec 003 História 6, ADR-0034)", () => {
  const MOTIVO = "Emprestado para a matrícula errada.";

  /** Balcão com um exemplar emprestado à Ana às 10h do dia 10/11/2026; o cancelamento vem 5 minutos depois. */
  async function umEmprestimoDaAna() {
    const harness = buildTestHarness("2026-11-10T10:00:00.000Z");
    const { deps, mediator, clock, obra1 } = harness;
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const emprestar = (matriculaAluno: string, codigoDeBarras: string) =>
      mediator.send(criarEmprestarExemplarHandler(deps), { matriculaAluno, codigoDeBarras }, { principal: bibliotecaria });
    const cadastrar = (codigoDeBarras: string) =>
      mediator.send(criarCadastrarExemplarHandler(deps), { obraId: obra1.id, codigoDeBarras }, { principal: bibliotecaria });
    const resumoDe = (matricula: string) =>
      mediator.send(criarConsultarResumoDoAlunoHandler(deps), { matricula }, { principal: bibliotecaria });
    const cancelar = (emprestimoId: string, versao = 1, motivo = MOTIVO, principal = bibliotecaria) =>
      mediator.send(criarCancelarEmprestimoHandler(deps), { emprestimoId, motivo, versao }, { principal });

    await cadastrar("EX-01");
    const emprestimo = await emprestar("2026-0001", "EX-01");
    clock.setNow("2026-11-10T10:05:00.000Z");
    return { ...harness, bibliotecaria, emprestimo, emprestar, cadastrar, resumoDe, cancelar };
  }

  test("[6.1] [6.2] cancela: o exemplar volta a disponível, sem multa, e o registro fica no histórico com o motivo, quem e quando", async () => {
    const { deps, repo, audit, bibliotecaria, emprestimo, cancelar, resumoDe, emprestar, eventosEntregues } = await umEmprestimoDaAna();
    const handler = criarCancelarEmprestimoHandler(deps);
    expect(handler.name).toBe("circulacao.cancelar-emprestimo");
    expect(handler.scope).toEqual({ role: "mod_circulacao", searchPath: "circulacao" });

    const resultado = await cancelar(emprestimo.id);
    expect(resultado.emprestimo).toEqual({ ...emprestimo, situacao: "cancelado", dataDevolucao: null, versao: 2 });
    expect(resultado.exemplar).toMatchObject({ codigoDeBarras: "EX-01", situacao: "disponivel", tituloObra: "Domain-Driven Design" });
    expect(resultado.reservaAtendida).toBeNull();
    const cancelamento = { motivo: MOTIVO, canceladoPor: bibliotecaria.userId, canceladoEm: "2026-11-10T10:05:00.000Z" };
    expect(resultado.cancelamento).toEqual(cancelamento);

    // O empréstimo não some: continua gravado, com o cancelamento ao lado.
    expect(repo.emprestimos.get(emprestimo.id)?.situacao).toBe("cancelado");
    expect(repo.cancelamentos.get(emprestimo.id)).toEqual({ emprestimoId: emprestimo.id, ...cancelamento });
    expect(audit.events.at(-1)).toEqual(
      expect.objectContaining({
        action: "emprestimo.cancelado",
        resourceType: "emprestimo",
        resourceId: emprestimo.id,
        changes: {
          codigoDeBarras: "EX-01",
          matriculaAluno: "2026-0001",
          motivo: MOTIVO,
          situacaoExemplar: "disponivel",
          reservaAtendidaId: null,
        },
      }),
    );
    expect(eventosEntregues).toHaveLength(0);

    // A Ana não deve nada nem tem empréstimo; o exemplar sai certo para o Bruno.
    const resumo = await resumoDe("2026-0001");
    expect(resumo.emprestimosAtivos).toHaveLength(0);
    expect(resumo.multas).toHaveLength(0);
    expect((await emprestar("2026-0002", "EX-01")).situacao).toBe("ativo");
  });

  test("[6.3] com fila, o exemplar vai para a reserva mais antiga por 3 dias e o aluno é avisado depois do COMMIT", async () => {
    const { deps, mediator, repo, audit, bibliotecaria, emprestimo, cancelar, eventosEntregues, obra1 } = await umEmprestimoDaAna();
    const reserva = await mediator.send(
      criarReservarObraHandler(deps),
      { obraId: obra1.id, matriculaAluno: "2026-0002" },
      { principal: bibliotecaria },
    );

    const resultado = await cancelar(emprestimo.id);
    expect(resultado.exemplar.situacao).toBe("reservado");
    expect(resultado.reservaAtendida).toMatchObject({
      id: reserva.id,
      situacao: "pronta",
      matriculaAluno: "2026-0002",
      tituloObra: "Domain-Driven Design",
      codigoDeBarrasAtribuido: "EX-01",
      expiraEm: "2026-11-13T10:05:00.000Z",
    });
    expect(repo.reservas.get(reserva.id)?.situacao).toBe("pronta");
    expect(audit.events.at(-1)?.changes).toMatchObject({ situacaoExemplar: "reservado", reservaAtendidaId: reserva.id });

    expect(eventosEntregues).toHaveLength(1);
    expect(eventosEntregues[0]).toMatchObject({
      versaoEsquema: 1,
      ocorridoEm: "2026-11-10T10:05:00.000Z",
      codigoDeBarras: "EX-01",
      tituloObra: "Domain-Driven Design",
      reservaAtendida: { reservaId: reserva.id, matriculaAluno: "2026-0002", expiraEm: "2026-11-13T10:05:00.000Z" },
    });
  });

  test("[6.4] empréstimo já devolvido ou já cancelado é recusado, e nada muda", async () => {
    const { deps, mediator, repo, bibliotecaria, emprestimo, emprestar, cancelar } = await umEmprestimoDaAna();
    await cancelar(emprestimo.id);
    await expect(cancelar(emprestimo.id, 2)).rejects.toMatchObject({ code: "sem-emprestimo-ativo" });

    const devolvido = await emprestar("2026-0002", "EX-01");
    await mediator.send(criarDevolverExemplarHandler(deps), { codigoDeBarras: "EX-01" }, { principal: bibliotecaria });
    await expect(cancelar(devolvido.id, 2)).rejects.toMatchObject({
      code: "sem-emprestimo-ativo",
      detail: "Só um empréstimo ativo pode ser cancelado.",
    });
    expect(repo.emprestimos.get(devolvido.id)?.situacao).toBe("devolvido");
    expect(repo.cancelamentos.size).toBe(1);
  });

  test("[6.5] [6.9] sem motivo ou com versão defasada não cancela", async () => {
    const { repo, emprestimo, cancelar } = await umEmprestimoDaAna();
    await expect(cancelar(emprestimo.id, 1, "  ")).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "motivo", message: "informe por que o empréstimo está sendo cancelado" }],
    });
    await expect(cancelar(emprestimo.id, 7)).rejects.toMatchObject({ code: "version-conflict", currentVersion: 1 });
    expect(repo.emprestimos.get(emprestimo.id)?.situacao).toBe("ativo");
    expect(repo.cancelamentos.size).toBe(0);
  });

  test("[6.6] [6.7] empréstimo vencido é cancelado sem gerar multa e libera uma das 3 vagas do aluno", async () => {
    const { clock, repo, emprestimo, cadastrar, emprestar, cancelar, resumoDe } = await umEmprestimoDaAna();
    for (const codigo of ["EX-02", "EX-03", "EX-04"]) await cadastrar(codigo);
    await emprestar("2026-0001", "EX-02");
    await emprestar("2026-0001", "EX-03");
    await expect(emprestar("2026-0001", "EX-04")).rejects.toMatchObject({ code: "limite-de-emprestimos-atingido" });

    clock.setNow("2026-12-10T09:00:00.000Z"); // dez dias depois do vencimento, 30/11
    await cancelar(emprestimo.id);
    expect(repo.multas.size).toBe(0);
    expect((await resumoDe("2026-0001")).quantidadeEmprestimosAtivos).toBe(2);
    expect((await emprestar("2026-0001", "EX-04")).situacao).toBe("ativo");
  });

  test("[6.8] só a bibliotecária cancela: nem o próprio aluno do empréstimo pode", async () => {
    const { repo, emprestimo, cancelar } = await umEmprestimoDaAna();
    const ana = aPrincipal({ role: "aluno", matriculaAluno: "2026-0001" });
    await expect(cancelar(emprestimo.id, 1, MOTIVO, ana)).rejects.toMatchObject({ code: "forbidden" });
    expect(repo.emprestimos.get(emprestimo.id)?.situacao).toBe("ativo");
  });

  test("empréstimo que some entre o preparo e a transação é not-found", async () => {
    const { deps, mediator, repo, bibliotecaria, emprestimo } = await umEmprestimoDaAna();
    const acervo: CirculacaoDeps["acervo"] = {
      ...deps.acervo,
      buscarObra: async () => {
        repo.emprestimos.delete(emprestimo.id);
        return null;
      },
    };
    await expect(
      mediator.send(
        criarCancelarEmprestimoHandler({ ...deps, acervo }),
        { emprestimoId: emprestimo.id, motivo: MOTIVO, versao: 1 },
        { principal: bibliotecaria },
      ),
    ).rejects.toMatchObject({ code: "not-found", detail: "Empréstimo não encontrado." });
  });

  test("empréstimo inexistente é not-found, obra fora do Acervo não impede o cancelamento e vínculo perdido é internal-error", async () => {
    const { repo, obras, obra1, emprestimo, cancelar } = await umEmprestimoDaAna();
    await expect(cancelar(newUuidV7())).rejects.toMatchObject({ code: "not-found", detail: "Empréstimo não encontrado." });

    const exemplar = repo.exemplares.get(emprestimo.exemplarId)!;
    const aluno = repo.alunos.get(emprestimo.alunoId)!;
    repo.exemplares.delete(exemplar.id);
    await expect(cancelar(emprestimo.id)).rejects.toMatchObject({
      code: "internal-error",
      detail: "Registro vinculado ao empréstimo não encontrado.",
    });
    repo.exemplares.set(exemplar.id, exemplar);
    repo.alunos.delete(aluno.id);
    await expect(cancelar(emprestimo.id)).rejects.toMatchObject({ code: "internal-error" });
    repo.alunos.set(aluno.id, aluno);

    obras.delete(obra1.id);
    const resultado = await cancelar(emprestimo.id);
    expect(resultado.emprestimo.tituloObra).toBe("Obra não identificada");
  });
});

describe("Valor diário da multa (spec 003 História 7, ADR-0007 e ADR-0035)", () => {
  test("[7.1]-[7.4] consulta o valor padrão, ignora valor igual, atualiza com auditoria completa e recusa aluno e versão antiga", async () => {
    const { deps, mediator, audit } = buildTestHarness("2026-11-10T10:00:00.000Z");
    const consultarTabelaDeMulta = criarConsultarTabelaDeMultaHandler(deps);
    const atualizarTabelaDeMulta = criarAtualizarTabelaDeMultaHandler(deps);
    expect(consultarTabelaDeMulta.name).toBe("circulacao.consultar-tabela-de-multa");
    expect(consultarTabelaDeMulta.readOnly).toBe(true);
    expect(atualizarTabelaDeMulta.name).toBe("circulacao.atualizar-tabela-de-multa");

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const aluno = aPrincipal({ role: "aluno" });

    const inicial = await mediator.send(consultarTabelaDeMulta, {}, { principal: aluno });
    expect(inicial).toMatchObject({ id: "padrao", valorDiarioCentavos: 100, versao: 1 });
    await expect(mediator.send(consultarTabelaDeMulta, {}, { principal: bibliotecaria })).resolves.toEqual(inicial);

    await expect(
      mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 300, versao: 1 }, { principal: aluno }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Mesmo valor: não gera evento de auditoria nem altera a versão
    const eventosAntes = audit.events.length;
    const semMudanca = await mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 100, versao: 1 }, { principal: bibliotecaria });
    expect(semMudanca.versao).toBe(1);
    expect(audit.events).toHaveLength(eventosAntes);

    const atualizado = await mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 250, versao: 1 }, { principal: bibliotecaria });
    expect(atualizado).toMatchObject({ valorDiarioCentavos: 250, versao: 2, atualizadoEm: "2026-11-10T10:00:00.000Z" });
    expect(audit.events.at(-1)).toMatchObject({
      action: "tabela_de_multa.atualizada",
      resourceType: "tabela_de_multa",
      resourceId: "padrao",
      changes: { valorDiarioCentavos: { antes: 100, depois: 250 } },
    });

    await expect(
      mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 500, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });
  });
});
