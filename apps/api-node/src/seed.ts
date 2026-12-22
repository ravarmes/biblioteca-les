// Dados iniciais idempotentes de demonstração (contas dev, 5 obras universitárias e exemplares com código de barras).
import {
  type AccountSeedInput,
  type DatabaseAuthenticator,
  type ManagedDatabase,
  runInUnitOfWork,
} from "@biblioteca/core";
import { sql } from "kysely";

export const DEMO_ACCOUNTS: readonly AccountSeedInput[] = [
  {
    id: "0193b2c0-0000-7000-8000-000000000001",
    email: "bibliotecaria@bib.edu.br",
    displayName: "Helena — Bibliotecária",
    role: "bibliotecaria",
    matriculaAluno: null,
  },
  {
    id: "0193b2c0-0000-7000-8000-000000000002",
    email: "ana@alu.edu.br",
    displayName: "Ana Beatriz Silva (RA 2026-0001)",
    role: "aluno",
    matriculaAluno: "2026-0001",
  },
  {
    id: "0193b2c0-0000-7000-8000-000000000003",
    email: "bruno@alu.edu.br",
    displayName: "Bruno Costa Oliveira (RA 2026-0002)",
    role: "aluno",
    matriculaAluno: "2026-0002",
  },
];

export const OBRAS_DE_DEMONSTRACAO = [
  {
    id: "0193b2c0-0000-7100-8000-000000000001",
    titulo: "Domain-Driven Design: Atacando as Complexidades no Coração do Software",
    autores: ["Eric Evans"],
    assunto: "Arquitetura de Software",
    isbn: "9780321125217",
    codigosDeBarras: ["DDD-001", "DDD-002"],
  },
  {
    id: "0193b2c0-0000-7100-8000-000000000002",
    titulo: "Arquitetura Limpa: O Guia do Artesão para Estrutura e Design de Software",
    autores: ["Robert C. Martin"],
    assunto: "Engenharia de Software",
    isbn: "9780134494166",
    codigosDeBarras: ["CA-001", "CA-002"],
  },
  {
    id: "0193b2c0-0000-7100-8000-000000000003",
    titulo: "Refatoração: Aperfeiçoando o Design de Códigos Existentes",
    autores: ["Martin Fowler"],
    assunto: "Engenharia de Software",
    isbn: "9780134757599",
    codigosDeBarras: ["REF-001"],
  },
  {
    id: "0193b2c0-0000-7100-8000-000000000004",
    titulo: "Designing Data-Intensive Applications",
    autores: ["Martin Kleppmann"],
    assunto: "Sistemas Distribuídos",
    isbn: "9781449373320",
    codigosDeBarras: ["DDIA-001"],
  },
  {
    id: "0193b2c0-0000-7100-8000-000000000005",
    titulo: "Engenharia de Software Moderna",
    autores: ["Marco Tulio Valente"],
    assunto: "Engenharia de Software",
    isbn: "9786500019506",
    codigosDeBarras: ["ESM-001"],
  },
] as const;

export async function ensureDemoSeed(
  managed: ManagedDatabase,
  authenticator: DatabaseAuthenticator,
  activeModules: ReadonlySet<string>,
  semearAcervoEExemplares: boolean,
): Promise<void> {
  await authenticator.ensureAccounts(DEMO_ACCOUNTS);
  if (!semearAcervoEExemplares) return;

  if (activeModules.has("acervo")) {
    await runInUnitOfWork(managed.db, { role: "mod_acervo", searchPath: "acervo" }, async (trx) => {
      const existing = await sql<{ total: string | number }>`SELECT COUNT(*)::int AS total FROM acervo.obras`.execute(trx);
      if (Number(existing.rows[0]?.total ?? 0) > 0) return;

      for (const obra of OBRAS_DE_DEMONSTRACAO) {
        await sql`
          INSERT INTO acervo.obras (id, titulo, autores, assunto, isbn, versao)
          VALUES (
            ${obra.id}::uuid,
            ${obra.titulo},
            ${JSON.stringify(obra.autores)}::jsonb,
            ${obra.assunto},
            ${obra.isbn},
            1
          )
          ON CONFLICT (id) DO NOTHING
        `.execute(trx);
      }
    });
  }

  if (activeModules.has("circulacao")) {
    await runInUnitOfWork(managed.db, { role: "mod_circulacao", searchPath: "circulacao" }, async (trx) => {
      const existing = await sql<{ total: string | number }>`SELECT COUNT(*)::int AS total FROM circulacao.exemplares`.execute(trx);
      if (Number(existing.rows[0]?.total ?? 0) > 0) return;

      let seq = 1;
      for (const obra of OBRAS_DE_DEMONSTRACAO) {
        for (const codigoDeBarras of obra.codigosDeBarras) {
          const exemplarId = `0193b2c0-0000-7200-8000-${String(seq++).padStart(12, "0")}`;
          await sql`
            INSERT INTO circulacao.exemplares (id, obra_id, codigo_de_barras, situacao, versao)
            VALUES (${exemplarId}::uuid, ${obra.id}::uuid, ${codigoDeBarras}, 'disponivel', 1)
            ON CONFLICT (codigo_de_barras) DO NOTHING
          `.execute(trx);
        }
      }
    });
  }
}
