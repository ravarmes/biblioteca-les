// Entidade Multa e cálculo determinístico por dias em atraso (RN-03, RN-04, RN-05).
import type { SituacaoDaMulta } from "@biblioteca/contract";
import { newUuidV7, ProblemError } from "@biblioteca/core";
import { contarDiasDeAtraso } from "./calendario.ts";
import type { Dinheiro } from "./objetos-de-valor.ts";

export interface MultaProps {
  readonly id: string;
  readonly alunoId: string;
  readonly emprestimoId: string;
  readonly diasDeAtraso: number;
  readonly valorDiario: Dinheiro;
  readonly valor: Dinheiro;
  readonly situacao: SituacaoDaMulta;
  readonly criadoEm: string;
  readonly quitadaEm: string | null;
  readonly versao: number;
}

/** A multa é o valor diário vezes os dias em atraso (RN-03, RN-04). */
export function calcularMultaPorAtraso(diasDeAtraso: number, valorDiario: Dinheiro): Dinheiro {
  if (!Number.isInteger(diasDeAtraso) || diasDeAtraso < 1) {
    throw new ProblemError("validation-error", { detail: "Dias em atraso devem ser inteiros positivos." });
  }
  if (valorDiario.centavos < 1) {
    throw new ProblemError("validation-error", { detail: "Valor diário da multa deve ser inteiro positivo em centavos." });
  }
  return valorDiario.multiplicarPor(diasDeAtraso);
}

export class Multa {
  readonly #props: MultaProps;

  private constructor(props: MultaProps) {
    this.#props = props;
  }

  static criarSeHouverAtraso(input: {
    alunoId: string;
    emprestimoId: string;
    dataPrevistaYmd: string;
    dataDevolucaoYmd: string;
    valorDiario: Dinheiro;
    nowIso: string;
  }): Multa | null {
    const diasDeAtraso = contarDiasDeAtraso(input.dataPrevistaYmd, input.dataDevolucaoYmd);
    if (diasDeAtraso <= 0) {
      return null;
    }
    const valor = calcularMultaPorAtraso(diasDeAtraso, input.valorDiario);
    return new Multa({
      id: newUuidV7(),
      alunoId: input.alunoId,
      emprestimoId: input.emprestimoId,
      diasDeAtraso,
      valorDiario: input.valorDiario,
      valor,
      situacao: "pendente",
      criadoEm: input.nowIso,
      quitadaEm: null,
      versao: 1,
    });
  }

  static reconstituir(props: MultaProps): Multa {
    return new Multa(props);
  }

  get props(): MultaProps {
    return this.#props;
  }

  quitar(versaoEsperada: number, nowIso: string): Multa {
    if (this.#props.situacao === "quitada") {
      throw new ProblemError("multa-ja-quitada", {
        detail: "Esta multa já foi quitada anteriormente.",
      });
    }
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "A multa foi atualizada por outra operação; recarregue antes de quitar.",
        currentVersion: this.#props.versao,
      });
    }
    return new Multa({
      ...this.#props,
      situacao: "quitada",
      quitadaEm: nowIso,
      versao: this.#props.versao + 1,
    });
  }
}
