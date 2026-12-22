import { ProblemError, typed } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import { TABELA_DE_MULTA_PADRAO_ID, TabelaDeMulta, type TabelaDeMultaProps } from "../dominio/tabela-de-multa.ts";
import type { TabelaDeMultaRepository } from "../dominio/tabela-de-multa-repository.ts";

export type TabelaDeMultaRepositoryFactory = (trx: Kysely<unknown>) => TabelaDeMultaRepository;

interface TabelaDeMultaRow {
  readonly id: string;
  readonly valor_diario_centavos: number;
  readonly versao: number;
  readonly atualizado_em: Date | string;
}

interface ConfiguracaoDb {
  "configuracao.tabelas_de_multa": TabelaDeMultaRow;
}

function mapRow(row: TabelaDeMultaRow): TabelaDeMultaProps {
  return {
    id: row.id,
    valorDiarioCentavos: row.valor_diario_centavos,
    versao: row.versao,
    atualizadoEm: row.atualizado_em instanceof Date ? row.atualizado_em.toISOString() : new Date(row.atualizado_em).toISOString(),
  };
}

export class InMemoryTabelaDeMultaRepository implements TabelaDeMultaRepository {
  atual: TabelaDeMultaProps = TabelaDeMulta.padrao().props;

  async obterAtual(): Promise<TabelaDeMultaProps> {
    return this.atual;
  }

  async atualizarComVersao(proximo: TabelaDeMultaProps, versaoEsperada: number): Promise<TabelaDeMultaProps> {
    if (this.atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "O valor diário da multa foi alterado por outra pessoa; recarregue para continuar.",
        currentVersion: this.atual.versao,
      });
    }
    this.atual = proximo;
    return this.atual;
  }
}

export class KyselyTabelaDeMultaRepository implements TabelaDeMultaRepository {
  readonly #trx: Kysely<ConfiguracaoDb>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = typed<ConfiguracaoDb>(trx);
  }

  async obterAtual(): Promise<TabelaDeMultaProps> {
    const res = await sql<TabelaDeMultaRow>`
      SELECT id, valor_diario_centavos, versao, atualizado_em
      FROM configuracao.tabelas_de_multa
      WHERE id = ${TABELA_DE_MULTA_PADRAO_ID}
      LIMIT 1
    `.execute(this.#trx);

    const row = res.rows[0];
    if (row) return mapRow(row);
    return TabelaDeMulta.padrao().props;
  }

  async atualizarComVersao(proximo: TabelaDeMultaProps, versaoEsperada: number): Promise<TabelaDeMultaProps> {
    const res = await sql<TabelaDeMultaRow>`
      UPDATE configuracao.tabelas_de_multa
      SET
        valor_diario_centavos = ${proximo.valorDiarioCentavos},
        versao = versao + 1,
        atualizado_em = ${proximo.atualizadoEm}::timestamptz
      WHERE id = ${TABELA_DE_MULTA_PADRAO_ID} AND versao = ${versaoEsperada}
      RETURNING id, valor_diario_centavos, versao, atualizado_em
    `.execute(this.#trx);

    const atualizado = res.rows[0];
    if (atualizado) return mapRow(atualizado);

    const atual = await this.obterAtual();
    throw new ProblemError("version-conflict", {
      detail: "O valor diário da multa foi alterado por outra pessoa; recarregue para continuar.",
      currentVersion: atual.versao,
    });
  }
}

export const kyselyTabelaDeMultaRepository: TabelaDeMultaRepositoryFactory = (trx) => new KyselyTabelaDeMultaRepository(trx);
