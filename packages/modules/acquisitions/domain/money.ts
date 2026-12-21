// Dinheiro em centavos inteiros do módulo Aquisição (spec 006). Objeto de valor: sem identidade, imutável e
// nascido válido pela fábrica `ofCents`; os totais do pedido saem de `plus` e `times`, nunca de ponto flutuante.
import { ProblemError } from "@biblioteca/core";

export class Money {
  private readonly brand = "Money";

  private constructor(readonly cents: number) {}

  /** Centavos inteiros, sem valor negativo e dentro do inteiro seguro do JavaScript (`Number.MAX_SAFE_INTEGER`). */
  static ofCents(cents: number): Money {
    if (!Number.isSafeInteger(cents) || cents < 0) {
      throw new ProblemError("validation-error", {
        detail: "Valor em dinheiro inválido: use centavos inteiros, sem valor negativo.",
      });
    }
    return new Money(cents);
  }

  static zero(): Money {
    return new Money(0);
  }

  plus(other: Money): Money {
    return Money.ofCents(this.cents + other.cents);
  }

  times(factor: number): Money {
    return Money.ofCents(this.cents * factor);
  }

  equals(other: Money): boolean {
    return other.cents === this.cents;
  }
}
