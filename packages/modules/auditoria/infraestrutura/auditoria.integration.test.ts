import { resolve } from "node:path";
import {
  createManagedDatabase,
  type ManagedDatabase,
  Mediator,
  runInUnitOfWork,
  writeAuditEvents,
} from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { aPrincipal } from "@biblioteca/core/testing";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { AUDITORIA_READER_SCOPE } from "../dominio/consulta-de-auditoria.ts";
import { criarListarEventosDeAuditoriaHandler } from "../fatias/listar-eventos-de-auditoria/handler.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

describe("Integração SQL do módulo Auditoria (role auditoria_reader somente leitura)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  test("[2.1] [2.2] [2.3] auditoria_reader lê eventos paginados e é barrada ao tentar INSERT em auditoria.eventos", async () => {
    const mediator = new Mediator({ db: managed.db });
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const aluno = aPrincipal({ role: "aluno" });

    // Grava três eventos simulando módulos autorizados
    await runInUnitOfWork(managed.db, { role: "mod_configuracao", searchPath: "configuracao" }, async (trx) => {
      await writeAuditEvents(trx, [
        { action: "obra.catalogada", resourceType: "obra", resourceId: "w1", actorId: bibliotecaria.userId, actorRole: "bibliotecaria" },
        {
          action: "tabela_de_multa.atualizada",
          resourceType: "tabela_de_multa",
          resourceId: "padrao",
          actorId: bibliotecaria.userId,
          actorRole: "bibliotecaria",
          changes: { valorDiarioCentavos: { antes: 100, depois: 250 } },
        },
        { action: "emprestimo.criado", resourceType: "emprestimo", resourceId: "l1", actorId: bibliotecaria.userId, actorRole: "bibliotecaria" },
      ]);
    });

    // Aluno recebe forbidden e Mediator grava authz.denied sem falhar mesmo com scope auditoria_reader
    const handler = criarListarEventosDeAuditoriaHandler();
    await expect(mediator.send(handler, { limit: 20 }, { principal: aluno })).rejects.toMatchObject({
      code: "forbidden",
    });

    // Bibliotecária lista ordenando id DESC e paginando por cursor
    const page1 = await mediator.send(handler, { limit: 2 }, { principal: bibliotecaria });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();

    const page2 = await mediator.send(handler, { limit: 2, cursor: page1.nextCursor! }, { principal: bibliotecaria });
    expect(page2.items.length).toBeGreaterThanOrEqual(2);
    const vistos = new Set(page1.items.map((e) => e.id));
    expect(page2.items.some((e) => vistos.has(e.id))).toBe(false);

    // Verifica que filtro por ação funciona no SQL real
    const filtered = await mediator.send(
      handler,
      { acao: "tabela_de_multa.atualizada", resultado: "sucesso", limit: 20 },
      { principal: bibliotecaria },
    );
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0]?.alteracoes).toEqual({ valorDiarioCentavos: { antes: 100, depois: 250 } });

    // Prova que o PostgreSQL recusa INSERT sob auditoria_reader
    await expect(
      runInUnitOfWork(managed.db, AUDITORIA_READER_SCOPE, async (trx) => {
        await sql`
          INSERT INTO auditoria.eventos (id, request_id, acao, tipo_recurso, resultado)
          VALUES (gen_random_uuid(), 'req-bad', 'fake.action', 'fake', 'sucesso')
        `.execute(trx);
      }),
    ).rejects.toThrow();
  });
});
