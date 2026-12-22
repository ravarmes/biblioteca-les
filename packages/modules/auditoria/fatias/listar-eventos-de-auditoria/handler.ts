// Caso de uso auditoria.listar-eventos-de-auditoria (spec 005 [2.1]-[2.3], ADR-0012, ADR-0016).
import type { EventoDeAuditoriaDto } from "@biblioteca/contract";
import type { PageResult, UseCase } from "@biblioteca/core";
import { AUDITORIA_READER_SCOPE, type FiltroDeAuditoria, normalizarFiltroDeAuditoria } from "../../dominio/consulta-de-auditoria.ts";
import { type AuditoriaReaderFactory, kyselyAuditoriaReader } from "../../infraestrutura/kysely-auditoria-reader.ts";

export function criarListarEventosDeAuditoriaHandler(
  readerFor: AuditoriaReaderFactory = kyselyAuditoriaReader,
): UseCase<FiltroDeAuditoria, PageResult<EventoDeAuditoriaDto>, FiltroDeAuditoria> {
  return {
    name: "auditoria.listar-eventos-de-auditoria",
    scope: AUDITORIA_READER_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input }) => normalizarFiltroDeAuditoria(input),
    handle: async ({ prepared, trx }) => readerFor(trx).listar(prepared),
  };
}
