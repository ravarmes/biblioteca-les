// O valor diário da multa por atraso, que a bibliotecária ajusta (RN-04, ADR-0007, ADR-0035, spec 003 [7.1]-[7.5]).
import { ProblemError } from "@biblioteca/core";

export const TABELA_DE_MULTA_PADRAO_ID = "padrao";
export const VALOR_DIARIO_PADRAO_CENTAVOS = 100;
export const VALOR_DIARIO_MINIMO_CENTAVOS = 1;
export const VALOR_DIARIO_MAXIMO_CENTAVOS = 100_000;

export interface TabelaDeMultaProps {
  readonly id: string;
  readonly valorDiarioCentavos: number;
  readonly versao: number;
  readonly atualizadoEm: string;
}

export class TabelaDeMulta {
  readonly props: TabelaDeMultaProps;

  private constructor(props: TabelaDeMultaProps) {
    this.props = props;
  }

  static reconstituir(props: TabelaDeMultaProps): TabelaDeMulta {
    return new TabelaDeMulta(props);
  }

  static padrao(nowIso: string = new Date().toISOString()): TabelaDeMulta {
    return new TabelaDeMulta({
      id: TABELA_DE_MULTA_PADRAO_ID,
      valorDiarioCentavos: VALOR_DIARIO_PADRAO_CENTAVOS,
      versao: 1,
      atualizadoEm: nowIso,
    });
  }

  atualizarValorDiario(
    novoValorDiarioCentavos: number,
    versaoEsperada: number,
    nowIso: string = new Date().toISOString(),
  ): {
    readonly tabelaDeMulta: TabelaDeMulta;
    readonly mudou: boolean;
    readonly antes: number;
    readonly depois: number;
  } {
    if (this.props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "O valor diário da multa foi alterado por outra pessoa; recarregue para continuar.",
        currentVersion: this.props.versao,
      });
    }

    if (
      !Number.isInteger(novoValorDiarioCentavos) ||
      novoValorDiarioCentavos < VALOR_DIARIO_MINIMO_CENTAVOS ||
      novoValorDiarioCentavos > VALOR_DIARIO_MAXIMO_CENTAVOS
    ) {
      throw new ProblemError("validation-error", {
        detail: "Valor diário da multa fora da faixa permitida.",
        errors: [
          {
            field: "valorDiarioCentavos",
            message: `valor diário deve ser inteiro entre ${VALOR_DIARIO_MINIMO_CENTAVOS} e ${VALOR_DIARIO_MAXIMO_CENTAVOS} centavos`,
          },
        ],
      });
    }

    if (novoValorDiarioCentavos === this.props.valorDiarioCentavos) {
      return {
        tabelaDeMulta: this,
        mudou: false,
        antes: this.props.valorDiarioCentavos,
        depois: this.props.valorDiarioCentavos,
      };
    }

    return {
      mudou: true,
      antes: this.props.valorDiarioCentavos,
      depois: novoValorDiarioCentavos,
      tabelaDeMulta: new TabelaDeMulta({
        ...this.props,
        valorDiarioCentavos: novoValorDiarioCentavos,
        versao: this.props.versao + 1,
        atualizadoEm: nowIso,
      }),
    };
  }
}
