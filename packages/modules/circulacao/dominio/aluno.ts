// Aluno, a raiz de agregado do contexto de Circulação (RN-01, RN-02, RN-03, spec 003, ADR-0025).
// A raiz guarda os empréstimos ativos e as multas pendentes do aluno (classes Emprestimo e Multa): para emprestar, o
// caso de uso busca o Aluno inteiro, pede à raiz (`tomarEmprestado`), que confere as regras, e grava o Aluno
// inteiro, numa transação, só se a versão ainda for a lida. O Exemplar é outro agregado: o
// empréstimo guarda só o `exemplarId`.
import { newUuidV7, ProblemError } from "@biblioteca/core";
import { Emprestimo, type EmprestimoProps } from "./emprestimo.ts";
import { Multa, type MultaProps } from "./multa.ts";
import { Dinheiro, type Email, type Matricula } from "./objetos-de-valor.ts";

export const LIMITE_DE_EMPRESTIMOS_DO_ALUNO = 3;

/** O aluno como a Secretaria o descreve, já traduzido pela camada anticorrupção para os tipos do domínio. */
export interface AlunoDaSecretaria {
  readonly matricula: Matricula;
  readonly nome: string;
  readonly email: Email;
  readonly situacaoMatricula: "ativa" | "inativa";
  readonly situacaoBruta: string;
  readonly codigoCurso: string;
}

export interface AlunoProps {
  readonly id: string;
  readonly matricula: Matricula;
  readonly nome: string;
  readonly email: Email;
  readonly versao: number;
  readonly criadoEm: string;
  readonly atualizadoEm: string;
}

/** O que fica dentro do agregado, além do aluno: os empréstimos ativos e as multas pendentes. */
export interface PartesDoAluno {
  readonly emprestimosAtivos: readonly EmprestimoProps[];
  readonly multasPendentes: readonly MultaProps[];
}

/** Os dados do empréstimo pedido à raiz: o exemplar (só pelo id), a obra e as datas já calculadas. */
export interface DadosDoEmprestimo {
  readonly exemplarId: string;
  readonly obraId: string;
  readonly dataEmprestimo: string;
  readonly dataPrevista: string;
}

export class Aluno {
  readonly #props: AlunoProps;
  readonly #emprestimosAtivos: readonly Emprestimo[];
  readonly #multasPendentes: readonly Multa[];

  private constructor(props: AlunoProps, emprestimosAtivos: readonly Emprestimo[], multasPendentes: readonly Multa[]) {
    this.#props = props;
    this.#emprestimosAtivos = emprestimosAtivos;
    this.#multasPendentes = multasPendentes;
  }

  /** Aluno novo, vindo da Secretaria: ainda sem empréstimos nem multas. */
  static daSecretaria(alunoDaSecretaria: AlunoDaSecretaria, nowIso: string): Aluno {
    return new Aluno(
      {
        id: newUuidV7(),
        matricula: alunoDaSecretaria.matricula,
        nome: alunoDaSecretaria.nome.trim(),
        email: alunoDaSecretaria.email,
        versao: 1,
        criadoEm: nowIso,
        atualizadoEm: nowIso,
      },
      [],
      [],
    );
  }

  /** O agregado lido do banco: o aluno com os empréstimos ativos e as multas pendentes dele. */
  static reconstituir(props: AlunoProps, partes: PartesDoAluno): Aluno {
    return new Aluno(
      props,
      partes.emprestimosAtivos.map((emprestimo) => Emprestimo.reconstituir(emprestimo)),
      partes.multasPendentes.map((multa) => Multa.reconstituir(multa)),
    );
  }

  get props(): AlunoProps {
    return this.#props;
  }

  get emprestimosAtivos(): readonly Emprestimo[] {
    return this.#emprestimosAtivos;
  }

  get multasPendentes(): readonly Multa[] {
    return this.#multasPendentes;
  }

  /** Quanto o aluno deve: a soma das multas pendentes. */
  totalDeMultasPendentes(): Dinheiro {
    return this.#multasPendentes.reduce((total, multa) => total.somar(multa.props.valor), Dinheiro.zero());
  }

  sincronizarComSecretaria(alunoDaSecretaria: AlunoDaSecretaria, nowIso: string): Aluno {
    const proximoNome = alunoDaSecretaria.nome.trim();
    const proximoEmail = alunoDaSecretaria.email;
    if (proximoNome === this.#props.nome && proximoEmail.ehIgualA(this.#props.email)) {
      return this;
    }
    return new Aluno(
      {
        ...this.#props,
        nome: proximoNome,
        email: proximoEmail,
        versao: this.#props.versao + 1,
        atualizadoEm: nowIso,
      },
      this.#emprestimosAtivos,
      this.#multasPendentes,
    );
  }

  /**
   * Empresta um exemplar ao aluno: com multa pendente, recusa e diz quanto ele deve (RN-01); com 3 empréstimos
   * ativos, recusa (RN-02). Senão, abre o empréstimo dentro do agregado e sobe a versão. Devolve o Aluno
   * como fica e o empréstimo novo; nada é gravado aqui (quem grava é o repositório, com o Aluno inteiro).
   */
  tomarEmprestado(dados: DadosDoEmprestimo, nowIso: string): { readonly aluno: Aluno; readonly emprestimo: Emprestimo } {
    if (this.#multasPendentes.length > 0) {
      throw new ProblemError("multa-pendente", {
        detail: `O aluno ${this.#props.nome} (${this.#props.matricula.valor}) possui multa pendente de ${this.totalDeMultasPendentes().formatar()} e não pode retirar exemplares.`,
      });
    }
    if (this.#emprestimosAtivos.length >= LIMITE_DE_EMPRESTIMOS_DO_ALUNO) {
      throw new ProblemError("limite-de-emprestimos-atingido", {
        detail: `O aluno ${this.#props.nome} já atingiu o limite de ${LIMITE_DE_EMPRESTIMOS_DO_ALUNO} empréstimos em aberto.`,
      });
    }
    const emprestimo = Emprestimo.abrir({
      exemplarId: dados.exemplarId,
      alunoId: this.#props.id,
      obraId: dados.obraId,
      dataEmprestimo: dados.dataEmprestimo,
      dataPrevista: dados.dataPrevista,
    });
    const aluno = new Aluno(
      { ...this.#props, versao: this.#props.versao + 1, atualizadoEm: nowIso },
      [...this.#emprestimosAtivos, emprestimo],
      this.#multasPendentes,
    );
    return { aluno, emprestimo };
  }

  /** Renovar pede o aluno sem multa pendente (RN-01); a recusa diz quanto ele deve. */
  garantirQuePodeRenovar(): void {
    if (this.#multasPendentes.length > 0) {
      throw new ProblemError("multa-pendente", {
        detail: `O aluno ${this.#props.nome} possui multa pendente de ${this.totalDeMultasPendentes().formatar()}; regularize antes de renovar.`,
      });
    }
  }

  garantirQuePodeReservar(temReservaAtivaDaObra: boolean): void {
    if (temReservaAtivaDaObra) {
      throw new ProblemError("reserva-ja-existe", {
        detail: `O aluno ${this.#props.matricula.valor} já possui uma reserva ativa para esta obra.`,
      });
    }
  }
}
