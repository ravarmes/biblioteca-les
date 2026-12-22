// Repositório PostgreSQL (schema acervo, role mod_acervo) via Kysely.
import { decodeCursor, type PageResult, ProblemError, toPage, typed } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import { Isbn, type ObraProps, TituloDaObra } from "../dominio/obra.ts";
import type { FiltroDeObras, ObraRepository } from "../dominio/obra-repository.ts";

export type ObraRepositoryFactory = (trx: Kysely<unknown>) => ObraRepository;

interface ObraRow {
  readonly id: string;
  readonly titulo: string;
  readonly autores: unknown;
  readonly assunto: string;
  readonly isbn: string | null;
  readonly versao: number;
  readonly criado_em: Date | string;
  readonly atualizado_em: Date | string;
}

interface AcervoDb {
  "acervo.obras": ObraRow;
}

function toIso(valor: Date | string): string {
  return valor instanceof Date ? valor.toISOString() : new Date(valor).toISOString();
}

function mapRow(row: ObraRow): ObraProps {
  const autoresLidos =
    typeof row.autores === "string" ? (JSON.parse(row.autores) as string[]) : (row.autores as string[]);
  return {
    id: row.id,
    titulo: TituloDaObra.de(row.titulo),
    autores: autoresLidos,
    assunto: row.assunto,
    isbn: row.isbn === null ? null : Isbn.de(row.isbn),
    versao: row.versao,
    criadoEm: toIso(row.criado_em),
    atualizadoEm: toIso(row.atualizado_em),
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

function escapeLikePattern(valor: string): string {
  return valor.replace(/[\\%_]/g, "\\$&");
}

export class KyselyObraRepository implements ObraRepository {
  readonly #trx: Kysely<AcervoDb>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = typed<AcervoDb>(trx);
  }

  async inserir(obra: ObraProps): Promise<ObraProps> {
    try {
      const res = await sql<ObraRow>`
        INSERT INTO acervo.obras (id, titulo, autores, assunto, isbn, versao, criado_em, atualizado_em)
        VALUES (
          ${obra.id}::uuid,
          ${obra.titulo.valor},
          ${JSON.stringify(obra.autores)}::jsonb,
          ${obra.assunto},
          ${obra.isbn?.valor ?? null},
          ${obra.versao},
          ${obra.criadoEm}::timestamptz,
          ${obra.atualizadoEm}::timestamptz
        )
        RETURNING id, titulo, autores, assunto, isbn, versao, criado_em, atualizado_em
      `.execute(this.#trx);
      return mapRow(res.rows[0]!);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ProblemError("isbn-ja-cadastrado", { detail: `Já existe obra cadastrada com o ISBN ${obra.isbn?.valor}.` });
      }
      throw error;
    }
  }

  async atualizarComVersao(obra: ObraProps, versaoEsperada: number): Promise<ObraProps> {
    try {
      const res = await sql<ObraRow>`
        UPDATE acervo.obras
        SET
          titulo = ${obra.titulo.valor},
          autores = ${JSON.stringify(obra.autores)}::jsonb,
          assunto = ${obra.assunto},
          isbn = ${obra.isbn?.valor ?? null},
          versao = versao + 1,
          atualizado_em = ${obra.atualizadoEm}::timestamptz
        WHERE id = ${obra.id}::uuid AND versao = ${versaoEsperada}
        RETURNING id, titulo, autores, assunto, isbn, versao, criado_em, atualizado_em
      `.execute(this.#trx);

      const atualizado = res.rows[0];
      if (atualizado) return mapRow(atualizado);

      const existente = await this.buscarPorId(obra.id);
      if (!existente) {
        throw new ProblemError("not-found", { detail: "Obra não encontrada." });
      }
      throw new ProblemError("version-conflict", {
        detail: "Esta obra foi alterada por outra pessoa; recarregue para continuar.",
        currentVersion: existente.versao,
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ProblemError("isbn-ja-cadastrado", { detail: `Já existe outra obra com o ISBN ${obra.isbn?.valor}.` });
      }
      throw error;
    }
  }

  async buscarPorId(obraId: string): Promise<ObraProps | null> {
    const res = await sql<ObraRow>`
      SELECT id, titulo, autores, assunto, isbn, versao, criado_em, atualizado_em
      FROM acervo.obras
      WHERE id = ${obraId}::uuid
      LIMIT 1
    `.execute(this.#trx);
    const row = res.rows[0];
    return row ? mapRow(row) : null;
  }

  async buscarPorIds(obraIds: readonly string[]): Promise<ObraProps[]> {
    if (obraIds.length === 0) return [];
    const valid = obraIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (valid.length === 0) return [];
    const idParams = sql.join(valid.map((id) => sql`${id}::uuid`));
    const res = await sql<ObraRow>`
      SELECT id, titulo, autores, assunto, isbn, versao, criado_em, atualizado_em
      FROM acervo.obras
      WHERE id IN (${idParams})
      ORDER BY id ASC
    `.execute(this.#trx);
    return res.rows.map(mapRow);
  }

  async buscar(filter: FiltroDeObras): Promise<PageResult<ObraProps>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : null;
    const conditions = [];

    if (filter.q && filter.q.trim().length > 0) {
      const pattern = `%${escapeLikePattern(filter.q.trim())}%`;
      conditions.push(sql`(
        titulo ILIKE ${pattern} ESCAPE '\\'
        OR assunto ILIKE ${pattern} ESCAPE '\\'
        OR coalesce(isbn, '') ILIKE ${pattern} ESCAPE '\\'
        OR autores::text ILIKE ${pattern} ESCAPE '\\'
      )`);
    }

    if (filter.assunto && filter.assunto.trim().length > 0) {
      const padraoDoAssunto = `%${escapeLikePattern(filter.assunto.trim())}%`;
      conditions.push(sql`assunto ILIKE ${padraoDoAssunto} ESCAPE '\\'`);
    }

    if (cursorId) {
      conditions.push(sql`id < ${cursorId}::uuid`);
    }

    const whereClause = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const fetchLimit = filter.limit + 1;

    const res = await sql<ObraRow>`
      SELECT id, titulo, autores, assunto, isbn, versao, criado_em, atualizado_em
      FROM acervo.obras
      ${whereClause}
      ORDER BY id DESC
      LIMIT ${fetchLimit}
    `.execute(this.#trx);

    return toPage(res.rows.map(mapRow), filter.limit);
  }
}

export const kyselyObraRepository: ObraRepositoryFactory = (trx) => new KyselyObraRepository(trx);
