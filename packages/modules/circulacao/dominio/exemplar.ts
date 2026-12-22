// Entidade Exemplar (o volume físico) e sua máquina de estados (spec 003, RN-02, RN-07; entrada `reservado`: RN-13, ADR-0032).
import type { SituacaoDoExemplar } from "@biblioteca/contract";
import { newUuidV7, ProblemError } from "@biblioteca/core";
import { CodigoDeBarras } from "./objetos-de-valor.ts";

export interface ExemplarProps {
  readonly id: string;
  readonly obraId: string;
  readonly codigoDeBarras: CodigoDeBarras;
  readonly situacao: SituacaoDoExemplar;
  readonly versao: number;
  readonly criadoEm: string;
  readonly atualizadoEm: string;
}

export class Exemplar {
  readonly #props: ExemplarProps;

  private constructor(props: ExemplarProps) {
    this.#props = props;
  }

  /** Exemplar novo de obra sem fila de reserva: nasce na estante, `disponivel`. */
  static registrar(input: { obraId: string; codigoDeBarras: string }, nowIso: string): Exemplar {
    return Exemplar.#registrarComo("disponivel", input, nowIso);
  }

  /**
   * Exemplar novo de obra com fila de reserva (ADR-0032): nasce `reservado` para a reserva mais antiga. É uma
   * entrada própria da máquina (`[*] -> reservado`); `disponivel -> reservado` continua proibida.
   */
  static registrarReservado(input: { obraId: string; codigoDeBarras: string }, nowIso: string): Exemplar {
    return Exemplar.#registrarComo("reservado", input, nowIso);
  }

  static #registrarComo(situacao: "disponivel" | "reservado", input: { obraId: string; codigoDeBarras: string }, nowIso: string): Exemplar {
    return new Exemplar({
      id: newUuidV7(),
      obraId: input.obraId,
      codigoDeBarras: CodigoDeBarras.de(input.codigoDeBarras),
      situacao,
      versao: 1,
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    });
  }

  static reconstituir(props: ExemplarProps): Exemplar {
    return new Exemplar(props);
  }

  get props(): ExemplarProps {
    return this.#props;
  }

  emprestar(nowIso: string): Exemplar {
    if (this.#props.situacao !== "disponivel") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: `O exemplar ${this.#props.codigoDeBarras.valor} está em estado '${this.#props.situacao}' e não pode ser emprestado diretamente.`,
      });
    }
    return new Exemplar({
      ...this.#props,
      situacao: "emprestado",
      versao: this.#props.versao + 1,
      atualizadoEm: nowIso,
    });
  }

  devolver(haReservaAguardando: boolean, nowIso: string): Exemplar {
    if (this.#props.situacao !== "emprestado") {
      throw new ProblemError("sem-emprestimo-ativo", {
        detail: `O exemplar ${this.#props.codigoDeBarras.valor} não está emprestado (estado atual: '${this.#props.situacao}').`,
      });
    }
    return new Exemplar({
      ...this.#props,
      situacao: haReservaAguardando ? "reservado" : "disponivel",
      versao: this.#props.versao + 1,
      atualizadoEm: nowIso,
    });
  }

  retirarDaReserva(nowIso: string): Exemplar {
    if (this.#props.situacao !== "reservado") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: `O exemplar ${this.#props.codigoDeBarras.valor} precisa estar reservado para retirada.`,
      });
    }
    return new Exemplar({
      ...this.#props,
      situacao: "emprestado",
      versao: this.#props.versao + 1,
      atualizadoEm: nowIso,
    });
  }

  liberarReserva(haProximaReserva: boolean, nowIso: string): Exemplar {
    if (this.#props.situacao !== "reservado") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: `O exemplar ${this.#props.codigoDeBarras.valor} não está no estado reservado.`,
      });
    }
    return new Exemplar({
      ...this.#props,
      situacao: haProximaReserva ? "reservado" : "disponivel",
      versao: this.#props.versao + 1,
      atualizadoEm: nowIso,
    });
  }

  darBaixa(versaoEsperada: number, nowIso: string): Exemplar {
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "O exemplar foi alterado por outra operação; recarregue antes de dar baixa.",
        currentVersion: this.#props.versao,
      });
    }
    if (this.#props.situacao !== "disponivel") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: `Apenas exemplares disponíveis podem receber baixa definitiva (estado atual: '${this.#props.situacao}').`,
      });
    }
    return new Exemplar({
      ...this.#props,
      situacao: "baixado",
      versao: this.#props.versao + 1,
      atualizadoEm: nowIso,
    });
  }
}
