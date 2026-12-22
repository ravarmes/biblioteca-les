import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { InMemoryObraRepository } from "../infraestrutura/in-memory-obra-repository.ts";
import { criarCatalogarObraHandler } from "./catalogar-obra/handler.ts";
import { criarConsultarObraHandler } from "./consultar-obra/handler.ts";
import { criarBuscarObrasHandler } from "./buscar-obras/handler.ts";
import { criarAtualizarObraHandler } from "./atualizar-obra/handler.ts";
import { paraObraDto } from "./compartilhado.ts";

describe("Fatias do módulo Acervo (spec 002)", () => {
  test("[1.1] [1.3] [1.4] cria obra, valida nome/auditoria completa, barra ISBN duplicado e recusa aluno", async () => {
    const repo = new InMemoryObraRepository();
    const { mediator, audit } = createInMemoryMediator();
    const catalogarObra = criarCatalogarObraHandler(() => repo);
    expect(catalogarObra.name).toBe("acervo.catalogar-obra");

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const aluno = aPrincipal({ role: "aluno" });

    const criado = await mediator.send(
      catalogarObra,
      {
        titulo: "Clean Architecture",
        autores: ["Robert C. Martin"],
        assunto: "Arquitetura",
        isbn: "978-0-13-449416-6",
      },
      { principal: bibliotecaria },
    );

    expect(criado.isbn?.valor).toBe("9780134494166");
    expect(criado.versao).toBe(1);
    expect(audit.events[0]).toMatchObject({
      action: "obra.catalogada",
      resourceType: "obra",
      resourceId: criado.id,
      changes: {
        titulo: "Clean Architecture",
        autores: ["Robert C. Martin"],
        assunto: "Arquitetura",
        isbn: "9780134494166",
      },
    });

    await expect(
      mediator.send(
        catalogarObra,
        { titulo: "Duplicado", autores: ["Outro"], assunto: "Arquitetura", isbn: "9780134494166" },
        { principal: bibliotecaria },
      ),
    ).rejects.toMatchObject({ code: "isbn-ja-cadastrado" });

    await expect(
      mediator.send(
        catalogarObra,
        { titulo: "Nao pode", autores: ["Aluno"], assunto: "Geral" },
        { principal: aluno },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  test("[1.5] atualiza obra com controle de versão, trata inexistente/no-op e registra diff em auditoria.eventos", async () => {
    const repo = new InMemoryObraRepository();
    const { mediator, audit } = createInMemoryMediator();
    const catalogarObra = criarCatalogarObraHandler(() => repo);
    const atualizarObra = criarAtualizarObraHandler(() => repo);
    expect(atualizarObra.name).toBe("acervo.atualizar-obra");

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });

    await expect(
      mediator.send(
        atualizarObra,
        { obraId: "0193b2c0-0000-7000-8000-000000009998", versao: 1, titulo: "Fantasma" },
        { principal: bibliotecaria },
      ),
    ).rejects.toMatchObject({ code: "not-found", detail: "Obra não encontrada." });

    const criado = await mediator.send(
      catalogarObra,
      { titulo: "DDD", autores: ["Eric Evans"], assunto: "Software" },
      { principal: bibliotecaria },
    );

    // Edição idempotente sem mudança real não incrementa versão nem emite auditoria
    const countBefore = audit.events.length;
    const inalterada = await mediator.send(
      atualizarObra,
      { obraId: criado.id, versao: 1, titulo: "  DDD  " },
      { principal: bibliotecaria },
    );
    expect(inalterada.versao).toBe(1);
    expect(audit.events).toHaveLength(countBefore);

    const atualizado = await mediator.send(
      atualizarObra,
      { obraId: criado.id, versao: 1, titulo: "Domain-Driven Design" },
      { principal: bibliotecaria },
    );
    expect(atualizado.versao).toBe(2);
    expect(audit.events.at(-1)).toMatchObject({
      action: "obra.atualizada",
      resourceType: "obra",
      resourceId: criado.id,
      changes: { titulo: { antes: "DDD", depois: "Domain-Driven Design" } },
    });

    await expect(
      mediator.send(atualizarObra, { obraId: criado.id, versao: 1, assunto: "Outro" }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });
  });

  test("[2.1] [2.2] [2.4] busca por título/autor, pagina por cursor sem repetições e consulta por id", async () => {
    const repo = new InMemoryObraRepository();
    const { mediator } = createInMemoryMediator();
    const catalogarObra = criarCatalogarObraHandler(() => repo);
    const buscarObras = criarBuscarObrasHandler(() => repo);
    const buscarObra = criarConsultarObraHandler(() => repo);
    expect(buscarObras.name).toBe("acervo.buscar-obras");
    expect(buscarObras.readOnly).toBe(true);
    expect(buscarObra.name).toBe("acervo.consultar-obra");
    expect(buscarObra.readOnly).toBe(true);

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const aluno = aPrincipal({ role: "aluno" });

    const idsCriados: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const obra = await mediator.send(
        catalogarObra,
        { titulo: `Livro ${i}`, autores: [i === 3 ? "Eric Evans" : "Outro Autor"], assunto: "Computação" },
        { principal: bibliotecaria },
      );
      idsCriados.push(obra.id);
    }

    const filtradas = await mediator.send(buscarObras, { q: "evans", limit: 20 }, { principal: aluno });
    expect(filtradas.items).toHaveLength(1);
    expect(filtradas.items[0]?.titulo.valor).toBe("Livro 3");

    const vistos: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await mediator.send(buscarObras, { limit: 2, cursor }, { principal: aluno });
      vistos.push(...page.items.map((obra) => obra.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(vistos).toEqual([...idsCriados].reverse());

    const consultada = await mediator.send(buscarObra, { obraId: idsCriados[0]! }, { principal: aluno });
    expect(consultada.titulo.valor).toBe("Livro 1");

    await expect(
      mediator.send(buscarObra, { obraId: "0193b2c0-0000-7000-8000-000000009999" }, { principal: aluno }),
    ).rejects.toMatchObject({ code: "not-found", detail: "Obra não encontrada no catálogo." });
  });

  test("paraObraDto entrega ao contrato o valor primitivo do título e do ISBN, uma cópia dos autores e ISBN nulo quando não há", async () => {
    const repo = new InMemoryObraRepository();
    const { mediator } = createInMemoryMediator();
    const catalogarObra = criarCatalogarObraHandler(() => repo);
    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });

    const comIsbn = await mediator.send(
      catalogarObra,
      { titulo: "Domain-Driven Design", autores: ["Eric Evans"], assunto: "Arquitetura", isbn: "978-0-13-449416-6" },
      { principal: bibliotecaria },
    );
    const semIsbn = await mediator.send(
      catalogarObra,
      { titulo: "Sem ISBN", autores: ["Autor"], assunto: "Arquitetura" },
      { principal: bibliotecaria },
    );

    const dto = paraObraDto(comIsbn);
    expect(dto).toEqual({
      id: comIsbn.id,
      titulo: "Domain-Driven Design",
      autores: ["Eric Evans"],
      assunto: "Arquitetura",
      isbn: "9780134494166",
      versao: 1,
      criadoEm: comIsbn.criadoEm,
      atualizadoEm: comIsbn.atualizadoEm,
    });
    expect(dto.autores).not.toBe(comIsbn.autores);
    expect(paraObraDto(semIsbn).isbn).toBeNull();
  });
});
