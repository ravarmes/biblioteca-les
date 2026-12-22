// Dinheiro em centavos inteiros do módulo Aquisição (spec 006). Objeto de valor: sem identidade, imutável e
// nascido válido pela fábrica `deCentavos`; os totais do pedido saem de `somar` e `multiplicarPor`, nunca de ponto flutuante.
import { ProblemError } from "@biblioteca/core";

export class Dinheiro {
  private readonly brand = "Dinheiro";

  private constructor(readonly centavos: number) {}

  /** Centavos inteiros, sem valor negativo e dentro do inteiro seguro do JavaScript (`Number.MAX_SAFE_INTEGER`). */
  static deCentavos(centavos: number): Dinheiro {
    if (!Number.isSafeInteger(centavos) || centavos < 0) {
      throw new ProblemError("validation-error", {
        detail: "Valor em dinheiro inválido: use centavos inteiros, sem valor negativo.",
      });
    }
    return new Dinheiro(centavos);
  }

  static zero(): Dinheiro {
    return new Dinheiro(0);
  }

  somar(outro: Dinheiro): Dinheiro {
    return Dinheiro.deCentavos(this.centavos + outro.centavos);
  }

  multiplicarPor(fator: number): Dinheiro {
    return Dinheiro.deCentavos(this.centavos * fator);
  }

  ehIgualA(outro: Dinheiro): boolean {
    return outro.centavos === this.centavos;
  }
}
