// Entidade Emprestimo e regras de renovação, devolução e exclusão (spec 003).
import type { SituacaoDoEmprestimo } from "@biblioteca/contract";
import { newUuidV7, ProblemError } from "@biblioteca/core";

export interface EmprestimoProps {
  readonly id: string;
  readonly exemplarId: string;
  readonly alunoId: string;
  readonly dataEmprestimo: string;
  readonly dataPrevista: string;
  readonly dataDevolucao: string | null;
  readonly quantidadeRenovacoes: number;
  readonly situacao: SituacaoDoEmprestimo;
  readonly versao: number;
}

export class Emprestimo {
  readonly #props: EmprestimoProps;

  private constructor(props: EmprestimoProps) {
    this.#props = props;
  }

  static abrir(input: {
    exemplarId: string;
    alunoId: string;
    dataEmprestimo: string;
    dataPrevista: string;
  }): Emprestimo {
    return new Emprestimo({
      id: newUuidV7(),
      exemplarId: input.exemplarId,
      alunoId: input.alunoId,
      dataEmprestimo: input.dataEmprestimo,
      dataPrevista: input.dataPrevista,
      dataDevolucao: null,
      quantidadeRenovacoes: 0,
      situacao: "ativo",
      versao: 1,
    });
  }

  static reconstituir(props: EmprestimoProps): Emprestimo {
    return new Emprestimo(props);
  }

  get props(): EmprestimoProps {
    return this.#props;
  }

  renovar(novaDataPrevista: string, versaoEsperada: number): Emprestimo {
    if (this.#props.situacao !== "ativo") {
      throw new ProblemError("sem-emprestimo-ativo", {
        detail: "Empréstimos já encerrados não podem ser renovados.",
      });
    }
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Este empréstimo foi modificado em paralelo; recarregue os dados.",
        currentVersion: this.#props.versao,
      });
    }
    return new Emprestimo({
      ...this.#props,
      dataPrevista: novaDataPrevista,
      quantidadeRenovacoes: this.#props.quantidadeRenovacoes + 1,
      versao: this.#props.versao + 1,
    });
  }

  encerrar(dataDevolucaoYmd: string): Emprestimo {
    if (this.#props.situacao !== "ativo") {
      throw new ProblemError("sem-emprestimo-ativo", {
        detail: "Este empréstimo já foi encerrado anteriormente.",
      });
    }
    return new Emprestimo({
      ...this.#props,
      situacao: "devolvido",
      dataDevolucao: dataDevolucaoYmd,
      versao: this.#props.versao + 1,
    });
  }

  /**
   * Desfaz um empréstimo registrado por engano (ADR-0034). Não é devolução: o livro não saiu com o aluno, então
   * `dataDevolucao` continua `null` e não há atraso a cobrar. O registro fica, com quem excluiu, quando e por quê.
   */
  excluir(input: { motivo: string; excluidoPor: string; nowIso: string; versaoEsperada: number }): {
    readonly emprestimo: Emprestimo;
    readonly exclusao: Exclusao;
  } {
    const motivo = input.motivo.trim();
    if (motivo === "") {
      throw new ProblemError("validation-error", {
        detail: "Informe o motivo da exclusão.",
        errors: [{ field: "motivo", message: "informe por que o empréstimo está sendo excluído" }],
      });
    }
    if (this.#props.situacao !== "ativo") {
      throw new ProblemError("sem-emprestimo-ativo", {
        detail: "Só um empréstimo ativo pode ser excluído.",
      });
    }
    if (this.#props.versao !== input.versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Este empréstimo foi modificado em paralelo; recarregue os dados.",
        currentVersion: this.#props.versao,
      });
    }
    return {
      emprestimo: new Emprestimo({ ...this.#props, situacao: "excluido", versao: this.#props.versao + 1 }),
      exclusao: {
        emprestimoId: this.#props.id,
        motivo,
        excluidoPor: input.excluidoPor,
        excluidoEm: input.nowIso,
      },
    };
  }
}

/** Quem excluiu o empréstimo, quando e por quê: gravado uma vez, nunca alterado (ADR-0034). */
export interface Exclusao {
  readonly emprestimoId: string;
  readonly motivo: string;
  readonly excluidoPor: string;
  readonly excluidoEm: string;
}
