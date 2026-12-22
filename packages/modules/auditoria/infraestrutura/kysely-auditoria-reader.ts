import type { EventoDeAuditoriaDto, ResultadoDaAuditoria } from "@biblioteca/contract";
import { decodeCursor, type PageResult, toPage, typed } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import type { AuditoriaReader, FiltroDeAuditoria } from "../dominio/consulta-de-auditoria.ts";

export type AuditoriaReaderFactory = (trx: Kysely<unknown>) => AuditoriaReader;

export class InMemoryAuditoriaReader implements AuditoriaReader {
  readonly items: EventoDeAuditoriaDto[] = [];

  semear(events: readonly EventoDeAuditoriaDto[]): void {
    this.items.push(...events);
  }

  async listar(filter: FiltroDeAuditoria): Promise<PageResult<EventoDeAuditoriaDto>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : undefined;
    const deMs = filter.de ? Date.parse(filter.de) : undefined;
    const ateMs = filter.ate ? Date.parse(filter.ate) : undefined;

    const filtered = this.items
      .filter((ev) => {
        if (filter.acao && ev.acao !== filter.acao) return false;
        if (filter.atorId && ev.atorId !== filter.atorId) return false;
        if (filter.tipoRecurso && ev.tipoRecurso !== filter.tipoRecurso) return false;
        if (filter.recursoId && ev.recursoId !== filter.recursoId) return false;
        if (filter.resultado && ev.resultado !== filter.resultado) return false;
        const occurredMs = Date.parse(ev.ocorridoEm);
        if (deMs !== undefined && occurredMs < deMs) return false;
        if (ateMs !== undefined && occurredMs >= ateMs) return false;
        if (cursorId && ev.id >= cursorId) return false;
        return true;
      })
      .sort((a, b) => (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));

    return toPage(filtered, filter.limit);
  }
}

interface EventoDeAuditoriaRow {
  readonly id: string;
  readonly ocorrido_em: Date | string;
  readonly request_id: string;
  readonly ator_id: string | null;
  readonly perfil_ator: string | null;
  readonly acao: string;
  readonly tipo_recurso: string;
  readonly recurso_id: string | null;
  readonly resultado: ResultadoDaAuditoria;
  readonly motivo: string | null;
  readonly alteracoes: Record<string, unknown> | string | null;
}

interface AuditoriaDb {
  "auditoria.eventos": EventoDeAuditoriaRow;
}

function mapRow(row: EventoDeAuditoriaRow): EventoDeAuditoriaDto {
  const alteracoesLidas =
    typeof row.alteracoes === "string"
      ? (JSON.parse(row.alteracoes) as Record<string, unknown>)
      : row.alteracoes;
  return {
    id: row.id,
    ocorridoEm: row.ocorrido_em instanceof Date ? row.ocorrido_em.toISOString() : new Date(row.ocorrido_em).toISOString(),
    requestId: row.request_id,
    atorId: row.ator_id,
    perfilAtor: row.perfil_ator,
    acao: row.acao,
    tipoRecurso: row.tipo_recurso,
    recursoId: row.recurso_id,
    resultado: row.resultado,
    motivo: row.motivo,
    alteracoes: alteracoesLidas ?? null,
  };
}

export class KyselyAuditoriaReader implements AuditoriaReader {
  readonly #trx: Kysely<AuditoriaDb>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = typed<AuditoriaDb>(trx);
  }

  async listar(filter: FiltroDeAuditoria): Promise<PageResult<EventoDeAuditoriaDto>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : null;
    const conditions = [];

    if (filter.acao) conditions.push(sql`acao = ${filter.acao}`);
    if (filter.atorId) conditions.push(sql`ator_id = ${filter.atorId}::uuid`);
    if (filter.tipoRecurso) conditions.push(sql`tipo_recurso = ${filter.tipoRecurso}`);
    if (filter.recursoId) conditions.push(sql`recurso_id = ${filter.recursoId}`);
    if (filter.resultado) conditions.push(sql`resultado = ${filter.resultado}`);
    if (filter.de) conditions.push(sql`ocorrido_em >= ${filter.de}::timestamptz`);
    if (filter.ate) conditions.push(sql`ocorrido_em < ${filter.ate}::timestamptz`);
    if (cursorId) conditions.push(sql`id < ${cursorId}::uuid`);

    const whereClause = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const fetchLimit = filter.limit + 1;

    const res = await sql<EventoDeAuditoriaRow>`
      SELECT id, ocorrido_em, request_id, ator_id, perfil_ator, acao, tipo_recurso, recurso_id, resultado, motivo, alteracoes
      FROM auditoria.eventos
      ${whereClause}
      ORDER BY id DESC
      LIMIT ${fetchLimit}
    `.execute(this.#trx);

    return toPage(res.rows.map(mapRow), filter.limit);
  }
}

export const kyselyAuditoriaReader: AuditoriaReaderFactory = (trx) => new KyselyAuditoriaReader(trx);
