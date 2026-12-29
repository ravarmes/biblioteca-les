// Entidade Reserva, em fila FIFO com janela de 3 dias para retirada (spec 003, RN-06, RN-07).
import type { SituacaoDaReserva } from "@biblioteca/contract";
import { newUuidV7, ProblemError } from "@biblioteca/core";
import { somarDiasUtcIso } from "./objetos-de-valor.ts";

export const DIAS_PARA_RETIRADA_DA_RESERVA = 3;

export interface ReservaProps {
  readonly id: string;
  readonly obraId: string;
  readonly alunoId: string;
  readonly exemplarAtribuidoId: string | null;
  readonly situacao: SituacaoDaReserva;
  readonly criadoEm: string;
  readonly expiraEm: string | null;
  readonly versao: number;
}

export class Reserva {
  readonly #props: ReservaProps;

  private constructor(props: ReservaProps) {
    this.#props = props;
  }

  static criar(input: { obraId: string; alunoId: string; nowIso: string }): Reserva {
    return new Reserva({
      id: newUuidV7(),
      obraId: input.obraId,
      alunoId: input.alunoId,
      exemplarAtribuidoId: null,
      situacao: "aguardando",
      criadoEm: input.nowIso,
      expiraEm: null,
      versao: 1,
    });
  }

  static reconstituir(props: ReservaProps): Reserva {
    return new Reserva(props);
  }

  get props(): ReservaProps {
    return this.#props;
  }

  atribuirExemplar(exemplarId: string, nowIso: string, diasParaRetirada: number = DIAS_PARA_RETIRADA_DA_RESERVA): Reserva {
    if (this.#props.situacao !== "aguardando") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: "Apenas reservas aguardando na fila podem receber exemplar devolvido.",
      });
    }
    return new Reserva({
      ...this.#props,
      exemplarAtribuidoId: exemplarId,
      situacao: "pronta",
      expiraEm: somarDiasUtcIso(nowIso, diasParaRetirada),
      versao: this.#props.versao + 1,
    });
  }

  concluir(versaoEsperada: number, nowIso: string): Reserva {
    if (this.#props.situacao !== "pronta") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: "A reserva não está pronta para retirada no balcão.",
      });
    }
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "A reserva foi alterada em paralelo; recarregue os dados.",
        currentVersion: this.#props.versao,
      });
    }
    if (this.#props.expiraEm !== null && Date.parse(nowIso) > Date.parse(this.#props.expiraEm)) {
      throw new ProblemError("reserva-expirada", {
        detail: "O prazo de 3 dias para retirada desta reserva já expirou; expire a reserva antes de liberar o exemplar.",
      });
    }
    return new Reserva({
      ...this.#props,
      situacao: "concluida",
      versao: this.#props.versao + 1,
    });
  }

  /** O aluno desistiu da obra: vale enquanto a reserva espera na fila ou tem exemplar separado. */
  cancelar(versaoEsperada: number): Reserva {
    if (this.#props.situacao !== "aguardando" && this.#props.situacao !== "pronta") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: "Só uma reserva na fila ou pronta para retirada pode ser cancelada.",
      });
    }
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "A reserva foi alterada em paralelo; recarregue os dados.",
        currentVersion: this.#props.versao,
      });
    }
    return new Reserva({
      ...this.#props,
      situacao: "cancelada",
      versao: this.#props.versao + 1,
    });
  }

  expirar(versaoEsperada: number, nowIso: string): Reserva {
    if (this.#props.situacao !== "pronta") {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: "Apenas reservas com exemplar aguardando retirada ('pronta') podem ser expiradas.",
      });
    }
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "A reserva foi alterada em paralelo; recarregue os dados.",
        currentVersion: this.#props.versao,
      });
    }
    if (this.#props.expiraEm !== null && Date.parse(nowIso) <= Date.parse(this.#props.expiraEm)) {
      throw new ProblemError("situacao-do-exemplar-invalida", {
        detail: "O prazo limite de 3 dias para retirada ainda está em vigor.",
      });
    }
    return new Reserva({
      ...this.#props,
      situacao: "expirada",
      versao: this.#props.versao + 1,
    });
  }
}
