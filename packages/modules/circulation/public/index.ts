// Exportações públicas do módulo Circulação (tipos e adaptadores de integração para a composição).
import type { CopiesReceivedEventV1 } from "@biblioteca/contract";
import { type AnyDatabase, type Mediator, runInUnitOfWork } from "@biblioteca/core";
import { CIRCULATION_SCOPE } from "../domain/ports.ts";
import { Barcode } from "../domain/value-objects.ts";
import { createRegisterReceivedCopiesHandler } from "../slices/register-received-copies/handler.ts";
import { type CirculationDeps, resolveRepoFactory } from "../slices/shared.ts";

/** Fachada que a Aquisição enxerga da Circulação (ADR-0031): o contrato entre os dois módulos. */
export interface CirculationFacade {
  /** Registra os exemplares recebidos e atende a fila de reserva; idempotente pelo código de barras. */
  handleCopiesReceived(event: CopiesReceivedEventV1): Promise<void>;
  /** Dos códigos informados (já normalizados), devolve os que já pertencem a um exemplar da Circulação. */
  findRegisteredBarcodes(barcodes: readonly string[]): Promise<string[]>;
}

/**
 * A `CirculationFacade` no mesmo processo. `handleCopiesReceived` roda o caso de uso
 * `circulation.register-received-copies` pelo mediador, numa transação `mod_circulation` própria: o evento é
 * conferido contra o contrato v1 no `prepare` do caso de uso. `findRegisteredBarcodes` é só leitura (`readOnly`),
 * como a `CatalogFacade` em processo; a Aquisição a chama no `prepare`, nunca dentro da própria transação.
 */
export function createInProcessCirculationFacade(
  mediator: Mediator,
  db: AnyDatabase,
  deps: CirculationDeps,
): CirculationFacade {
  const registerReceivedCopies = createRegisterReceivedCopiesHandler(deps);
  const repositoryFor = resolveRepoFactory(deps);

  return {
    async handleCopiesReceived(event) {
      await mediator.send(registerReceivedCopies, event);
    },
    async findRegisteredBarcodes(barcodes) {
      if (barcodes.length === 0) return [];
      const wanted = barcodes.map((raw) => Barcode.of(raw));
      const copies = await runInUnitOfWork(
        db,
        CIRCULATION_SCOPE,
        (trx) => repositoryFor(trx).findCopiesByBarcodes(wanted),
        { readOnly: true },
      );
      const registered = new Set(copies.map((copy) => copy.barcode.value));
      return wanted.map((barcode) => barcode.value).filter((value) => registered.has(value));
    },
  };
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
