import { resolve } from "node:path";
import { createManagedDatabase, type ManagedDatabase, runInUnitOfWork } from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Obra } from "../dominio/obra.ts";
import { ACERVO_SCOPE } from "../dominio/obra-repository.ts";
import { kyselyObraRepository } from "./kysely-obra-repository.ts";
import { criarAcervoFacadeEmProcesso } from "../publico/index.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

describe("Integração SQL do módulo Acervo (PostgreSQL / PGlite)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  test("[2.2] [2.5] [CS-001] persiste 1000 obras, pagina por cursor sem repetir e busca em menos de 1 segundo", async () => {
    await runInUnitOfWork(managed.db, ACERVO_SCOPE, async (trx) => {
      const repo = kyselyObraRepository(trx);
      for (let i = 0; i < 1000; i++) {
        const titulo = i === 420 ? "Arquitetura Limpa e DDD na Prática" : `Compêndio Universitário Volume ${i}`;
        const autor = i === 420 ? "Martin Fowler" : `Autor ${i % 25}`;
        await repo.inserir(Obra.catalogar({ titulo, autores: [autor], assunto: "Engenharia de Software" }).props);
      }
    });

    const buscar = (q: string) =>
      runInUnitOfWork(managed.db, ACERVO_SCOPE, (trx) => kyselyObraRepository(trx).buscar({ q, limit: 20 }), {
        readOnly: true,
      });

    const match = await buscar("Martin Fowler");
    expect(match.items).toHaveLength(1);
    expect(match.items[0]?.titulo.valor).toContain("Arquitetura Limpa");

    // O requisito fala em 95% das buscas: de 20 buscas diferentes, pelo menos 19 respondem em até 1 segundo.
    const tempos: number[] = [];
    for (let i = 0; i < 20; i++) {
      const inicio = performance.now();
      const { items } = await buscar(i % 2 === 0 ? `Volume ${i * 37}` : `Autor ${i}`);
      tempos.push(performance.now() - inicio);
      expect(items.length).toBeGreaterThan(0);
    }
    expect(tempos.filter((ms) => ms <= 1000).length).toBeGreaterThanOrEqual(19);

    // Verifica paginação com cursor no SQL real (últimos 50 registros, 2 páginas de 25)
    const p1 = await runInUnitOfWork(
      managed.db,
      ACERVO_SCOPE,
      (trx) => kyselyObraRepository(trx).buscar({ limit: 25 }),
      { readOnly: true },
    );
    expect(p1.items).toHaveLength(25);
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await runInUnitOfWork(
      managed.db,
      ACERVO_SCOPE,
      (trx) => kyselyObraRepository(trx).buscar({ limit: 25, cursor: p1.nextCursor! }),
      { readOnly: true },
    );
    expect(p2.items).toHaveLength(25);
    const ids1 = new Set(p1.items.map((obra) => obra.id));
    expect(p2.items.some((obra) => ids1.has(obra.id))).toBe(false);

    // Garante que curingas SQL (% e _) em q são tratados literalmente
    await runInUnitOfWork(managed.db, ACERVO_SCOPE, async (trx) => {
      await kyselyObraRepository(trx).inserir(
        Obra.catalogar({ titulo: "Otimização 100% em SQL", autores: ["Ana SQL"], assunto: "Banco_Dados" }).props,
      );
    });
    const literalPercent = await runInUnitOfWork(
      managed.db,
      ACERVO_SCOPE,
      (trx) => kyselyObraRepository(trx).buscar({ q: "100%", assunto: "Banco_Dados", limit: 20 }),
      { readOnly: true },
    );
    expect(literalPercent.items).toHaveLength(1);
    expect(literalPercent.items[0]?.titulo.valor).toBe("Otimização 100% em SQL");

    // Verifica fachada pública
    const facade = criarAcervoFacadeEmProcesso(managed.db);
    const resumo = await facade.buscarObra(match.items[0]!.id);
    expect(resumo?.titulo).toBe("Arquitetura Limpa e DDD na Prática");
  });
});
