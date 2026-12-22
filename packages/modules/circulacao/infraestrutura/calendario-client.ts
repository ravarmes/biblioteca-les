// Adaptador Conformista do Calendário Acadêmico (ADR-0006, ADR-0023): adota diretamente `dias_letivos`.
import { CalendarioAcademico } from "../dominio/calendario.ts";
import type { CalendarioAcademicoPort } from "../dominio/ports.ts";

export interface CalendarioBruto {
  readonly dias_letivos: readonly string[];
}

const FERIADOS_NACIONAIS_FIXOS = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]);

export function gerarDiasLetivos(anoInicial: number = 2025, anoFinal: number = 2028): string[] {
  const dias: string[] = [];
  const start = Date.UTC(anoInicial, 0, 1);
  const end = Date.UTC(anoFinal, 11, 31);
  for (let ms = start; ms <= end; ms += 86_400_000) {
    const d = new Date(ms);
    const diaDaSemana = d.getUTCDay();
    if (diaDaSemana === 0 || diaDaSemana === 6) continue;
    const ymd = d.toISOString().slice(0, 10);
    if (FERIADOS_NACIONAIS_FIXOS.has(ymd.slice(5))) continue;
    dias.push(ymd);
  }
  return dias;
}

export class CalendarioConformistaClient implements CalendarioAcademicoPort {
  #calendarioBruto: CalendarioBruto;

  constructor(calendarioBruto: CalendarioBruto = { dias_letivos: gerarDiasLetivos() }) {
    this.#calendarioBruto = calendarioBruto;
  }

  substituirCalendario(calendarioBruto: CalendarioBruto): void {
    this.#calendarioBruto = calendarioBruto;
  }

  async obterCalendario(): Promise<CalendarioAcademico> {
    return new CalendarioAcademico(this.#calendarioBruto.dias_letivos);
  }
}
