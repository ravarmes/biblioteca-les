import { copyFileSync, cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

  test("aplica 0001..0011 em banco limpo, é idempotente na segunda execução e relata status sem pendências", async () => {
    const before = await getMigrationStatus(managed, MIGRATIONS_DIR);
    expect(before.applied).toEqual([]);
    expect(before.pending).toEqual(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010", "0011"]);

    const first = await migrateDatabase(managed, MIGRATIONS_DIR);
    expect(first.map((m) => m.version)).toEqual(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010", "0011"]);

    const second = await migrateDatabase(managed, MIGRATIONS_DIR);
    expect(second).toEqual([]);

    const after = await getMigrationStatus(managed, MIGRATIONS_DIR);
    expect(after).toEqual({
      applied: ["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010", "0011"],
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

  test("[ADR-0035] a 0009 leva a tabela de multa para a Circulação com o valor e a versão que ela tinha, e o schema configuracao sai", async () => {
    // Banco próprio: o dos outros testes já tem todas as migrations.
    const banco = createManagedDatabase({ databaseUrl: "pglite://memory" });
    const dir = mkdtempSync(join(tmpdir(), "bib-mig-"));
    // Só as migrations até a versão pedida: a 0010 não pode entrar antes da 0009.
    const copiarAte = (versao: string) => {
      for (const arquivo of readdirSync(MIGRATIONS_DIR).filter((nome) => nome.slice(0, 4) <= versao)) {
        copyFileSync(join(MIGRATIONS_DIR, arquivo), join(dir, arquivo));
      }
    };
    try {
      copiarAte("0008");
      await migrateDatabase(banco, dir);
      await sql`UPDATE configuracao.tabelas_de_multa SET valor_diario_centavos = 250, versao = 3 WHERE id = 'padrao'`.execute(banco.db);

      copiarAte("0009");
      const aplicadas = await migrateDatabase(banco, dir);
      expect(aplicadas.map((m) => m.version)).toEqual(["0009"]);

      const tabela = await runInUnitOfWork(banco.db, { role: "mod_circulacao", searchPath: "circulacao" }, async (trx) =>
        sql<{ id: string; valor_diario_centavos: number; versao: number }>`
          SELECT id, valor_diario_centavos, versao FROM circulacao.tabelas_de_multa
        `.execute(trx),
      );
      expect(tabela.rows).toEqual([{ id: "padrao", valor_diario_centavos: 250, versao: 3 }]);

      const sobras = await sql<{ schemas: number; na_tabela: boolean; na_auditoria: boolean }>`
        SELECT
          (SELECT count(*)::int FROM pg_namespace WHERE nspname = 'configuracao') AS schemas,
          has_table_privilege('mod_configuracao', 'circulacao.tabelas_de_multa', 'SELECT, INSERT, UPDATE') AS na_tabela,
          has_table_privilege('mod_configuracao', 'auditoria.eventos', 'INSERT') AS na_auditoria
      `.execute(banco.db);
      expect(sobras.rows).toEqual([{ schemas: 0, na_tabela: false, na_auditoria: false }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await banco.close();
    }
  });

  test("[ADR-0037] a 0010 tira do empréstimo a cópia da obra, que continua a mesma pelo exemplar, e aceita uma multa só por empréstimo", async () => {
    const banco = createManagedDatabase({ databaseUrl: "pglite://memory" });
    const dir = mkdtempSync(join(tmpdir(), "bib-mig-"));
    const copiarAte = (versao: string) => {
      for (const arquivo of readdirSync(MIGRATIONS_DIR).filter((nome) => nome.slice(0, 4) <= versao)) {
        copyFileSync(join(MIGRATIONS_DIR, arquivo), join(dir, arquivo));
      }
    };
    const id = (final: number) => `0193b2c0-0000-7000-8000-00000000000${final}`;
    try {
      copiarAte("0009");
      await migrateDatabase(banco, dir);
      await sql`INSERT INTO circulacao.alunos (id, matricula, nome, email) VALUES (${id(1)}::uuid, '2026-0001', 'Ana', 'ana@ifes.edu.br')`.execute(banco.db);
      await sql`
        INSERT INTO circulacao.exemplares (id, obra_id, codigo_de_barras, situacao) VALUES (${id(2)}::uuid, ${id(3)}::uuid, 'EX-01', 'emprestado')
      `.execute(banco.db);
      await sql`
        INSERT INTO circulacao.emprestimos (id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, situacao)
        VALUES (${id(4)}::uuid, ${id(2)}::uuid, ${id(1)}::uuid, ${id(3)}::uuid, '2026-11-10', '2026-11-30', 'ativo')
      `.execute(banco.db);

      copiarAte("0010");
      expect((await migrateDatabase(banco, dir)).map((m) => m.version)).toEqual(["0010"]);

      const colunas = await sql<{ column_name: string }>`
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'circulacao' AND table_name = 'emprestimos' AND column_name LIKE '%_id' ORDER BY column_name
      `.execute(banco.db);
      expect(colunas.rows.map((coluna) => coluna.column_name)).toEqual(["aluno_id", "exemplar_id"]);
      const emprestimos = await sql<{ id: string; obra_id: string }>`
        SELECT e.id, x.obra_id FROM circulacao.emprestimos e JOIN circulacao.exemplares x ON x.id = e.exemplar_id
      `.execute(banco.db);
      expect(emprestimos.rows).toEqual([{ id: id(4), obra_id: id(3) }]);

      const multar = (multaId: string) => sql`
        INSERT INTO circulacao.multas (id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao)
        VALUES (${multaId}::uuid, ${id(1)}::uuid, ${id(4)}::uuid, 3, 100, 300, 'pendente')
      `.execute(banco.db);
      await multar(id(5));
      await expect(multar(id(6))).rejects.toThrow(/multas_uma_por_emprestimo/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await banco.close();
    }
  });

  test("[ADR-0038] a 0011 troca cancelado por excluído no empréstimo, sem perder o registro nem dar privilégio novo à role do módulo", async () => {
    const banco = createManagedDatabase({ databaseUrl: "pglite://memory" });
    const dir = mkdtempSync(join(tmpdir(), "bib-mig-"));
    const copiarAte = (versao: string) => {
      for (const arquivo of readdirSync(MIGRATIONS_DIR).filter((nome) => nome.slice(0, 4) <= versao)) {
        copyFileSync(join(MIGRATIONS_DIR, arquivo), join(dir, arquivo));
      }
    };
    const id = (final: number) => `0193b2c0-0000-7000-8000-00000000000${final}`;
    try {
      copiarAte("0010");
      await migrateDatabase(banco, dir);
      await sql`INSERT INTO circulacao.alunos (id, matricula, nome, email) VALUES (${id(1)}::uuid, '2026-0001', 'Ana', 'ana@ifes.edu.br')`.execute(banco.db);
      await sql`
        INSERT INTO circulacao.exemplares (id, obra_id, codigo_de_barras, situacao) VALUES (${id(2)}::uuid, ${id(3)}::uuid, 'EX-01', 'disponivel')
      `.execute(banco.db);
      await sql`
        INSERT INTO circulacao.emprestimos (id, exemplar_id, aluno_id, data_emprestimo, data_prevista, situacao)
        VALUES (${id(4)}::uuid, ${id(2)}::uuid, ${id(1)}::uuid, '2026-11-10', '2026-11-30', 'cancelado')
      `.execute(banco.db);
      await sql`
        INSERT INTO circulacao.cancelamentos_de_emprestimo (emprestimo_id, motivo, cancelado_por, cancelado_em)
        VALUES (${id(4)}::uuid, 'Matrícula errada', ${id(5)}::uuid, '2026-11-10T10:05:00Z')
      `.execute(banco.db);

      copiarAte("0011");
      expect((await migrateDatabase(banco, dir)).map((m) => m.version)).toEqual(["0011"]);

      const daCirculacao = await runInUnitOfWork(banco.db, { role: "mod_circulacao", searchPath: "circulacao" }, async (trx) =>
        sql<{ situacao: string; motivo: string; excluido_por: string; excluido_em: Date }>`
          SELECT e.situacao, x.motivo, x.excluido_por, x.excluido_em
          FROM circulacao.emprestimos e JOIN circulacao.exclusoes_de_emprestimo x ON x.emprestimo_id = e.id
        `.execute(trx),
      );
      expect(daCirculacao.rows).toEqual([
        { situacao: "excluido", motivo: "Matrícula errada", excluido_por: id(5), excluido_em: new Date("2026-11-10T10:05:00Z") },
      ]);
      await expect(sql`UPDATE circulacao.emprestimos SET situacao = 'cancelado'`.execute(banco.db)).rejects.toThrow(/emprestimos_situacao_check/);

      const privilegios = await sql<{ insere: boolean; altera: boolean }>`
        SELECT
          has_table_privilege('mod_circulacao', 'circulacao.exclusoes_de_emprestimo', 'INSERT') AS insere,
          has_table_privilege('mod_circulacao', 'circulacao.exclusoes_de_emprestimo', 'UPDATE, DELETE') AS altera
      `.execute(banco.db);
      expect(privilegios.rows).toEqual([{ insere: true, altera: false }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await banco.close();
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
