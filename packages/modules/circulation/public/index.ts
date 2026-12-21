// Exportações públicas do módulo Circulação (tipos e adaptadores de integração para a composição).
import type { CopiesReceivedEventV1 } from "@biblioteca/contract";

/**
 * Fachada que a Aquisição enxerga da Circulação (ADR-0031): o contrato entre os dois módulos. A implementação
 * em processo (`createInProcessCirculationFacade`) chega junto com o assinante do evento.
 */
export interface CirculationFacade {
  /** Registra os exemplares recebidos e atende a fila de reserva; idempotente pelo código de barras. */
  handleCopiesReceived(event: CopiesReceivedEventV1): Promise<void>;
  /** Dos códigos informados (já normalizados), devolve os que já pertencem a um exemplar da Circulação. */
  findRegisteredBarcodes(barcodes: readonly string[]): Promise<string[]>;
}

export {
  DEFAULT_SECRETARIA_RECORDS,
  InMemoryAcademicRegistry,
  type RawSecretariaRecord,
} from "../infrastructure/academic-translator.ts";
export {
  ConformistCalendarClient,
  generateAcademicDaysRange,
  type RawCalendarioPayload,
} from "../infrastructure/calendar-client.ts";
export type { CirculationDeps } from "../slices/shared.ts";
export type { AcademicRegistryPort, SchoolCalendarPort } from "../domain/ports.ts";
export { type ClockPort, FixedClock, SystemClock } from "../domain/value-objects.ts";
