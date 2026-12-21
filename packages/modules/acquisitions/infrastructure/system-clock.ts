// Relógios do módulo Aquisição: o do sistema (produção) e o fixo (testes), ambos atrás da porta `ClockPort`.
import type { ClockPort } from "../domain/ports.ts";

export class SystemClock implements ClockPort {
  nowIso(): string {
    return new Date().toISOString();
  }
}

/** Relógio de teste: devolve sempre o mesmo instante, até alguém chamar `setNow`. */
export class FixedClock implements ClockPort {
  #currentIso: string;

  constructor(isoUtc: string) {
    this.#currentIso = new Date(isoUtc).toISOString();
  }

  setNow(isoUtc: string): void {
    this.#currentIso = new Date(isoUtc).toISOString();
  }

  nowIso(): string {
    return this.#currentIso;
  }
}
