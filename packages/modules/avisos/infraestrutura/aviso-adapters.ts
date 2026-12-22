import type { AvisoDto } from "@biblioteca/contract";
import { decodeCursor, type PageResult, toPage, typed } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import type { AvisoRepository, EnvioDeEmailPort, FiltroDeAvisos, MensagemDeEmail } from "../dominio/aviso-ports.ts";

export type AvisoRepositoryFactory = (trx: Kysely<unknown>) => AvisoRepository;

export class InMemoryEnvioDeEmail implements EnvioDeEmailPort {
  readonly mensagensEnviadas: MensagemDeEmail[] = [];

  async enviar(mensagem: MensagemDeEmail): Promise<void> {
    this.mensagensEnviadas.push(mensagem);
  }
}

export class InMemoryAvisoRepository implements AvisoRepository {
  readonly porChave = new Map<string, AvisoDto>();

  async inserirSeAusente(
    aviso: AvisoDto,
  ): Promise<{ readonly inserido: boolean; readonly registro: AvisoDto }> {
    const existente = this.porChave.get(aviso.chaveDeIdempotencia);
    if (existente) {
      return { inserido: false, registro: { ...existente, situacao: "ignorado" } };
    }
    this.porChave.set(aviso.chaveDeIdempotencia, aviso);
    return { inserido: true, registro: aviso };
  }

  async listar(filter: FiltroDeAvisos): Promise<PageResult<AvisoDto>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : undefined;
    const filtered = Array.from(this.porChave.values())
      .filter((aviso) => {
        if (filter.matriculaAluno && aviso.matriculaAluno !== filter.matriculaAluno) return false;
        if (cursorId && aviso.id >= cursorId) return false;
        return true;
      })
      .sort((a, b) => (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));

    return toPage(filtered, filter.limit);
  }
}

interface AvisoRow {
  readonly id: string;
  readonly evento_id: string;
  readonly reserva_id: string;
  readonly obra_id: string;
  readonly titulo_obra: string;
  readonly aluno_id: string;
  readonly matricula_aluno: string;
  readonly email_destinatario: string;
  readonly chave_de_idempotencia: string;
  readonly assunto: string;
  readonly corpo: string;
  readonly situacao: "enviado" | "ignorado";
  readonly criado_em: Date | string;
}

interface AvisosDb {
  "avisos.envios": AvisoRow;
}

function mapRow(row: AvisoRow): AvisoDto {
  return {
    id: row.id,
    eventoId: row.evento_id,
    reservaId: row.reserva_id,
    obraId: row.obra_id,
    tituloObra: row.titulo_obra,
    alunoId: row.aluno_id,
    matriculaAluno: row.matricula_aluno,
    emailDestinatario: row.email_destinatario,
    chaveDeIdempotencia: row.chave_de_idempotencia,
    assunto: row.assunto,
    corpo: row.corpo,
    situacao: row.situacao,
    criadoEm: row.criado_em instanceof Date ? row.criado_em.toISOString() : new Date(row.criado_em).toISOString(),
  };
}

export class KyselyAvisoRepository implements AvisoRepository {
  readonly #trx: Kysely<AvisosDb>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = typed<AvisosDb>(trx);
  }

  async inserirSeAusente(
    aviso: AvisoDto,
  ): Promise<{ readonly inserido: boolean; readonly registro: AvisoDto }> {
    const res = await sql<AvisoRow>`
      INSERT INTO avisos.envios (
        id, evento_id, reserva_id, obra_id, titulo_obra, aluno_id, matricula_aluno,
        email_destinatario, chave_de_idempotencia, assunto, corpo, situacao, criado_em
      ) VALUES (
        ${aviso.id}::uuid,
        ${aviso.eventoId}::uuid,
        ${aviso.reservaId}::uuid,
        ${aviso.obraId}::uuid,
        ${aviso.tituloObra},
        ${aviso.alunoId}::uuid,
        ${aviso.matriculaAluno},
        ${aviso.emailDestinatario},
        ${aviso.chaveDeIdempotencia},
        ${aviso.assunto},
        ${aviso.corpo},
        ${aviso.situacao},
        ${aviso.criadoEm}::timestamptz
      )
      ON CONFLICT (chave_de_idempotencia) DO NOTHING
      RETURNING id, evento_id, reserva_id, obra_id, titulo_obra, aluno_id, matricula_aluno,
                email_destinatario, chave_de_idempotencia, assunto, corpo, situacao, criado_em
    `.execute(this.#trx);

    if (res.rows[0]) {
      return { inserido: true, registro: mapRow(res.rows[0]) };
    }

    const existente = await sql<AvisoRow>`
      SELECT id, evento_id, reserva_id, obra_id, titulo_obra, aluno_id, matricula_aluno,
             email_destinatario, chave_de_idempotencia, assunto, corpo, situacao, criado_em
      FROM avisos.envios
      WHERE chave_de_idempotencia = ${aviso.chaveDeIdempotencia}
      LIMIT 1
    `.execute(this.#trx);

    const row = existente.rows[0]!;
    return {
      inserido: false,
      registro: { ...mapRow(row), situacao: "ignorado" },
    };
  }

  async listar(filter: FiltroDeAvisos): Promise<PageResult<AvisoDto>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : null;
    const conditions = [];
    if (filter.matriculaAluno) {
      conditions.push(sql`matricula_aluno = ${filter.matriculaAluno}`);
    }
    if (cursorId) {
      conditions.push(sql`id < ${cursorId}::uuid`);
    }
    const whereClause = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const fetchLimit = filter.limit + 1;

    const res = await sql<AvisoRow>`
      SELECT id, evento_id, reserva_id, obra_id, titulo_obra, aluno_id, matricula_aluno,
             email_destinatario, chave_de_idempotencia, assunto, corpo, situacao, criado_em
      FROM avisos.envios
      ${whereClause}
      ORDER BY id DESC
      LIMIT ${fetchLimit}
    `.execute(this.#trx);

    return toPage(res.rows.map(mapRow), filter.limit);
  }
}

export const kyselyAvisoRepository: AvisoRepositoryFactory = (trx) => new KyselyAvisoRepository(trx);
