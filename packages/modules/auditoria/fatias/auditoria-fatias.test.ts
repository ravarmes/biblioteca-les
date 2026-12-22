import { newUuidV7 } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { InMemoryAuditoriaReader } from "../infraestrutura/kysely-auditoria-reader.ts";
import { criarListarEventosDeAuditoriaHandler } from "./listar-eventos-de-auditoria/handler.ts";

describe("Fatias do módulo Auditoria (spec 005)", () => {
  test("[2.1] [2.2] [2.3] bibliotecária consulta trilha filtrada em id DESC e aluno recebe forbidden", async () => {
    const reader = new InMemoryAuditoriaReader();
    const id1 = newUuidV7();
    const id2 = newUuidV7();
    reader.semear([
      {
        id: id1,
        ocorridoEm: "2026-11-10T10:00:00.000Z",
        requestId: "req-1",
        atorId: "0193b2c0-0000-7000-8000-000000000010",
        perfilAtor: "bibliotecaria",
        acao: "obra.catalogada",
        tipoRecurso: "obra",
        recursoId: "w1",
        resultado: "sucesso",
        motivo: null,
        alteracoes: { titulo: "DDD" },
      },
      {
        id: id2,
        ocorridoEm: "2026-11-10T11:00:00.000Z",
        requestId: "req-2",
        atorId: "0193b2c0-0000-7000-8000-000000000010",
        perfilAtor: "bibliotecaria",
        acao: "tabela_de_multa.atualizada",
        tipoRecurso: "tabela_de_multa",
        recursoId: "padrao",
        resultado: "sucesso",
        motivo: null,
        alteracoes: { valorDiarioCentavos: { antes: 100, depois: 250 } },
      },
    ]);

    const { mediator } = createInMemoryMediator();
    const listarAuditoria = criarListarEventosDeAuditoriaHandler(() => reader);
    expect(listarAuditoria.name).toBe("auditoria.listar-eventos-de-auditoria");
    expect(listarAuditoria.readOnly).toBe(true);

    const aluno = aPrincipal({ role: "aluno" });
    await expect(mediator.send(listarAuditoria, { limit: 20 }, { principal: aluno })).rejects.toMatchObject({
      code: "forbidden",
    });

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const all = await mediator.send(listarAuditoria, { limit: 20 }, { principal: bibliotecaria });
    expect(all.items.map((i) => i.id)).toEqual([id2, id1]);

    const soTabelaDeMulta = await mediator.send(
      listarAuditoria,
      { acao: "tabela_de_multa.atualizada", resultado: "sucesso", limit: 20 },
      { principal: bibliotecaria },
    );
    expect(soTabelaDeMulta.items).toHaveLength(1);
    expect(soTabelaDeMulta.items[0]?.id).toBe(id2);
  });
});
