import { ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { CONFIGURACAO_SCOPE } from "./tabela-de-multa-repository.ts";
import { TABELA_DE_MULTA_PADRAO_ID, TabelaDeMulta } from "./tabela-de-multa.ts";

describe("Domínio de Configuração — TabelaDeMulta (ADR-0007, spec 005)", () => {
  test("define CONFIGURACAO_SCOPE como mod_configuracao no schema configuracao e id padrao", () => {
    expect(CONFIGURACAO_SCOPE).toEqual({ role: "mod_configuracao", searchPath: "configuracao" });
    expect(TABELA_DE_MULTA_PADRAO_ID).toBe("padrao");
  });

  test("[1.1] [1.2] inicia em 100 centavos/dia e incrementa versão ao alterar", () => {
    const tabela = TabelaDeMulta.padrao("2026-11-10T10:00:00Z");
    expect(tabela.props.id).toBe("padrao");
    expect(tabela.props.valorDiarioCentavos).toBe(100);
    expect(tabela.props.versao).toBe(1);

    const noop = tabela.atualizarValorDiario(100, 1);
    expect(noop.mudou).toBe(false);
    expect(noop.tabelaDeMulta.props.versao).toBe(1);

    const atualizado = tabela.atualizarValorDiario(250, 1, "2026-11-10T11:00:00Z");
    expect(atualizado.mudou).toBe(true);
    expect(atualizado.antes).toBe(100);
    expect(atualizado.depois).toBe(250);
    expect(atualizado.tabelaDeMulta.props.versao).toBe(2);
    expect(atualizado.tabelaDeMulta.props.atualizadoEm).toBe("2026-11-10T11:00:00Z");
  });

  test("[1.3] rejeita versão defasada e limites fora de 1..100000 centavos inteiros com detalhes RFC 9457", () => {
    const tabela = TabelaDeMulta.padrao();
    expect(() => tabela.atualizarValorDiario(1, 1)).not.toThrow();
    expect(() => tabela.atualizarValorDiario(100_000, 1)).not.toThrow();

    for (const invalid of [0, 100_001, 150.5]) {
      try {
        tabela.atualizarValorDiario(invalid, 1);
        expect.fail(`Deveria rejeitar ${invalid}`);
      } catch (err) {
        expect(err).toBeInstanceOf(ProblemError);
        const p = err as ProblemError;
        expect(p.code).toBe("validation-error");
        expect(p.detail).toBe("Valor diário da multa fora da faixa permitida.");
        expect(p.errors).toEqual([
          { field: "valorDiarioCentavos", message: "valor diário deve ser inteiro entre 1 e 100000 centavos" },
        ]);
      }
    }

    try {
      tabela.atualizarValorDiario(200, 2);
      expect.fail("Deveria rejeitar versão 2");
    } catch (err) {
      const p = err as ProblemError;
      expect(p.code).toBe("version-conflict");
      expect(p.detail).toBe("O valor diário da multa foi alterado por outra pessoa; recarregue para continuar.");
      expect(p.currentVersion).toBe(1);
    }
  });
});
