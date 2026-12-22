// Calendário Acadêmico (Conformista): cálculo de 14 dias letivos e contagem de atraso (spec 003, ADR-0006, RN-04).
import { ProblemError } from "@biblioteca/core";

export const PRAZO_PADRAO_EM_DIAS_LETIVOS = 14;

export class CalendarioAcademico {
  readonly #diasLetivosOrdenados: readonly string[];

  constructor(diasLetivos: readonly string[]) {
    const validos = diasLetivos.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    this.#diasLetivosOrdenados = [...new Set(validos)].sort();
  }

  get dias(): readonly string[] {
    return this.#diasLetivosOrdenados;
  }

  /** Retorna a data de vencimento correspondente a `diasLetivos` dias letivos estritamente após `dataInicialYmd`. */
  calcularDataPrevista(dataInicialYmd: string, diasLetivos: number = PRAZO_PADRAO_EM_DIAS_LETIVOS): string {
    if (!Number.isInteger(diasLetivos) || diasLetivos < 1) {
      throw new ProblemError("validation-error", { detail: "Quantidade de dias letivos deve ser positiva." });
    }
    const seguintes = this.#diasLetivosOrdenados.filter((d) => d > dataInicialYmd);
    const prevista = seguintes[diasLetivos - 1];
    if (!prevista) {
      throw new ProblemError("service-unavailable", {
        detail: "Calendário acadêmico sem dias letivos suficientes após a data de empréstimo.",
      });
    }
    return prevista;
  }
}

export function contarDiasDeAtraso(dataPrevistaYmd: string, dataDevolucaoYmd: string): number {
  if (dataDevolucaoYmd <= dataPrevistaYmd) {
    return 0;
  }
  const previstaMs = Date.parse(`${dataPrevistaYmd}T00:00:00.000Z`);
  const devolvidaMs = Date.parse(`${dataDevolucaoYmd}T00:00:00.000Z`);
  if (Number.isNaN(previstaMs) || Number.isNaN(devolvidaMs)) {
    throw new ProblemError("validation-error", { detail: "Formato de data inválido no cálculo de atraso." });
  }
  const diferencaEmDias = Math.round((devolvidaMs - previstaMs) / 86_400_000);
  return Math.max(0, diferencaEmDias);
}
