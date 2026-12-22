// Relógio de teste da Aquisição: nunca importado pelo código de produção (só por testes e dublês).
import type { ClockPort } from "../dominio/ports.ts";

/** Devolve sempre o mesmo instante, até alguém chamar `setNow`. */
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
