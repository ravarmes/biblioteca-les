// Portas do módulo Circulação (Clean Architecture: interfaces puras em dominio/, sem dependência de Kysely ou HTTP).
import type { SituacaoDoExemplar } from "@biblioteca/contract";
import type { ModuleScope, PageResult } from "@biblioteca/core";
import type { Aluno, AlunoDaSecretaria, AlunoProps } from "./aluno.ts";
import type { CalendarioAcademico } from "./calendario.ts";
import type { Cancelamento, EmprestimoProps } from "./emprestimo.ts";
import type { ExemplarProps } from "./exemplar.ts";
import type { MultaProps } from "./multa.ts";
import type { CodigoDeBarras, Matricula } from "./objetos-de-valor.ts";
import type { ReservaProps } from "./reserva.ts";
import type { TabelaDeMultaProps } from "./tabela-de-multa.ts";

export type { AlunoDaSecretaria, AlunoProps };

export const CIRCULACAO_SCOPE: ModuleScope = {
  role: "mod_circulacao",
  searchPath: "circulacao",
};

export interface FiltroDeExemplares {
  readonly obraId?: string;
  readonly situacao?: SituacaoDoExemplar;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ContagemDeExemplaresPorObra {
  readonly exemplaresDisponiveis: number;
  readonly exemplaresEmprestados: number;
  readonly exemplaresReservados: number;
  readonly exemplaresBaixados: number;
  readonly reservasAguardando: number;
}

export interface CirculacaoRepository {
  // Alunos
  sincronizarAlunoDaSecretaria(alunoDaSecretaria: AlunoDaSecretaria, nowIso: string): Promise<AlunoProps>;
  buscarAlunoPorId(alunoId: string): Promise<AlunoProps | null>;
  buscarAlunoPorMatricula(matricula: Matricula): Promise<AlunoProps | null>;
  /** O agregado Aluno inteiro: o aluno, os empréstimos ativos e as multas pendentes; `null` se não existe. */
  carregarAluno(alunoId: string): Promise<Aluno | null>;
  /**
   * Grava o agregado Aluno inteiro: a versão sobe 1 só se ainda for `versaoEsperada` (senão
   * `version-conflict`) e os empréstimos criados pela raiz entram junto. É o único caminho para criar um
   * empréstimo: não há `inserirEmprestimo` na porta, e a regra dos 3 ativos mora só no `Aluno.tomarEmprestado`.
   */
  salvarAluno(aluno: Aluno, versaoEsperada: number): Promise<Aluno>;

  // Exemplares
  inserirExemplar(exemplar: ExemplarProps): Promise<ExemplarProps>;
  /**
   * Insere o exemplar só se o código ainda não existir (`ON CONFLICT (codigo_de_barras) DO NOTHING`): devolve `null`, sem
   * erro, quando o código já pertence a outro exemplar. Atômico no banco, então vale mesmo contra um cadastro
   * manual concorrente (ADR-0031); o cadastro manual usa `inserirExemplar`, que recusa com `codigo-de-barras-ja-cadastrado`.
   */
  inserirExemplarSeAusente(exemplar: ExemplarProps): Promise<ExemplarProps | null>;
  buscarExemplarPorId(exemplarId: string): Promise<ExemplarProps | null>;
  buscarExemplaresPorIds(exemplarIds: readonly string[]): Promise<ExemplarProps[]>;
  buscarExemplarPorCodigoDeBarras(codigoDeBarras: CodigoDeBarras): Promise<ExemplarProps | null>;
  /** Os exemplares já cadastrados com algum dos códigos (sem ordem garantida); lista vazia não consulta nada. */
  buscarExemplaresPorCodigosDeBarras(codigosDeBarras: readonly CodigoDeBarras[]): Promise<ExemplarProps[]>;
  atualizarExemplarComVersao(exemplar: ExemplarProps, versaoEsperada: number): Promise<ExemplarProps>;
  listarExemplares(filter: FiltroDeExemplares): Promise<PageResult<ExemplarProps>>;
  contarPorObra(obraId: string): Promise<ContagemDeExemplaresPorObra>;

  // Empréstimos
  buscarEmprestimoPorId(emprestimoId: string): Promise<EmprestimoProps | null>;
  buscarEmprestimoAtivoPorExemplar(exemplarId: string): Promise<EmprestimoProps | null>;
  atualizarEmprestimoComVersao(emprestimo: EmprestimoProps, versaoEsperada: number): Promise<EmprestimoProps>;
  listarEmprestimosAtivosPorAluno(alunoId: string): Promise<EmprestimoProps[]>;
  /** Acrescenta o cancelamento ao histórico; um empréstimo só pode ter um (ADR-0034). */
  registrarCancelamentoDeEmprestimo(cancelamento: Cancelamento): Promise<void>;

  // Multas
  inserirMulta(multa: MultaProps): Promise<MultaProps>;
  buscarMultaPorId(multaId: string): Promise<MultaProps | null>;
  atualizarMultaComVersao(multa: MultaProps, versaoEsperada: number): Promise<MultaProps>;
  listarMultasPorAluno(alunoId: string): Promise<MultaProps[]>;

  // Reservas
  inserirReserva(reserva: ReservaProps): Promise<ReservaProps>;
  buscarReservaPorId(reservaId: string): Promise<ReservaProps | null>;
  atualizarReservaComVersao(reserva: ReservaProps, versaoEsperada: number): Promise<ReservaProps>;
  temReservaAtiva(alunoId: string, obraId: string): Promise<boolean>;
  temReservaAguardandoNaObra(obraId: string): Promise<boolean>;
  buscarProximaReservaDaFila(obraId: string): Promise<ReservaProps | null>;
  listarReservasAtivasPorAluno(alunoId: string): Promise<ReservaProps[]>;
  listarReservasPorAluno(alunoId: string): Promise<ReservaProps[]>;
}

/** O valor diário da multa (ADR-0035): um registro só, com versão própria e sem relação com os outros agregados. */
export interface TabelaDeMultaRepository {
  obterAtual(): Promise<TabelaDeMultaProps>;
  atualizarComVersao(proximo: TabelaDeMultaProps, versaoEsperada: number): Promise<TabelaDeMultaProps>;
}

export interface SecretariaPort {
  buscarPorMatricula(matricula: Matricula): Promise<AlunoDaSecretaria | null>;
}

export interface CalendarioAcademicoPort {
  obterCalendario(): Promise<CalendarioAcademico>;
}
