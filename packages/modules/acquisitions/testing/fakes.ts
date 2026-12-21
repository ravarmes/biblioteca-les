// Dublês de teste da Aquisição: usados pelas fatias e pelos testes de integração, nunca pelo código de produção.
import type { CopiesReceivedEventV1 } from "@biblioteca/contract";
import type { CirculationFacade } from "@biblioteca/module-circulation/public";

/**
 * A `CirculationFacade` falsa: registra os eventos `CopiesReceived` entregues, responde como "já registrados" os
 * códigos de `registeredBarcodes` e guarda cada consulta feita (para provar que ela ocorre no `prepare`).
 */
export class FakeCirculationFacade implements CirculationFacade {
  readonly receivedEvents: CopiesReceivedEventV1[] = [];
  readonly registeredBarcodes = new Set<string>();
  readonly lookups: (readonly string[])[] = [];
  /** Se preenchido, `handleCopiesReceived` falha com este erro (simula a Circulação fora do ar depois do COMMIT). */
  deliveryError: Error | null = null;
  /** Quantas vezes `handleCopiesReceived` foi chamada, inclusive as que falharam por `deliveryError`. */
  deliveryAttempts = 0;

  async handleCopiesReceived(event: CopiesReceivedEventV1): Promise<void> {
    this.deliveryAttempts += 1;
    if (this.deliveryError) throw this.deliveryError;
    this.receivedEvents.push(event);
  }

  async findRegisteredBarcodes(barcodes: readonly string[]): Promise<string[]> {
    this.lookups.push(barcodes);
    return barcodes.filter((barcode) => this.registeredBarcodes.has(barcode));
  }
}
