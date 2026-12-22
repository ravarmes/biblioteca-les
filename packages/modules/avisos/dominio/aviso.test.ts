import { describe, expect, test } from "vitest";
import { formatarChaveDeIdempotenciaDaReserva, montarAvisoDeExemplarNovoReservado, montarAvisoDeReservaPronta } from "./aviso.ts";

describe("Domínio de Avisos (spec 004, ADR-0008, ADR-0024)", () => {
  test("[1.1] [1.2] gera chave idempotente res-<reservaId> e texto em pt-BR quando há reserva", () => {
    const reservaId = "0193b2c0-0000-7000-8000-000000000777";
    expect(formatarChaveDeIdempotenciaDaReserva(reservaId)).toBe(`res-${reservaId}`);

    const semReserva = montarAvisoDeReservaPronta({
      eventoId: "0193b2c0-0000-7000-8000-000000000001",
      versaoEsquema: 1,
      ocorridoEm: "2026-11-10T10:00:00Z",
      exemplarId: "0193b2c0-0000-7000-8000-000000000002",
      codigoDeBarras: "LIB-001",
      obraId: "0193b2c0-0000-7000-8000-000000000003",
      tituloObra: "Estruturas de Dados",
      reservaAtendida: null,
    });
    expect(semReserva).toBeNull();

    const montado = montarAvisoDeReservaPronta({
      eventoId: "0193b2c0-0000-7000-8000-000000000001",
      versaoEsquema: 1,
      ocorridoEm: "2026-11-10T10:00:00Z",
      exemplarId: "0193b2c0-0000-7000-8000-000000000002",
      codigoDeBarras: "LIB-001",
      obraId: "0193b2c0-0000-7000-8000-000000000003",
      tituloObra: "Estruturas de Dados",
      reservaAtendida: {
        reservaId,
        alunoId: "0193b2c0-0000-7000-8000-000000000004",
        matriculaAluno: "2026-0001",
        emailDestinatario: "aluno@alu.edu.br",
        expiraEm: "2026-11-13T10:00:00Z",
      },
    });
    expect(montado).not.toBeNull();
    expect(montado!.chaveDeIdempotencia).toBe(`res-${reservaId}`);
    expect(montado!.assunto).toContain("Estruturas de Dados");
    expect(montado!.corpo).toContain("LIB-001");
  });
});

describe("Aviso de exemplar novo reservado (spec 006 História 5, ADR-0031)", () => {
  const reservaId = "0193b2c0-0000-7000-8000-000000000777";
  const evento = {
    eventoId: "0193b2c0-0000-7000-8000-000000000011",
    versaoEsquema: 1 as const,
    ocorridoEm: "2026-12-21T10:00:00.000Z",
    exemplarId: "0193b2c0-0000-7000-8000-000000000012",
    codigoDeBarras: "AQ-0001",
    obraId: "0193b2c0-0000-7000-8000-000000000013",
    tituloObra: "Estruturas de Dados",
    reservaAtendida: {
      reservaId,
      alunoId: "0193b2c0-0000-7000-8000-000000000014",
      matriculaAluno: "2026-0001",
      emailDestinatario: "aluno@alu.edu.br",
      expiraEm: "2026-12-24T10:00:00.000Z",
    },
  };

  test("[5.1] o texto diz que chegou um exemplar novo, com título, código e prazo, e nunca que foi devolvido", () => {
    const aviso = montarAvisoDeExemplarNovoReservado(evento, "2026-12-21T10:00:01.000Z");

    expect(aviso.assunto).toBe("Exemplar novo reservado para você: Estruturas de Dados");
    expect(aviso.corpo).toContain("exemplar novo");
    expect(aviso.corpo).toContain('"Estruturas de Dados"');
    expect(aviso.corpo).toContain("código AQ-0001");
    expect(aviso.corpo).toContain("até 2026-12-24T10:00:00.000Z");
    expect(aviso.corpo).toContain("2026-0001");
    expect(`${aviso.assunto} ${aviso.corpo}`).not.toMatch(/devolvid/i);
  });

  test("[5.1] [5.2] usa a chave res-<reservaId>, a mesma do aviso de devolução, e copia do evento os dados do despacho", () => {
    const aviso = montarAvisoDeExemplarNovoReservado(evento, "2026-12-21T10:00:01.000Z");

    expect(aviso.chaveDeIdempotencia).toBe(`res-${reservaId}`);
    expect(aviso.chaveDeIdempotencia).toBe(formatarChaveDeIdempotenciaDaReserva(reservaId));
    expect(aviso).toMatchObject({
      eventoId: evento.eventoId,
      reservaId,
      obraId: evento.obraId,
      tituloObra: "Estruturas de Dados",
      alunoId: evento.reservaAtendida.alunoId,
      matriculaAluno: "2026-0001",
      emailDestinatario: "aluno@alu.edu.br",
      situacao: "enviado",
      criadoEm: "2026-12-21T10:00:01.000Z",
    });
    expect(aviso.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
