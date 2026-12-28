import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createManagedDatabase, type ManagedDatabase } from "../database.ts";
import { runInUnitOfWork } from "../unit-of-work.ts";
import { getMigrationStatus, migrateDatabase } from "./migrator.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../../contracts/db/migrations");

describe("Runner de migrations e fronteira entre schemas no PostgreSQL (ADR-0016, ADR-0018)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
  });

  afterAll(async () => {
    await managed.close();
  });

  test("aplica 0001..0008 em banco limpo, é idempotente na segunda execução e relata status sem pendências", async () => {
    const before = await getMigrationStatus(managed, MIGRATIONS_DIR);
    expect(before.applied).toEqual([]);
    expect(before.pending).toEqual(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008"]);

    const first = await migrateDatabase(managed, MIGRATIONS_DIR);
    expect(first.map((m) => m.version)).toEqual(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008"]);

    const second = await migrateDatabase(managed, MIGRATIONS_DIR);
    expect(second).toEqual([]);

    const after = await getMigrationStatus(managed, MIGRATIONS_DIR);
    expect(after).toEqual({
      applied: ["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008"],
      pending: [],
      errors: [],
    });
  });

  test("detecta adulteração de checksum em migration já aplicada", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bib-mig-"));
    try {
      cpSync(MIGRATIONS_DIR, dir, { recursive: true });
      writeFileSync(join(dir, "0002_acervo.sql"), "-- adulterado\nSELECT 1;\n", "utf8");
      await expect(migrateDatabase(managed, dir)).rejects.toThrow(/checksum/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("PostgreSQL recusa acesso cruzado entre schemas de módulos e escrita pela role auditoria_reader", async () => {
    // Em PostgreSQL/PGlite, `SET LOCAL ROLE mod_circulacao` rebaixa privilégios mesmo partindo do superusuário.
    await expect(
      runInUnitOfWork(managed.db, { role: "mod_circulacao", searchPath: "circulacao" }, async (trx) => {
        await sql`SELECT count(*) FROM acervo.obras`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      runInUnitOfWork(managed.db, { role: "mod_acervo", searchPath: "acervo" }, async (trx) => {
        await sql`SELECT count(*) FROM circulacao.emprestimos`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      runInUnitOfWork(managed.db, { role: "auditoria_reader", searchPath: "auditoria" }, async (trx) => {
        await sql`
          INSERT INTO auditoria.eventos (id, request_id, acao, tipo_recurso, resultado)
          VALUES ('0193b2c0-0000-7000-8000-000000000099'::uuid, 'req', 'hack.attempt', 'auditoria', 'sucesso')
        `.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);
  });
});
