import { resolve } from "node:path";
import type { ExemplarDevolvidoEventV1, ExemplarNovoReservadoEventV1 } from "@biblioteca/contract";
import { createManagedDatabase, type ManagedDatabase, Mediator, newUuidV7 } from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { aPrincipal } from "@biblioteca/core/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { InMemoryEnvioDeEmail } from "./aviso-adapters.ts";
import { criarAvisosFacadeEmProcesso } from "../publico/index.ts";
import { criarListarAvisosHandler } from "../fatias/listar-avisos/handler.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

describe("Integração SQL do módulo Avisos (idempotência e concorrência no PostgreSQL)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  test("[CS-001] [1.1] [1.2] duas entregas concorrentes em Promise.all para o mesmo reservaId enviam somente um e-mail", async () => {
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const mediator = new Mediator({ db: managed.db });
    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail);

    const reservaId = newUuidV7();
    const criarEvento = (): ExemplarDevolvidoEventV1 => ({
      eventoId: newUuidV7(),
      versaoEsquema: 1,
      ocorridoEm: "2026-11-10T15:00:00.000Z",
      exemplarId: newUuidV7(),
      codigoDeBarras: "BIB-2026-99",
      obraId: newUuidV7(),
      tituloObra: "Padrões de Arquitetura de Aplicações Corporativas",
      reservaAtendida: {
        reservaId,
        alunoId: newUuidV7(),
        matriculaAluno: "2026-0001",
        emailDestinatario: "ana@alu.edu.br",
        expiraEm: "2026-11-13T23:59:59.000Z",
      },
    });

    const [r1, r2] = await Promise.all([
      facade.tratarExemplarDevolvido(criarEvento()),
      facade.tratarExemplarDevolvido(criarEvento()),
    ]);

    const situacoes = [r1?.situacao, r2?.situacao].sort();
    expect(situacoes).toEqual(["enviado", "ignorado"]);
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(1);
    expect(envioDeEmail.mensagensEnviadas[0]?.chaveDeIdempotencia).toBe(`res-${reservaId}`);

    const listarAvisos = criarListarAvisosHandler();
    const listados = await mediator.send(
      listarAvisos,
      { matriculaAluno: "2026-0001", limit: 20 },
      { principal: aPrincipal({ role: "aluno", matriculaAluno: "2026-0001" }) },
    );
    expect(listados.items).toHaveLength(1);
  });

  test("[5.2] [CS-003] spec 006: duas entregas concorrentes do mesmo ExemplarNovoReservado v1 em Promise.all enviam um só e-mail", async () => {
    const envioDeEmail = new InMemoryEnvioDeEmail();
    const mediator = new Mediator({ db: managed.db });
    const facade = criarAvisosFacadeEmProcesso(mediator, envioDeEmail);

    const reservaId = newUuidV7();
    const evento: ExemplarNovoReservadoEventV1 = {
      eventoId: newUuidV7(),
      versaoEsquema: 1,
      ocorridoEm: "2026-12-21T10:00:00.000Z",
      exemplarId: newUuidV7(),
      codigoDeBarras: "AQ-2026-01",
      obraId: newUuidV7(),
      tituloObra: "Sistemas Operacionais Modernos",
      reservaAtendida: {
        reservaId,
        alunoId: newUuidV7(),
        matriculaAluno: "2026-0002",
        emailDestinatario: "bruno@alu.edu.br",
        expiraEm: "2026-12-24T10:00:00.000Z",
      },
    };

    const [r1, r2] = await Promise.all([facade.tratarExemplarNovoReservado(evento), facade.tratarExemplarNovoReservado(evento)]);

    expect([r1.situacao, r2.situacao].sort()).toEqual(["enviado", "ignorado"]);
    expect(envioDeEmail.mensagensEnviadas).toHaveLength(1);
    expect(envioDeEmail.mensagensEnviadas[0]?.chaveDeIdempotencia).toBe(`res-${reservaId}`);
    expect(envioDeEmail.mensagensEnviadas[0]?.assunto).toBe("Exemplar novo reservado para você: Sistemas Operacionais Modernos");

    const listados = await mediator.send(
      criarListarAvisosHandler(),
      { matriculaAluno: "2026-0002", limit: 20 },
      { principal: aPrincipal({ role: "aluno", matriculaAluno: "2026-0002" }) },
    );
    expect(listados.items).toHaveLength(1);
    expect(listados.items[0]?.chaveDeIdempotencia).toBe(`res-${reservaId}`);
  });
});
