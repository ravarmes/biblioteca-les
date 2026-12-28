import { decodeCursor, type PageResult, ProblemError, toPage } from "@biblioteca/core";
import { Aluno, type AlunoDaSecretaria, type AlunoProps, type PartesDoAluno } from "../dominio/aluno.ts";
import type { Cancelamento, EmprestimoProps } from "../dominio/emprestimo.ts";
import type { ExemplarProps } from "../dominio/exemplar.ts";
import type { MultaProps } from "../dominio/multa.ts";
import type { CodigoDeBarras, Matricula } from "../dominio/objetos-de-valor.ts";
import type { CirculacaoRepository, ContagemDeExemplaresPorObra, FiltroDeExemplares } from "../dominio/ports.ts";
import type { ReservaProps } from "../dominio/reserva.ts";

export class InMemoryCirculacaoRepository implements CirculacaoRepository {
  readonly alunos = new Map<string, AlunoProps>();
  readonly exemplares = new Map<string, ExemplarProps>();
  readonly emprestimos = new Map<string, EmprestimoProps>();
  readonly cancelamentos = new Map<string, Cancelamento>();
  readonly multas = new Map<string, MultaProps>();
  readonly reservas = new Map<string, ReservaProps>();

  async sincronizarAlunoDaSecretaria(alunoDaSecretaria: AlunoDaSecretaria, nowIso: string): Promise<AlunoProps> {
    const existente = await this.buscarAlunoPorMatricula(alunoDaSecretaria.matricula);
    if (!existente) {
      const criado = Aluno.daSecretaria(alunoDaSecretaria, nowIso).props;
      this.alunos.set(criado.id, criado);
      return criado;
    }
    const sincronizado = Aluno.reconstituir(existente, this.#partesDe(existente.id)).sincronizarComSecretaria(alunoDaSecretaria, nowIso).props;
    this.alunos.set(sincronizado.id, sincronizado);
    return sincronizado;
  }

  async buscarAlunoPorId(alunoId: string): Promise<AlunoProps | null> {
    return this.alunos.get(alunoId) ?? null;
  }

  async buscarAlunoPorMatricula(matricula: Matricula): Promise<AlunoProps | null> {
    for (const aluno of this.alunos.values()) {
      if (aluno.matricula.ehIgualA(matricula)) return aluno;
    }
    return null;
  }

  async carregarAluno(alunoId: string): Promise<Aluno | null> {
    const props = this.alunos.get(alunoId);
    return props ? Aluno.reconstituir(props, this.#partesDe(alunoId)) : null;
  }

  async salvarAluno(aluno: Aluno, versaoEsperada: number): Promise<Aluno> {
    const atual = this.alunos.get(aluno.props.id);
    if (!atual) {
      throw new ProblemError("not-found", { detail: "Aluno não encontrado." });
    }
    if (atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "O aluno foi alterado por outra operação; recarregue os dados.",
        currentVersion: atual.versao,
      });
    }
    const emprestimosNovos = aluno.emprestimosAtivos.map((emprestimo) => emprestimo.props).filter((emprestimo) => !this.emprestimos.has(emprestimo.id));
    for (const emprestimo of emprestimosNovos) {
      for (const existente of this.emprestimos.values()) {
        if (existente.exemplarId === emprestimo.exemplarId && existente.situacao === "ativo") {
          throw new ProblemError("situacao-do-exemplar-invalida", { detail: "Exemplar já possui empréstimo ativo." });
        }
      }
    }
    this.alunos.set(aluno.props.id, aluno.props);
    for (const emprestimo of emprestimosNovos) this.emprestimos.set(emprestimo.id, emprestimo);
    return aluno;
  }

  /** Os empréstimos ativos e as multas pendentes do aluno (as partes do agregado). */
  #partesDe(alunoId: string): PartesDoAluno {
    return {
      emprestimosAtivos: [...this.emprestimos.values()].filter((emprestimo) => emprestimo.alunoId === alunoId && emprestimo.situacao === "ativo"),
      multasPendentes: [...this.multas.values()].filter((multa) => multa.alunoId === alunoId && multa.situacao === "pendente"),
    };
  }

  async inserirExemplar(exemplar: ExemplarProps): Promise<ExemplarProps> {
    for (const existente of this.exemplares.values()) {
      if (existente.codigoDeBarras.ehIgualA(exemplar.codigoDeBarras)) {
        throw new ProblemError("codigo-de-barras-ja-cadastrado", { detail: `Código de barras '${exemplar.codigoDeBarras.valor}' já cadastrado.` });
      }
    }
    this.exemplares.set(exemplar.id, exemplar);
    return exemplar;
  }

  async inserirExemplarSeAusente(exemplar: ExemplarProps): Promise<ExemplarProps | null> {
    for (const existente of this.exemplares.values()) {
      if (existente.codigoDeBarras.ehIgualA(exemplar.codigoDeBarras)) return null;
    }
    this.exemplares.set(exemplar.id, exemplar);
    return exemplar;
  }

  async buscarExemplarPorId(exemplarId: string): Promise<ExemplarProps | null> {
    return this.exemplares.get(exemplarId) ?? null;
  }

  async buscarExemplaresPorIds(exemplarIds: readonly string[]): Promise<ExemplarProps[]> {
    const out: ExemplarProps[] = [];
    for (const id of new Set(exemplarIds)) {
      const exemplar = this.exemplares.get(id);
      if (exemplar) out.push(exemplar);
    }
    return out;
  }

  async buscarExemplarPorCodigoDeBarras(codigoDeBarras: CodigoDeBarras): Promise<ExemplarProps | null> {
    for (const exemplar of this.exemplares.values()) {
      if (exemplar.codigoDeBarras.ehIgualA(codigoDeBarras)) return exemplar;
    }
    return null;
  }

  async buscarExemplaresPorCodigosDeBarras(codigosDeBarras: readonly CodigoDeBarras[]): Promise<ExemplarProps[]> {
    const procurados = new Set(codigosDeBarras.map((codigoDeBarras) => codigoDeBarras.valor));
    return [...this.exemplares.values()].filter((exemplar) => procurados.has(exemplar.codigoDeBarras.valor));
  }

  async atualizarExemplarComVersao(exemplar: ExemplarProps, versaoEsperada: number): Promise<ExemplarProps> {
    const atual = this.exemplares.get(exemplar.id);
    if (!atual) {
      throw new ProblemError("not-found", { detail: "Exemplar não encontrado." });
    }
    if (atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Exemplar modificado em paralelo; recarregue os dados.",
        currentVersion: atual.versao,
      });
    }
    this.exemplares.set(exemplar.id, exemplar);
    return exemplar;
  }

  async listarExemplares(filter: FiltroDeExemplares): Promise<PageResult<ExemplarProps>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : undefined;
    const filtered = Array.from(this.exemplares.values())
      .filter((exemplar) => {
        if (filter.obraId && exemplar.obraId !== filter.obraId) return false;
        if (filter.situacao && exemplar.situacao !== filter.situacao) return false;
        if (cursorId && exemplar.id >= cursorId) return false;
        return true;
      })
      .sort((a, b) => (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));
    return toPage(filtered, filter.limit);
  }

  async contarPorObra(obraId: string): Promise<ContagemDeExemplaresPorObra> {
    let exemplaresDisponiveis = 0;
    let exemplaresEmprestados = 0;
    let exemplaresReservados = 0;
    let exemplaresBaixados = 0;
    for (const exemplar of this.exemplares.values()) {
      if (exemplar.obraId !== obraId) continue;
      if (exemplar.situacao === "disponivel") exemplaresDisponiveis++;
      else if (exemplar.situacao === "emprestado") exemplaresEmprestados++;
      else if (exemplar.situacao === "reservado") exemplaresReservados++;
      else if (exemplar.situacao === "baixado") exemplaresBaixados++;
    }
    let reservasAguardando = 0;
    for (const reserva of this.reservas.values()) {
      if (reserva.obraId === obraId && reserva.situacao === "aguardando") reservasAguardando++;
    }
    return { exemplaresDisponiveis, exemplaresEmprestados, exemplaresReservados, exemplaresBaixados, reservasAguardando };
  }

  async buscarEmprestimoPorId(emprestimoId: string): Promise<EmprestimoProps | null> {
    return this.emprestimos.get(emprestimoId) ?? null;
  }

  async buscarEmprestimoAtivoPorExemplar(exemplarId: string): Promise<EmprestimoProps | null> {
    for (const emprestimo of this.emprestimos.values()) {
      if (emprestimo.exemplarId === exemplarId && emprestimo.situacao === "ativo") return emprestimo;
    }
    return null;
  }

  async atualizarEmprestimoComVersao(emprestimo: EmprestimoProps, versaoEsperada: number): Promise<EmprestimoProps> {
    const atual = this.emprestimos.get(emprestimo.id);
    if (!atual) {
      throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
    }
    if (atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Empréstimo alterado em paralelo; recarregue os dados.",
        currentVersion: atual.versao,
      });
    }
    this.emprestimos.set(emprestimo.id, emprestimo);
    return emprestimo;
  }

  async listarEmprestimosAtivosPorAluno(alunoId: string): Promise<EmprestimoProps[]> {
    return Array.from(this.emprestimos.values())
      .filter((emprestimo) => emprestimo.alunoId === alunoId && emprestimo.situacao === "ativo")
      .sort((a, b) => (a.id > b.id ? -1 : 1));
  }

  async registrarCancelamentoDeEmprestimo(cancelamento: Cancelamento): Promise<void> {
    this.cancelamentos.set(cancelamento.emprestimoId, cancelamento);
  }

  async inserirMulta(multa: MultaProps): Promise<MultaProps> {
    this.multas.set(multa.id, multa);
    return multa;
  }

  async buscarMultaPorId(multaId: string): Promise<MultaProps | null> {
    return this.multas.get(multaId) ?? null;
  }

  async atualizarMultaComVersao(multa: MultaProps, versaoEsperada: number): Promise<MultaProps> {
    const atual = this.multas.get(multa.id);
    if (!atual) {
      throw new ProblemError("not-found", { detail: "Multa não encontrada." });
    }
    if (atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Multa alterada em paralelo; recarregue os dados.",
        currentVersion: atual.versao,
      });
    }
    this.multas.set(multa.id, multa);
    return multa;
  }

  async listarMultasPorAluno(alunoId: string): Promise<MultaProps[]> {
    return Array.from(this.multas.values())
      .filter((multa) => multa.alunoId === alunoId)
      .sort((a, b) => (a.id > b.id ? -1 : 1));
  }

  async inserirReserva(reserva: ReservaProps): Promise<ReservaProps> {
    for (const existente of this.reservas.values()) {
      if (
        existente.alunoId === reserva.alunoId &&
        existente.obraId === reserva.obraId &&
        (existente.situacao === "aguardando" || existente.situacao === "pronta")
      ) {
        throw new ProblemError("reserva-ja-existe", { detail: "Aluno já possui reserva ativa para esta obra." });
      }
    }
    this.reservas.set(reserva.id, reserva);
    return reserva;
  }

  async buscarReservaPorId(reservaId: string): Promise<ReservaProps | null> {
    return this.reservas.get(reservaId) ?? null;
  }

  async atualizarReservaComVersao(reserva: ReservaProps, versaoEsperada: number): Promise<ReservaProps> {
    const atual = this.reservas.get(reserva.id);
    if (!atual) {
      throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
    }
    if (atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Reserva alterada em paralelo; recarregue os dados.",
        currentVersion: atual.versao,
      });
    }
    this.reservas.set(reserva.id, reserva);
    return reserva;
  }

  async temReservaAtiva(alunoId: string, obraId: string): Promise<boolean> {
    for (const reserva of this.reservas.values()) {
      if (
        reserva.alunoId === alunoId &&
        reserva.obraId === obraId &&
        (reserva.situacao === "aguardando" || reserva.situacao === "pronta")
      ) {
        return true;
      }
    }
    return false;
  }

  async temReservaAguardandoNaObra(obraId: string): Promise<boolean> {
    for (const reserva of this.reservas.values()) {
      if (reserva.obraId === obraId && reserva.situacao === "aguardando") return true;
    }
    return false;
  }

  async buscarProximaReservaDaFila(obraId: string): Promise<ReservaProps | null> {
    const aguardando = Array.from(this.reservas.values())
      .filter((reserva) => reserva.obraId === obraId && reserva.situacao === "aguardando")
      .sort((a, b) => {
        if (a.criadoEm !== b.criadoEm) return a.criadoEm < b.criadoEm ? -1 : 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    return aguardando[0] ?? null;
  }

  async listarReservasAtivasPorAluno(alunoId: string): Promise<ReservaProps[]> {
    return Array.from(this.reservas.values())
      .filter((reserva) => reserva.alunoId === alunoId && (reserva.situacao === "aguardando" || reserva.situacao === "pronta"))
      .sort((a, b) => (a.id > b.id ? -1 : 1));
  }

  async listarReservasPorAluno(alunoId: string): Promise<ReservaProps[]> {
    return Array.from(this.reservas.values())
      .filter((reserva) => reserva.alunoId === alunoId)
      .sort((a, b) => (a.id > b.id ? -1 : 1));
  }
}
