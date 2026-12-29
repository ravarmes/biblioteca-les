// Repositório PostgreSQL (schema circulacao, role mod_circulacao) via Kysely.
import type { SituacaoDaMulta, SituacaoDaReserva, SituacaoDoEmprestimo, SituacaoDoExemplar } from "@biblioteca/contract";
import { decodeCursor, newUuidV7, type PageResult, ProblemError, toPage, typed } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import { Aluno, type AlunoDaSecretaria, type AlunoProps } from "../dominio/aluno.ts";
import type { Cancelamento, EmprestimoProps } from "../dominio/emprestimo.ts";
import type { ExemplarProps } from "../dominio/exemplar.ts";
import type { MultaProps } from "../dominio/multa.ts";
import { CodigoDeBarras, Dinheiro, Email, Matricula } from "../dominio/objetos-de-valor.ts";
import type {
  CirculacaoRepository,
  ContagemDeExemplaresPorObra,
  EmprestimosDaObra,
  FiltroDeEmprestimosPorObra,
  FiltroDeExemplares,
  FiltroDeReservasPorAluno,
  ReservasDoAluno,
} from "../dominio/ports.ts";
import type { ReservaProps } from "../dominio/reserva.ts";

export type CirculacaoRepositoryFactory = (trx: Kysely<unknown>) => CirculacaoRepository;

interface AlunoRow {
  readonly id: string;
  readonly matricula: string;
  readonly nome: string;
  readonly email: string;
  readonly versao: number;
  readonly criado_em: Date | string;
  readonly atualizado_em: Date | string;
}

interface ExemplarRow {
  readonly id: string;
  readonly obra_id: string;
  readonly codigo_de_barras: string;
  readonly situacao: SituacaoDoExemplar;
  readonly versao: number;
  readonly criado_em: Date | string;
  readonly atualizado_em: Date | string;
}

interface EmprestimoRow {
  readonly id: string;
  readonly exemplar_id: string;
  readonly aluno_id: string;
  readonly obra_id: string;
  readonly data_emprestimo: string;
  readonly data_prevista: string;
  readonly data_devolucao: string | null;
  readonly quantidade_renovacoes: number;
  readonly situacao: SituacaoDoEmprestimo;
  readonly versao: number;
}

interface MultaRow {
  readonly id: string;
  readonly aluno_id: string;
  readonly emprestimo_id: string;
  readonly dias_de_atraso: number;
  readonly valor_diario_centavos: number;
  readonly valor_centavos: number;
  readonly situacao: SituacaoDaMulta;
  readonly criado_em: Date | string;
  readonly quitada_em: Date | string | null;
  readonly versao: number;
}

interface ReservaRow {
  readonly id: string;
  readonly obra_id: string;
  readonly aluno_id: string;
  readonly exemplar_atribuido_id: string | null;
  readonly situacao: SituacaoDaReserva;
  readonly criado_em: Date | string;
  readonly expira_em: Date | string | null;
  readonly versao: number;
}

interface CirculacaoDb {
  "circulacao.alunos": AlunoRow;
  "circulacao.exemplares": ExemplarRow;
  "circulacao.emprestimos": EmprestimoRow;
  "circulacao.multas": MultaRow;
  "circulacao.reservas": ReservaRow;
}

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function mapearAluno(row: AlunoRow): AlunoProps {
  return {
    id: row.id,
    matricula: Matricula.de(row.matricula),
    nome: row.nome,
    email: Email.de(row.email),
    versao: row.versao,
    criadoEm: toIso(row.criado_em),
    atualizadoEm: toIso(row.atualizado_em),
  };
}

function mapearExemplar(row: ExemplarRow): ExemplarProps {
  return {
    id: row.id,
    obraId: row.obra_id,
    codigoDeBarras: CodigoDeBarras.de(row.codigo_de_barras),
    situacao: row.situacao,
    versao: row.versao,
    criadoEm: toIso(row.criado_em),
    atualizadoEm: toIso(row.atualizado_em),
  };
}

function mapearEmprestimo(row: EmprestimoRow): EmprestimoProps {
  return {
    id: row.id,
    exemplarId: row.exemplar_id,
    alunoId: row.aluno_id,
    obraId: row.obra_id,
    dataEmprestimo: row.data_emprestimo,
    dataPrevista: row.data_prevista,
    dataDevolucao: row.data_devolucao,
    quantidadeRenovacoes: row.quantidade_renovacoes,
    situacao: row.situacao,
    versao: row.versao,
  };
}

function mapearMulta(row: MultaRow): MultaProps {
  return {
    id: row.id,
    alunoId: row.aluno_id,
    emprestimoId: row.emprestimo_id,
    diasDeAtraso: row.dias_de_atraso,
    valorDiario: Dinheiro.deCentavos(row.valor_diario_centavos),
    valor: Dinheiro.deCentavos(row.valor_centavos),
    situacao: row.situacao,
    criadoEm: toIso(row.criado_em),
    quitadaEm: row.quitada_em ? toIso(row.quitada_em) : null,
    versao: row.versao,
  };
}

function mapearReserva(row: ReservaRow): ReservaProps {
  return {
    id: row.id,
    obraId: row.obra_id,
    alunoId: row.aluno_id,
    exemplarAtribuidoId: row.exemplar_atribuido_id,
    situacao: row.situacao,
    criadoEm: toIso(row.criado_em),
    expiraEm: row.expira_em ? toIso(row.expira_em) : null,
    versao: row.versao,
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

export class KyselyCirculacaoRepository implements CirculacaoRepository {
  readonly #trx: Kysely<CirculacaoDb>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = typed<CirculacaoDb>(trx);
  }

  async sincronizarAlunoDaSecretaria(alunoDaSecretaria: AlunoDaSecretaria, nowIso: string): Promise<AlunoProps> {
    const id = newUuidV7();
    const res = await sql<AlunoRow>`
      INSERT INTO circulacao.alunos (id, matricula, nome, email, versao, criado_em, atualizado_em)
      VALUES (
        ${id}::uuid,
        ${alunoDaSecretaria.matricula.valor},
        ${alunoDaSecretaria.nome},
        ${alunoDaSecretaria.email.valor},
        1,
        ${nowIso}::timestamptz,
        ${nowIso}::timestamptz
      )
      ON CONFLICT (matricula) DO UPDATE SET
        nome = EXCLUDED.nome,
        email = EXCLUDED.email,
        versao = CASE
          WHEN circulacao.alunos.nome <> EXCLUDED.nome OR circulacao.alunos.email <> EXCLUDED.email
            THEN circulacao.alunos.versao + 1
          ELSE circulacao.alunos.versao
        END,
        atualizado_em = CASE
          WHEN circulacao.alunos.nome <> EXCLUDED.nome OR circulacao.alunos.email <> EXCLUDED.email
            THEN EXCLUDED.atualizado_em
          ELSE circulacao.alunos.atualizado_em
        END
      RETURNING id, matricula, nome, email, versao, criado_em, atualizado_em
    `.execute(this.#trx);
    return mapearAluno(res.rows[0]!);
  }

  async buscarAlunoPorId(alunoId: string): Promise<AlunoProps | null> {
    const res = await sql<AlunoRow>`
      SELECT id, matricula, nome, email, versao, criado_em, atualizado_em
      FROM circulacao.alunos
      WHERE id = ${alunoId}::uuid
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearAluno(res.rows[0]) : null;
  }

  async buscarAlunoPorMatricula(matricula: Matricula): Promise<AlunoProps | null> {
    const res = await sql<AlunoRow>`
      SELECT id, matricula, nome, email, versao, criado_em, atualizado_em
      FROM circulacao.alunos
      WHERE matricula = ${matricula.valor}
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearAluno(res.rows[0]) : null;
  }

  async carregarAluno(alunoId: string): Promise<Aluno | null> {
    const props = await this.buscarAlunoPorId(alunoId);
    if (!props) return null;
    const [emprestimosAtivos, multasPendentes] = await Promise.all([
      this.listarEmprestimosAtivosPorAluno(alunoId),
      this.#listarMultasPendentesPorAluno(alunoId),
    ]);
    return Aluno.reconstituir(props, { emprestimosAtivos, multasPendentes });
  }

  async salvarAluno(aluno: Aluno, versaoEsperada: number): Promise<Aluno> {
    const props = aluno.props;
    const res = await sql<{ id: string }>`
      UPDATE circulacao.alunos
      SET nome = ${props.nome}, email = ${props.email.valor}, versao = ${props.versao},
        atualizado_em = ${props.atualizadoEm}::timestamptz
      WHERE id = ${props.id}::uuid AND versao = ${versaoEsperada}
      RETURNING id
    `.execute(this.#trx);
    if (!res.rows[0]) {
      const atual = await this.buscarAlunoPorId(props.id);
      if (!atual) throw new ProblemError("not-found", { detail: "Aluno não encontrado." });
      throw new ProblemError("version-conflict", {
        detail: "O aluno foi alterado por outra operação; recarregue os dados.",
        currentVersion: atual.versao,
      });
    }
    // Os empréstimos ativos do agregado: os que já estavam no banco ficam como estão; o criado pela raiz entra.
    for (const emprestimo of aluno.emprestimosAtivos) {
      await this.#inserirEmprestimoSeAusente(emprestimo.props);
    }
    return aluno;
  }

  async inserirExemplar(exemplar: ExemplarProps): Promise<ExemplarProps> {
    try {
      const res = await sql<ExemplarRow>`
        INSERT INTO circulacao.exemplares (id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em)
        VALUES (
          ${exemplar.id}::uuid,
          ${exemplar.obraId}::uuid,
          ${exemplar.codigoDeBarras.valor},
          ${exemplar.situacao},
          ${exemplar.versao},
          ${exemplar.criadoEm}::timestamptz,
          ${exemplar.atualizadoEm}::timestamptz
        )
        RETURNING id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
      `.execute(this.#trx);
      return mapearExemplar(res.rows[0]!);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ProblemError("codigo-de-barras-ja-cadastrado", { detail: `Código de barras '${exemplar.codigoDeBarras.valor}' já cadastrado.` });
      }
      throw error;
    }
  }

  async inserirExemplarSeAusente(exemplar: ExemplarProps): Promise<ExemplarProps | null> {
    const res = await sql<ExemplarRow>`
      INSERT INTO circulacao.exemplares (id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em)
      VALUES (
        ${exemplar.id}::uuid,
        ${exemplar.obraId}::uuid,
        ${exemplar.codigoDeBarras.valor},
        ${exemplar.situacao},
        ${exemplar.versao},
        ${exemplar.criadoEm}::timestamptz,
        ${exemplar.atualizadoEm}::timestamptz
      )
      ON CONFLICT (codigo_de_barras) DO NOTHING
      RETURNING id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
    `.execute(this.#trx);
    return res.rows[0] ? mapearExemplar(res.rows[0]) : null;
  }

  async buscarExemplarPorId(exemplarId: string): Promise<ExemplarProps | null> {
    const res = await sql<ExemplarRow>`
      SELECT id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
      FROM circulacao.exemplares
      WHERE id = ${exemplarId}::uuid
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearExemplar(res.rows[0]) : null;
  }

  async buscarExemplaresPorIds(exemplarIds: readonly string[]): Promise<ExemplarProps[]> {
    const valid = [...new Set(exemplarIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (valid.length === 0) return [];
    const params = sql.join(valid.map((id) => sql`${id}::uuid`));
    const res = await sql<ExemplarRow>`
      SELECT id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
      FROM circulacao.exemplares
      WHERE id IN (${params})
    `.execute(this.#trx);
    return res.rows.map(mapearExemplar);
  }

  async buscarExemplarPorCodigoDeBarras(codigoDeBarras: CodigoDeBarras): Promise<ExemplarProps | null> {
    const res = await sql<ExemplarRow>`
      SELECT id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
      FROM circulacao.exemplares
      WHERE codigo_de_barras = ${codigoDeBarras.valor}
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearExemplar(res.rows[0]) : null;
  }

  async buscarExemplaresPorCodigosDeBarras(codigosDeBarras: readonly CodigoDeBarras[]): Promise<ExemplarProps[]> {
    const values = [...new Set(codigosDeBarras.map((codigoDeBarras) => codigoDeBarras.valor))];
    if (values.length === 0) return [];
    const res = await sql<ExemplarRow>`
      SELECT id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
      FROM circulacao.exemplares
      WHERE codigo_de_barras IN (${sql.join(values)})
    `.execute(this.#trx);
    return res.rows.map(mapearExemplar);
  }

  async atualizarExemplarComVersao(exemplar: ExemplarProps, versaoEsperada: number): Promise<ExemplarProps> {
    const res = await sql<ExemplarRow>`
      UPDATE circulacao.exemplares
      SET situacao = ${exemplar.situacao}, versao = versao + 1, atualizado_em = ${exemplar.atualizadoEm}::timestamptz
      WHERE id = ${exemplar.id}::uuid AND versao = ${versaoEsperada}
      RETURNING id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
    `.execute(this.#trx);
    if (res.rows[0]) return mapearExemplar(res.rows[0]);

    const atual = await this.buscarExemplarPorId(exemplar.id);
    if (!atual) throw new ProblemError("not-found", { detail: "Exemplar não encontrado." });
    throw new ProblemError("version-conflict", {
      detail: "O exemplar foi alterado por outra operação; recarregue os dados.",
      currentVersion: atual.versao,
    });
  }

  async listarExemplares(filter: FiltroDeExemplares): Promise<PageResult<ExemplarProps>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : null;
    const conditions = [];
    if (filter.obraId) conditions.push(sql`obra_id = ${filter.obraId}::uuid`);
    if (filter.situacao) conditions.push(sql`situacao = ${filter.situacao}`);
    if (cursorId) conditions.push(sql`id < ${cursorId}::uuid`);
    const whereClause = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const fetchLimit = filter.limit + 1;

    const res = await sql<ExemplarRow>`
      SELECT id, obra_id, codigo_de_barras, situacao, versao, criado_em, atualizado_em
      FROM circulacao.exemplares
      ${whereClause}
      ORDER BY id DESC
      LIMIT ${fetchLimit}
    `.execute(this.#trx);
    return toPage(res.rows.map(mapearExemplar), filter.limit);
  }

  async contarPorObra(obraId: string): Promise<ContagemDeExemplaresPorObra> {
    const exemplarRes = await sql<{ situacao: SituacaoDoExemplar; total: string | number }>`
      SELECT situacao, COUNT(*)::int AS total
      FROM circulacao.exemplares
      WHERE obra_id = ${obraId}::uuid
      GROUP BY situacao
    `.execute(this.#trx);

    let exemplaresDisponiveis = 0;
    let exemplaresEmprestados = 0;
    let exemplaresReservados = 0;
    let exemplaresBaixados = 0;
    for (const row of exemplarRes.rows) {
      const n = Number(row.total);
      if (row.situacao === "disponivel") exemplaresDisponiveis = n;
      else if (row.situacao === "emprestado") exemplaresEmprestados = n;
      else if (row.situacao === "reservado") exemplaresReservados = n;
      else if (row.situacao === "baixado") exemplaresBaixados = n;
    }

    const reservaRes = await sql<{ total: string | number }>`
      SELECT COUNT(*)::int AS total
      FROM circulacao.reservas
      WHERE obra_id = ${obraId}::uuid AND situacao = 'aguardando'
    `.execute(this.#trx);

    return {
      exemplaresDisponiveis,
      exemplaresEmprestados,
      exemplaresReservados,
      exemplaresBaixados,
      reservasAguardando: Number(reservaRes.rows[0]?.total ?? 0),
    };
  }

  async #inserirEmprestimoSeAusente(emprestimo: EmprestimoProps): Promise<void> {
    try {
      await sql`
        INSERT INTO circulacao.emprestimos (
          id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, data_devolucao, quantidade_renovacoes, situacao, versao
        ) VALUES (
          ${emprestimo.id}::uuid,
          ${emprestimo.exemplarId}::uuid,
          ${emprestimo.alunoId}::uuid,
          ${emprestimo.obraId}::uuid,
          ${emprestimo.dataEmprestimo},
          ${emprestimo.dataPrevista},
          ${emprestimo.dataDevolucao},
          ${emprestimo.quantidadeRenovacoes},
          ${emprestimo.situacao},
          ${emprestimo.versao}
        )
        ON CONFLICT (id) DO NOTHING
      `.execute(this.#trx);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ProblemError("situacao-do-exemplar-invalida", { detail: "Exemplar já possui empréstimo ativo." });
      }
      throw error;
    }
  }

  async buscarEmprestimoPorId(emprestimoId: string): Promise<EmprestimoProps | null> {
    const res = await sql<EmprestimoRow>`
      SELECT id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, data_devolucao, quantidade_renovacoes, situacao, versao
      FROM circulacao.emprestimos
      WHERE id = ${emprestimoId}::uuid
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearEmprestimo(res.rows[0]) : null;
  }

  async buscarEmprestimoAtivoPorExemplar(exemplarId: string): Promise<EmprestimoProps | null> {
    const res = await sql<EmprestimoRow>`
      SELECT id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, data_devolucao, quantidade_renovacoes, situacao, versao
      FROM circulacao.emprestimos
      WHERE exemplar_id = ${exemplarId}::uuid AND situacao = 'ativo'
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearEmprestimo(res.rows[0]) : null;
  }

  async atualizarEmprestimoComVersao(emprestimo: EmprestimoProps, versaoEsperada: number): Promise<EmprestimoProps> {
    const res = await sql<EmprestimoRow>`
      UPDATE circulacao.emprestimos
      SET
        data_prevista = ${emprestimo.dataPrevista},
        data_devolucao = ${emprestimo.dataDevolucao},
        quantidade_renovacoes = ${emprestimo.quantidadeRenovacoes},
        situacao = ${emprestimo.situacao},
        versao = versao + 1,
        atualizado_em = now()
      WHERE id = ${emprestimo.id}::uuid AND versao = ${versaoEsperada}
      RETURNING id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, data_devolucao, quantidade_renovacoes, situacao, versao
    `.execute(this.#trx);
    if (res.rows[0]) return mapearEmprestimo(res.rows[0]);

    const atual = await this.buscarEmprestimoPorId(emprestimo.id);
    if (!atual) throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
    throw new ProblemError("version-conflict", {
      detail: "O empréstimo foi modificado em paralelo; recarregue os dados.",
      currentVersion: atual.versao,
    });
  }

  async listarEmprestimosAtivosPorAluno(alunoId: string): Promise<EmprestimoProps[]> {
    const res = await sql<EmprestimoRow>`
      SELECT id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, data_devolucao, quantidade_renovacoes, situacao, versao
      FROM circulacao.emprestimos
      WHERE aluno_id = ${alunoId}::uuid AND situacao = 'ativo'
      ORDER BY id DESC
    `.execute(this.#trx);
    return res.rows.map(mapearEmprestimo);
  }

  async registrarCancelamentoDeEmprestimo(cancelamento: Cancelamento): Promise<void> {
    await sql`
      INSERT INTO circulacao.cancelamentos_de_emprestimo (emprestimo_id, motivo, cancelado_por, cancelado_em)
      VALUES (
        ${cancelamento.emprestimoId}::uuid,
        ${cancelamento.motivo},
        ${cancelamento.canceladoPor}::uuid,
        ${cancelamento.canceladoEm}::timestamptz
      )
    `.execute(this.#trx);
  }

  async inserirMulta(multa: MultaProps): Promise<MultaProps> {
    const res = await sql<MultaRow>`
      INSERT INTO circulacao.multas (
        id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao
      ) VALUES (
        ${multa.id}::uuid,
        ${multa.alunoId}::uuid,
        ${multa.emprestimoId}::uuid,
        ${multa.diasDeAtraso},
        ${multa.valorDiario.centavos},
        ${multa.valor.centavos},
        ${multa.situacao},
        ${multa.criadoEm}::timestamptz,
        ${multa.quitadaEm}::timestamptz,
        ${multa.versao}
      )
      RETURNING id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao
    `.execute(this.#trx);
    return mapearMulta(res.rows[0]!);
  }

  async buscarMultaPorId(multaId: string): Promise<MultaProps | null> {
    const res = await sql<MultaRow>`
      SELECT id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao
      FROM circulacao.multas
      WHERE id = ${multaId}::uuid
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearMulta(res.rows[0]) : null;
  }

  async atualizarMultaComVersao(multa: MultaProps, versaoEsperada: number): Promise<MultaProps> {
    const res = await sql<MultaRow>`
      UPDATE circulacao.multas
      SET situacao = ${multa.situacao}, quitada_em = ${multa.quitadaEm}::timestamptz, versao = versao + 1
      WHERE id = ${multa.id}::uuid AND versao = ${versaoEsperada}
      RETURNING id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao
    `.execute(this.#trx);
    if (res.rows[0]) return mapearMulta(res.rows[0]);

    const atual = await this.buscarMultaPorId(multa.id);
    if (!atual) throw new ProblemError("not-found", { detail: "Multa não encontrada." });
    throw new ProblemError("version-conflict", {
      detail: "A multa foi atualizada por outra operação; recarregue antes de quitar.",
      currentVersion: atual.versao,
    });
  }

  async #listarMultasPendentesPorAluno(alunoId: string): Promise<MultaProps[]> {
    const res = await sql<MultaRow>`
      SELECT id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao
      FROM circulacao.multas
      WHERE aluno_id = ${alunoId}::uuid AND situacao = 'pendente'
      ORDER BY id DESC
    `.execute(this.#trx);
    return res.rows.map(mapearMulta);
  }

  async listarMultasPorAluno(alunoId: string): Promise<MultaProps[]> {
    const res = await sql<MultaRow>`
      SELECT id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao
      FROM circulacao.multas
      WHERE aluno_id = ${alunoId}::uuid
      ORDER BY id DESC
    `.execute(this.#trx);
    return res.rows.map(mapearMulta);
  }

  async inserirReserva(reserva: ReservaProps): Promise<ReservaProps> {
    try {
      const res = await sql<ReservaRow>`
        INSERT INTO circulacao.reservas (
          id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
        ) VALUES (
          ${reserva.id}::uuid,
          ${reserva.obraId}::uuid,
          ${reserva.alunoId}::uuid,
          ${reserva.exemplarAtribuidoId}::uuid,
          ${reserva.situacao},
          ${reserva.criadoEm}::timestamptz,
          ${reserva.expiraEm}::timestamptz,
          ${reserva.versao}
        )
        RETURNING id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
      `.execute(this.#trx);
      return mapearReserva(res.rows[0]!);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ProblemError("reserva-ja-existe", { detail: "Aluno já possui reserva ativa para esta obra." });
      }
      throw error;
    }
  }

  async buscarReservaPorId(reservaId: string): Promise<ReservaProps | null> {
    const res = await sql<ReservaRow>`
      SELECT id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
      FROM circulacao.reservas
      WHERE id = ${reservaId}::uuid
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearReserva(res.rows[0]) : null;
  }

  async atualizarReservaComVersao(reserva: ReservaProps, versaoEsperada: number): Promise<ReservaProps> {
    const res = await sql<ReservaRow>`
      UPDATE circulacao.reservas
      SET
        exemplar_atribuido_id = ${reserva.exemplarAtribuidoId}::uuid,
        situacao = ${reserva.situacao},
        expira_em = ${reserva.expiraEm}::timestamptz,
        versao = versao + 1
      WHERE id = ${reserva.id}::uuid AND versao = ${versaoEsperada}
      RETURNING id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
    `.execute(this.#trx);
    if (res.rows[0]) return mapearReserva(res.rows[0]);

    const atual = await this.buscarReservaPorId(reserva.id);
    if (!atual) throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
    throw new ProblemError("version-conflict", {
      detail: "A reserva foi alterada em paralelo; recarregue os dados.",
      currentVersion: atual.versao,
    });
  }

  async temReservaAtiva(alunoId: string, obraId: string): Promise<boolean> {
    const res = await sql<{ encontrado: number }>`
      SELECT 1 AS encontrado
      FROM circulacao.reservas
      WHERE aluno_id = ${alunoId}::uuid AND obra_id = ${obraId}::uuid AND situacao IN ('aguardando', 'pronta')
      LIMIT 1
    `.execute(this.#trx);
    return res.rows.length > 0;
  }

  async temReservaAguardandoNaObra(obraId: string): Promise<boolean> {
    const res = await sql<{ encontrado: number }>`
      SELECT 1 AS encontrado
      FROM circulacao.reservas
      WHERE obra_id = ${obraId}::uuid AND situacao = 'aguardando'
      LIMIT 1
    `.execute(this.#trx);
    return res.rows.length > 0;
  }

  async bloquearFilaDaObra(obraId: string): Promise<void> {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`circulacao.fila:${obraId}`}, 0))`.execute(this.#trx);
  }

  async buscarProximaReservaDaFila(obraId: string): Promise<ReservaProps | null> {
    const res = await sql<ReservaRow>`
      SELECT id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
      FROM circulacao.reservas
      WHERE obra_id = ${obraId}::uuid AND situacao = 'aguardando'
      ORDER BY criado_em ASC, id ASC
      LIMIT 1
    `.execute(this.#trx);
    return res.rows[0] ? mapearReserva(res.rows[0]) : null;
  }

  async listarReservasAtivasPorAluno(alunoId: string): Promise<ReservaProps[]> {
    const res = await sql<ReservaRow>`
      SELECT id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
      FROM circulacao.reservas
      WHERE aluno_id = ${alunoId}::uuid AND situacao IN ('aguardando', 'pronta')
      ORDER BY id DESC
    `.execute(this.#trx);
    return res.rows.map(mapearReserva);
  }

  async listarReservasPorAluno(alunoId: string): Promise<ReservaProps[]> {
    const res = await sql<ReservaRow>`
      SELECT id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao
      FROM circulacao.reservas
      WHERE aluno_id = ${alunoId}::uuid
      ORDER BY id DESC
      LIMIT 30
    `.execute(this.#trx);
    return res.rows.map(mapearReserva);
  }

  async contarReservasPorAluno(filtro: FiltroDeReservasPorAluno): Promise<ReservasDoAluno[]> {
    const porSituacao = filtro.situacao ? sql`AND r.situacao = ${filtro.situacao}` : sql``;
    const res = await sql<ReservasDoAluno>`
      SELECT
        a.matricula AS "matriculaAluno",
        a.nome AS "nomeAluno",
        COUNT(*)::int AS reservas,
        (COUNT(*) FILTER (WHERE r.situacao = 'aguardando'))::int AS aguardando,
        (COUNT(*) FILTER (WHERE r.situacao = 'pronta'))::int AS prontas,
        (COUNT(*) FILTER (WHERE r.situacao = 'concluida'))::int AS concluidas,
        (COUNT(*) FILTER (WHERE r.situacao = 'expirada'))::int AS expiradas,
        (COUNT(*) FILTER (WHERE r.situacao = 'cancelada'))::int AS canceladas
      FROM circulacao.reservas r
      JOIN circulacao.alunos a ON a.id = r.aluno_id
      WHERE r.criado_em >= ${filtro.dataInicio}::timestamp AT TIME ZONE 'UTC'
        AND r.criado_em < (${filtro.dataTermino}::timestamp + INTERVAL '1 day') AT TIME ZONE 'UTC'
        ${porSituacao}
      GROUP BY a.id, a.matricula, a.nome
    `.execute(this.#trx);
    return res.rows;
  }

  async contarEmprestimosPorObra(filtro: FiltroDeEmprestimosPorObra): Promise<EmprestimosDaObra[]> {
    const porSituacao = filtro.situacao ? sql`e.situacao = ${filtro.situacao}` : sql`e.situacao <> 'cancelado'`;
    // As datas do empréstimo são texto `AAAA-MM-DD`: a comparação de texto é a do calendário.
    const res = await sql<Omit<EmprestimosDaObra, "multasCentavos"> & { readonly multasCentavos: string | number }>`
      SELECT
        e.obra_id AS "obraId",
        COUNT(*)::int AS emprestimos,
        SUM(e.quantidade_renovacoes)::int AS renovacoes,
        (COUNT(*) FILTER (WHERE e.data_devolucao > e.data_prevista))::int AS "devolvidosComAtraso",
        COALESCE(SUM(m.valor_centavos), 0) AS "multasCentavos"
      FROM circulacao.emprestimos e
      LEFT JOIN (
        SELECT emprestimo_id, SUM(valor_centavos) AS valor_centavos FROM circulacao.multas GROUP BY emprestimo_id
      ) m ON m.emprestimo_id = e.id
      WHERE e.data_emprestimo BETWEEN ${filtro.dataInicio} AND ${filtro.dataTermino} AND ${porSituacao}
      GROUP BY e.obra_id
    `.execute(this.#trx);
    return res.rows.map((row) => ({ ...row, multasCentavos: Number(row.multasCentavos) }));
  }
}

export const kyselyCirculacaoRepository: CirculacaoRepositoryFactory = (trx) => new KyselyCirculacaoRepository(trx);
