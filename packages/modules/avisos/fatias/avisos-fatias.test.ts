import type { ExemplarDevolvidoEventV1, ExemplarNovoReservadoEventV1 } from "@biblioteca/contract";
import { newUuidV7 } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { AVISOS_SCOPE } from "../dominio/aviso-ports.ts";
import { InMemoryAvisoRepository, InMemoryEnvioDeEmail } from "../infraestrutura/aviso-adapters.ts";
import { criarAvisosFacadeEmProcesso } from "../publico/index.ts";
import { criarEnviarAvisoDeExemplarNovoHandler } from "./enviar-aviso-de-exemplar-novo/handler.ts";
import { criarEnviarAvisoHandler } from "./enviar-aviso/handler.ts";
import { criarListarAvisosHandler } from "./listar-avisos/handler.ts";

function umEventoExemplarDevolvido(overrides: Partial<ExemplarDevolvidoEventV1> = {}): ExemplarDevolvidoEventV1 {
  return {
    eventoId: overrides.eventoId ?? newUuidV7(),
    versaoEsquema: 1,
    ocorridoEm: "2026-11-10T14:00:00.000Z",
    exemplarId: overrides.exemplarId ?? "0193b2c0-0000-7000-8000-000000000101",
    codigoDeBarras: overrides.codigoDeBarras ?? "EX-001",
    obraId: overrides.obraId ?? "0193b2c0-0000-7000-8000-000000000201",
    tituloObra: overrides.tituloObra ?? "Domain-Driven Design",
    reservaAtendida:
      overrides.reservaAtendida !== undefined
        ? overrides.reservaAtendida
        : {
            reservaId: "0193b2c0-0000-7000-8000-000000000301",
            alunoId: "0193b2c0-0000-7000-8000-000000000401",
            matriculaAluno: "2026-0001",
            emailDestinatario: "ana@alu.edu.br",
            expiraEm: "2026-11-13T23:59:59.000Z",
          },
  };
}

function umEventoExemplarNovoReservado(overrides: Partial<ExemplarNovoReservadoEventV1> = {}): ExemplarNovoReservadoEventV1 {
  return {
    eventoId: overrides.eventoId ?? newUuidV7(),
    versaoEsquema: 1,
    ocorridoEm: "2026-12-21T10:00:00.000Z",
    exemplarId: overrides.exemplarId ?? "0193b2c0-0000-7000-8000-000000000111",
    codigoDeBarras: overrides.codigoDeBarras ?? "AQ-0001",
    obraId: overrides.obraId ?? "0193b2c0-0000-7000-8000-000000000201",
    tituloObra: overrides.tituloObra ?? "Domain-Driven Design",
    reservaAtendida: overrides.reservaAtendida ?? {
      reservaId: "0193b2c0-0000-7000-8000-000000000301",
      alunoId: "0193b2c0-0000-7000-8000-000000000401",
      matriculaAluno: "2026-0001",
      emailDestinatario: "ana@alu.edu.br",
      expiraEm: "2026-12-24T10:00:00.000Z",
    },
  };
}

describe("Fatias do módulo Avisos (spec 004)", () => {
  test("define AVISOS_SCOPE como mod_avisos no schema avisos", () => {
    expect(AVISOS_SCOPE).toEqual({ role: "mod_avisos", searchPath: "avisos" });
  });

  test("[1.1] [1.2] envia e-mail único na primeira entrega e marca ignorado na reentrega do mesmo reservaId", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator, audit } = createInMemoryMediator();
    const envio = criarEnviarAvisoHandler(envioDeEmail, () => repo);
    expect(envio.name).toBe("avisos.enviar-aviso");

    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail, () => repo);

    const primeiro = await facade.tratarExemplarDevolvido(umEventoExemplarDevolvido());
    expect(primeiro).not.toBeNull();
    expect(primeiro?.situacao).toBe("enviado");
    expect(primeiro?.chaveDeIdempotencia).toBe("res-0193b2c0-0000-7000-8000-000000000301");
    expect(primeiro?.corpo).toContain("2026-0001");
    expect(primeiro?.corpo).toContain("EX-001");
    expect(primeiro?.corpo).toContain("2026-11-13T23:59:59.000Z");
    expect(envioDeEmail.mensagensEnviadas).toEqual([
      {
        para: "ana@alu.edu.br",
        assunto: "Exemplar reservado disponível: Domain-Driven Design",
        corpo: primeiro?.corpo,
        chaveDeIdempotencia: "res-0193b2c0-0000-7000-8000-000000000301",
      },
    ]);
    expect(audit.events.at(-1)).toMatchObject({
      action: "aviso.enviado",
      resourceType: "aviso",
      resourceId: primeiro?.id,
      changes: {
        reservaId: "0193b2c0-0000-7000-8000-000000000301",
        chaveDeIdempotencia: "res-0193b2c0-0000-7000-8000-000000000301",
        emailDestinatario: "ana@alu.edu.br",
      },
    });

    // Reentrega com novo eventoId, mas mesmo reservaId -> idempotente sem segundo e-mail
    const segundo = await facade.tratarExemplarDevolvido(umEventoExemplarDevolvido({ eventoId: newUuidV7() }));
    expect(segundo?.situacao).toBe("ignorado");
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(1);
    expect(audit.events).toHaveLength(1);
  });

  test("[1.1] ignora ExemplarDevolvido quando reservaAtendida é null e rejeita versaoEsquema != 1", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator } = createInMemoryMediator();
    const envio = criarEnviarAvisoHandler(envioDeEmail, () => repo);

    const semReserva = await mediator.send(envio, umEventoExemplarDevolvido({ reservaAtendida: null }));
    expect(semReserva).toBeNull();
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(0);

    const versaoInvalida = { ...umEventoExemplarDevolvido(), versaoEsquema: 2 } as unknown as ExemplarDevolvidoEventV1;
    await expect(mediator.send(envio, versaoInvalida)).rejects.toMatchObject({ code: "validation-error" });
  });

  test("[2.1] [2.2] aluno vê apenas próprios avisos, bloqueia aluno sem matrícula ou matrícula alheia e bibliotecária lista tudo", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator } = createInMemoryMediator();
    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail, () => repo);
    const listarAvisos = criarListarAvisosHandler(() => repo);
    expect(listarAvisos.name).toBe("avisos.listar-avisos");
    expect(listarAvisos.readOnly).toBe(true);

    await facade.tratarExemplarDevolvido(umEventoExemplarDevolvido());
    await facade.tratarExemplarDevolvido(
      umEventoExemplarDevolvido({
        reservaAtendida: {
          reservaId: "0193b2c0-0000-7000-8000-000000000302",
          alunoId: "0193b2c0-0000-7000-8000-000000000402",
          matriculaAluno: "2026-0002",
          emailDestinatario: "bruno@alu.edu.br",
          expiraEm: "2026-11-13T23:59:59.000Z",
        },
      }),
    );

    const alunoSemMatricula = aPrincipal({ role: "aluno", matriculaAluno: null });
    await expect(mediator.send(listarAvisos, { limit: 20 }, { principal: alunoSemMatricula })).rejects.toMatchObject({
      code: "forbidden",
    });

    const ana = aPrincipal({ role: "aluno", matriculaAluno: "2026-0001" });
    const avisosDaAna = await mediator.send(listarAvisos, { limit: 20 }, { principal: ana });
    expect(avisosDaAna.items).toHaveLength(1);
    expect(avisosDaAna.items[0]?.matriculaAluno).toBe("2026-0001");

    const avisosDaAnaPelaMatricula = await mediator.send(
      listarAvisos,
      { matriculaAluno: "2026-0001", limit: 20 },
      { principal: ana },
    );
    expect(avisosDaAnaPelaMatricula.items).toHaveLength(1);

    await expect(
      mediator.send(listarAvisos, { matriculaAluno: "2026-0002", limit: 20 }, { principal: ana }),
    ).rejects.toMatchObject({ code: "forbidden" });

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const todosOsAvisos = await mediator.send(listarAvisos, { limit: 20 }, { principal: bibliotecaria });
    expect(todosOsAvisos.items).toHaveLength(2);

    const filtradosDaBibliotecaria = await mediator.send(
      listarAvisos,
      { matriculaAluno: "2026-0002", limit: 20 },
      { principal: bibliotecaria },
    );
    expect(filtradosDaBibliotecaria.items).toHaveLength(1);
    expect(filtradosDaBibliotecaria.items[0]?.emailDestinatario).toBe("bruno@alu.edu.br");
  });
});

describe("Aviso de exemplar novo reservado: AvisosFacade.tratarExemplarNovoReservado (spec 006 História 5)", () => {
  test("[5.1] na primeira entrega grava res-<reservaId> como enviado, envia um e-mail de exemplar novo e audita aviso.enviado", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator, audit } = createInMemoryMediator();
    const envio = criarEnviarAvisoDeExemplarNovoHandler(envioDeEmail, () => repo);
    expect(envio.name).toBe("avisos.enviar-aviso-de-exemplar-novo");
    expect(envio.scope).toEqual(AVISOS_SCOPE);

    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail, () => repo);
    const evento = umEventoExemplarNovoReservado();
    const primeiro = await facade.tratarExemplarNovoReservado(evento);

    expect(primeiro.situacao).toBe("enviado");
    expect(primeiro.chaveDeIdempotencia).toBe("res-0193b2c0-0000-7000-8000-000000000301");
    expect(primeiro.eventoId).toBe(evento.eventoId);
    expect(repo.porChave.get("res-0193b2c0-0000-7000-8000-000000000301")).toMatchObject({
      situacao: "enviado",
      reservaId: "0193b2c0-0000-7000-8000-000000000301",
      matriculaAluno: "2026-0001",
    });
    expect(envioDeEmail.mensagensEnviadas).toEqual([
      {
        para: "ana@alu.edu.br",
        assunto: "Exemplar novo reservado para você: Domain-Driven Design",
        corpo: primeiro.corpo,
        chaveDeIdempotencia: "res-0193b2c0-0000-7000-8000-000000000301",
      },
    ]);
    expect(primeiro.corpo).toContain("exemplar novo");
    expect(primeiro.corpo).toContain("AQ-0001");
    expect(primeiro.corpo).toContain("2026-12-24T10:00:00.000Z");
    expect(primeiro.corpo).not.toMatch(/devolvid/i);
    expect(audit.events).toEqual([
      expect.objectContaining({
        action: "aviso.enviado",
        resourceType: "aviso",
        resourceId: primeiro.id,
        changes: {
          reservaId: "0193b2c0-0000-7000-8000-000000000301",
          chaveDeIdempotencia: "res-0193b2c0-0000-7000-8000-000000000301",
          emailDestinatario: "ana@alu.edu.br",
        },
      }),
    ]);
  });

  test("[5.2] a reentrega com outro eventoId devolve ignorado e o total de envios continua 1", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator, audit } = createInMemoryMediator();
    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail, () => repo);

    await facade.tratarExemplarNovoReservado(umEventoExemplarNovoReservado());
    const deNovo = await facade.tratarExemplarNovoReservado(umEventoExemplarNovoReservado({ eventoId: newUuidV7() }));

    expect(deNovo.situacao).toBe("ignorado");
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(1);
    expect(repo.porChave.size).toBe(1);
    expect(audit.events).toHaveLength(1);
  });

  test("[5.2] [ADR-0024] a reserva já avisada pela devolução não recebe um segundo e-mail pelo exemplar novo", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator } = createInMemoryMediator();
    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail, () => repo);

    const porDevolucao = await facade.tratarExemplarDevolvido(umEventoExemplarDevolvido());
    expect(porDevolucao?.situacao).toBe("enviado");
    const porExemplarNovo = await facade.tratarExemplarNovoReservado(umEventoExemplarNovoReservado());

    expect(porExemplarNovo.situacao).toBe("ignorado");
    expect(porExemplarNovo.chaveDeIdempotencia).toBe(porDevolucao?.chaveDeIdempotencia);
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(1);
    expect(envioDeEmail.mensagensEnviadas[0]?.assunto).toBe("Exemplar reservado disponível: Domain-Driven Design");
  });

  test("[5.1] recusa ExemplarNovoReservado fora do contrato v1 (versaoEsquema 2 ou campo extra) sem gravar nem enviar", async () => {
    const repo = new InMemoryAvisoRepository();
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const { mediator } = createInMemoryMediator();
    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail, () => repo);

    const v2 = { ...umEventoExemplarNovoReservado(), versaoEsquema: 2 } as unknown as ExemplarNovoReservadoEventV1;
    await expect(facade.tratarExemplarNovoReservado(v2)).rejects.toMatchObject({ code: "validation-error" });
    const extra = { ...umEventoExemplarNovoReservado(), origem: "aquisicao" } as unknown as ExemplarNovoReservadoEventV1;
    await expect(facade.tratarExemplarNovoReservado(extra)).rejects.toMatchObject({ code: "validation-error" });

    expect(repo.porChave.size).toBe(0);
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(0);
  });
});
