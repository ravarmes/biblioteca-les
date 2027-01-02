import type { ExemplarDevolvidoEventV1, ReservaDto, ResumoInternoDaObra } from "@biblioteca/contract";
import { newUuidV7, type UseCase } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { FixedClock } from "../../dominio/objetos-de-valor.ts";
import { CalendarioConformistaClient } from "../../infraestrutura/calendario-client.ts";
import { InMemoryCirculacaoRepository } from "../../infraestrutura/in-memory-circulacao-repo.ts";
import { InMemoryTabelaDeMultaRepository } from "../../infraestrutura/tabela-de-multa-repository.ts";
import { InMemorySecretaria } from "../../infraestrutura/tradutor-da-secretaria.ts";
import { criarIncluirExemplarHandler } from "../incluir-exemplar/handler.ts";
import type { CirculacaoDeps } from "../compartilhado.ts";
import { criarIncluirDevolucaoHandler } from "../incluir-devolucao/handler.ts";
import { criarIncluirEmprestimoHandler } from "../incluir-emprestimo/handler.ts";
import { criarIncluirReservaHandler } from "../incluir-reserva/handler.ts";
import { criarRetirarExemplarReservadoHandler } from "../retirar-exemplar-reservado/handler.ts";
import { criarCancelarReservaHandler } from "./handler.ts";

const ANA = "2026-0001";
const BRUNO = "2026-0002";
const DIEGO = "2026-0004";
const bibliotecaria = aPrincipal({ role: "bibliotecaria" });

/** Obra com um exemplar, emprestado ao Diego; Ana e Bruno reservam depois, nesta ordem. */
async function umaObraComFila() {
  const repo = new InMemoryCirculacaoRepository();
  const clock = new FixedClock("2026-11-10T10:00:00.000Z");
  const avisados: ExemplarDevolvidoEventV1[] = [];
  const obra: ResumoInternoDaObra = {
    id: newUuidV7(),
    titulo: "Domain-Driven Design",
    autores: ["Eric Evans"],
    assunto: "Arquitetura de Software",
    isbn: null,
  };
  const secretaria = new InMemorySecretaria();
  const deps: CirculacaoDeps = {
    acervo: {
      buscarObra: async (id) => (id === obra.id ? obra : null),
      buscarObrasPorIds: async () => new Map([[obra.id, obra]]),
    },
    avisos: {
      tratarExemplarDevolvido: async (evento) => {
        avisados.push(evento);
        return null;
      },
      tratarExemplarNovoReservado: async () => {
        throw new Error("nenhum exemplar novo neste teste");
      },
    },
    secretaria,
    calendario: new CalendarioConformistaClient(),
    clock,
    repositoryFor: () => repo,
    tabelaDeMultaRepositoryFor: () => new InMemoryTabelaDeMultaRepository(),
  };
  secretaria.definirRegistroBruto({
    ra: DIEGO,
    nome_civil: "Diego Almeida",
    sit_matricula: "MATRICULADO",
    cod_curso: "CC-01",
    email_institucional: "diego@alu.edu.br",
  });
  const { mediator, audit } = createInMemoryMediator();
  const enviar = <I, O, P>(handler: UseCase<I, O, P>, input: I, principal = bibliotecaria) =>
    mediator.send(handler, input, { principal });

  await enviar(criarIncluirExemplarHandler(deps), { obraId: obra.id, codigoDeBarras: "DDD-01" });
  await enviar(criarIncluirEmprestimoHandler(deps), { matriculaAluno: DIEGO, codigoDeBarras: "DDD-01" });

  const reservar = (matriculaAluno: string) => enviar(criarIncluirReservaHandler(deps), { obraId: obra.id, matriculaAluno });
  const reservaDaAna = await reservar(ANA);
  clock.setNow("2026-11-10T10:05:00.000Z");
  const reservaDoBruno = await reservar(BRUNO);

  return {
    deps,
    repo,
    audit,
    avisados,
    reservar,
    reservaDaAna,
    reservaDoBruno,
    devolver: () => enviar(criarIncluirDevolucaoHandler(deps), { codigoDeBarras: "DDD-01" }),
    retirar: (reservaId: string, versao: number) => enviar(criarRetirarExemplarReservadoHandler(deps), { reservaId, versao }),
    cancelar: (reserva: Pick<ReservaDto, "id" | "versao">, principal = bibliotecaria) =>
      enviar(criarCancelarReservaHandler(deps), { reservaId: reserva.id, versao: reserva.versao }, principal),
    alunoDe: (matriculaAluno: string | null) => aPrincipal({ role: "aluno", matriculaAluno }),
    exemplar: () => [...repo.exemplares.values()][0]!,
  };
}

describe("Cancelar reserva (spec 003 História 8)", () => {
  test("[8.1] o aluno desiste ainda na fila: a reserva sai da fila, o exemplar não muda e quem vem depois é o próximo atendido", async () => {
    const h = await umaObraComFila();
    expect(criarCancelarReservaHandler(h.deps).name).toBe("circulacao.cancelar-reserva");
    const exemplarAntes = h.exemplar();

    const resultado = await h.cancelar(h.reservaDaAna, h.alunoDe(ANA));
    expect(resultado).toEqual({
      reservaCancelada: { ...h.reservaDaAna, situacao: "cancelada", versao: 2 },
      exemplar: null,
      reservaPromovida: null,
    });
    expect(h.exemplar()).toBe(exemplarAntes);
    expect(h.repo.reservas.get(h.reservaDoBruno.id)).toMatchObject({ situacao: "aguardando", versao: 1 });
    expect(h.avisados).toHaveLength(0);
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "reserva.cancelada",
      resourceType: "reserva",
      resourceId: h.reservaDaAna.id,
      changes: {
        situacao: { antes: "aguardando", depois: "cancelada" },
        codigoDeBarras: null,
        situacaoExemplar: null,
        reservaPromovidaId: null,
      },
    });

    expect((await h.devolver()).reservaAtendida?.id).toBe(h.reservaDoBruno.id);
  });

  test("[8.2] cancelada já pronta e com fila, o exemplar continua separado, agora para a próxima, que tem 3 dias e é avisada", async () => {
    const h = await umaObraComFila();
    await h.devolver();
    h.avisados.length = 0;

    const resultado = await h.cancelar({ id: h.reservaDaAna.id, versao: 2 });
    expect(resultado.reservaCancelada).toMatchObject({ situacao: "cancelada", versao: 3, matriculaAluno: ANA });
    expect(resultado.exemplar).toMatchObject({ codigoDeBarras: "DDD-01", situacao: "reservado", tituloObra: "Domain-Driven Design" });
    expect(resultado.reservaPromovida).toMatchObject({
      id: h.reservaDoBruno.id,
      matriculaAluno: BRUNO,
      situacao: "pronta",
      codigoDeBarrasAtribuido: "DDD-01",
      expiraEm: "2026-11-13T10:05:00.000Z",
    });
    expect(h.avisados.map((evento) => evento.reservaAtendida?.reservaId)).toEqual([h.reservaDoBruno.id]);
    expect(h.audit.events.at(-1)?.changes).toEqual({
      situacao: { antes: "pronta", depois: "cancelada" },
      codigoDeBarras: "DDD-01",
      situacaoExemplar: "reservado",
      reservaPromovidaId: h.reservaDoBruno.id,
    });
  });

  test("[8.3] cancelada já pronta e sem mais ninguém na fila, o exemplar volta a disponível e ninguém é avisado", async () => {
    const h = await umaObraComFila();
    await h.cancelar(h.reservaDoBruno);
    await h.devolver();
    h.avisados.length = 0;

    const resultado = await h.cancelar({ id: h.reservaDaAna.id, versao: 2 }, h.alunoDe(ANA));
    expect(resultado.exemplar).toMatchObject({ codigoDeBarras: "DDD-01", situacao: "disponivel" });
    expect(resultado.reservaPromovida).toBeNull();
    expect(h.exemplar().situacao).toBe("disponivel");
    expect(h.avisados).toHaveLength(0);
  });

  test("[8.4] reserva já retirada ou já cancelada é recusada, e nada muda", async () => {
    const h = await umaObraComFila();
    await h.devolver();
    await h.retirar(h.reservaDaAna.id, 2);
    await expect(h.cancelar({ id: h.reservaDaAna.id, versao: 3 })).rejects.toMatchObject({ code: "situacao-do-exemplar-invalida" });
    expect(h.repo.reservas.get(h.reservaDaAna.id)?.situacao).toBe("concluida");
    expect(h.exemplar().situacao).toBe("emprestado");

    await h.cancelar(h.reservaDoBruno);
    await expect(h.cancelar({ id: h.reservaDoBruno.id, versao: 2 })).rejects.toMatchObject({ code: "situacao-do-exemplar-invalida" });
  });

  test("[8.5] o aluno só cancela a própria reserva; conta de aluno sem matrícula não cancela nenhuma", async () => {
    const h = await umaObraComFila();
    for (const principal of [h.alunoDe(BRUNO), h.alunoDe(null)]) {
      await expect(h.cancelar(h.reservaDaAna, principal)).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(h.repo.reservas.get(h.reservaDaAna.id)?.situacao).toBe("aguardando");
    await expect(h.cancelar({ id: newUuidV7(), versao: 1 }, h.alunoDe(ANA))).rejects.toMatchObject({ code: "not-found" });
  });

  test("[8.6] versão antiga da reserva não cancela", async () => {
    const h = await umaObraComFila();
    await h.devolver();
    await expect(h.cancelar(h.reservaDaAna)).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });
    expect(h.repo.reservas.get(h.reservaDaAna.id)?.situacao).toBe("pronta");
  });

  test("[8.7] quem cancelou pode reservar a mesma obra de novo, no fim da fila", async () => {
    const h = await umaObraComFila();
    await h.cancelar(h.reservaDaAna);
    const outra = await h.reservar(ANA);
    expect(outra).toMatchObject({ situacao: "aguardando", matriculaAluno: ANA });
    expect((await h.devolver()).reservaAtendida?.id).toBe(h.reservaDoBruno.id);
  });

  test("reservar e liberar exemplar seguram a fila da obra antes de ler, para não deixar reserva esperando com exemplar disponível", async () => {
    const h = await umaObraComFila();
    const ordem: string[] = [];
    const { contarPorObra, buscarProximaReservaDaFila } = h.repo;
    h.repo.bloquearFilaDaObra = async (obraId?: string) => void ordem.push(`segura ${obraId}`);
    h.repo.contarPorObra = async (obraId) => (ordem.push("conta"), contarPorObra.call(h.repo, obraId));
    h.repo.buscarProximaReservaDaFila = async (obraId) => (ordem.push("lê a fila"), buscarProximaReservaDaFila.call(h.repo, obraId));
    const segura = `segura ${h.reservaDaAna.obraId}`;

    await h.cancelar(h.reservaDaAna);
    expect(ordem).toEqual([]);
    await h.reservar(ANA);
    expect(ordem.splice(0)).toEqual([segura, "conta"]);
    await h.devolver();
    expect(ordem.splice(0)).toEqual([segura, "lê a fila"]);
    await h.cancelar({ id: h.reservaDoBruno.id, versao: 2 });
    expect(ordem.splice(0)).toEqual([segura, "lê a fila"]);
  });

  test("reserva que some entre o preparo e a transação é not-found, e vínculo perdido é internal-error", async () => {
    const h = await umaObraComFila();
    await h.devolver();
    h.repo.exemplares.clear();
    await expect(h.cancelar({ id: h.reservaDaAna.id, versao: 2 })).rejects.toMatchObject({ code: "internal-error" });

    const outro = await umaObraComFila();
    const buscar = outro.repo.buscarReservaPorId.bind(outro.repo);
    let leituras = 0;
    outro.repo.buscarReservaPorId = async (id) => (++leituras > 1 ? null : buscar(id));
    await expect(outro.cancelar(outro.reservaDaAna)).rejects.toMatchObject({ code: "not-found" });
  });
});
