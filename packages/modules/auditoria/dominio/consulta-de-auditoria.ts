// Domínio e porta de consulta à trilha de auditoria (spec 005, ADR-0012, ADR-0016).
import type { EventoDeAuditoriaDto, ResultadoDaAuditoria } from "@biblioteca/contract";
import { type ModuleScope, type PageResult, ProblemError } from "@biblioteca/core";

export const AUDITORIA_READER_SCOPE: ModuleScope = {
  role: "auditoria_reader",
  searchPath: "auditoria",
};

export interface FiltroDeAuditoria {
  readonly acao?: string;
  readonly atorId?: string;
  readonly tipoRecurso?: string;
  readonly recursoId?: string;
  readonly resultado?: ResultadoDaAuditoria;
  readonly de?: string;
  readonly ate?: string;
  readonly limit: number;
  readonly cursor?: string;
}

export function normalizarFiltroDeAuditoria(input: FiltroDeAuditoria): FiltroDeAuditoria {
  if (input.de && input.ate) {
    const deMs = Date.parse(input.de);
    const ateMs = Date.parse(input.ate);
    if (Number.isNaN(deMs) || Number.isNaN(ateMs) || deMs >= ateMs) {
      throw new ProblemError("validation-error", {
        detail: "A janela informada para auditoria é inválida.",
        errors: [{ field: "de", message: "parâmetro 'from' deve ser anterior a 'to'" }],
      });
    }
  }
  return {
    ...input,
    limit: Math.min(100, Math.max(1, Math.trunc(input.limit))),
  };
}

export interface AuditoriaReader {
  listar(filter: FiltroDeAuditoria): Promise<PageResult<EventoDeAuditoriaDto>>;
}
