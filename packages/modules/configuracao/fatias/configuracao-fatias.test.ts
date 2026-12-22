import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { InMemoryTabelaDeMultaRepository } from "../infraestrutura/tabela-de-multa-repository.ts";
import { criarAtualizarTabelaDeMultaHandler } from "./atualizar-tabela-de-multa/handler.ts";
import { criarConsultarTabelaDeMultaHandler } from "./consultar-tabela-de-multa/handler.ts";

describe("Fatias do módulo Configuração (spec 005)", () => {
  test("[1.1] [1.2] [1.3] [1.4] consulta valor padrão, trata no-op, atualiza com auditoria completa e bloqueia aluno/versão antiga", async () => {
    const repo = new InMemoryTabelaDeMultaRepository();
    const { mediator, audit } = createInMemoryMediator();
    const consultarTabelaDeMulta = criarConsultarTabelaDeMultaHandler(() => repo);
    const atualizarTabelaDeMulta = criarAtualizarTabelaDeMultaHandler(() => repo);
    expect(consultarTabelaDeMulta.name).toBe("configuracao.consultar-tabela-de-multa");
    expect(consultarTabelaDeMulta.readOnly).toBe(true);
    expect(atualizarTabelaDeMulta.name).toBe("configuracao.atualizar-tabela-de-multa");

    const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
    const aluno = aPrincipal({ role: "aluno" });

    const initial = await mediator.send(consultarTabelaDeMulta, {}, { principal: aluno });
    expect(initial.valorDiarioCentavos).toBe(100);
    expect(initial.versao).toBe(1);

    await expect(
      mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 300, versao: 1 }, { principal: aluno }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // No-op com mesmo valor não gera evento de auditoria nem altera versão
    const countBeforeNoop = audit.events.length;
    const noop = await mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 100, versao: 1 }, { principal: bibliotecaria });
    expect(noop.versao).toBe(1);
    expect(audit.events).toHaveLength(countBeforeNoop);

    const atualizado = await mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 250, versao: 1 }, { principal: bibliotecaria });
    expect(atualizado.valorDiarioCentavos).toBe(250);
    expect(atualizado.versao).toBe(2);
    expect(audit.events.at(-1)).toMatchObject({
      action: "tabela_de_multa.atualizada",
      resourceType: "tabela_de_multa",
      resourceId: "padrao",
      changes: { valorDiarioCentavos: { antes: 100, depois: 250 } },
    });

    await expect(
      mediator.send(atualizarTabelaDeMulta, { valorDiarioCentavos: 500, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });
  });
});
