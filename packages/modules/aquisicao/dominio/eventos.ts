// Evento de domínio da Aquisição (spec 006, ADR-0031). O agregado só o registra; a fatia o traduz para o
// contrato `CopiesReceivedEventV1` e o publica depois do COMMIT. Por isso o domínio não importa `@biblioteca/contract`.

/** Os exemplares de um recebimento, prontos para a Circulação registrá-los (RN-12). */
export interface CopiesReceived {
  readonly type: "CopiesReceived";
  readonly eventId: string;
  readonly occurredAt: string;
  readonly purchaseOrderId: string;
  readonly receiptId: string;
  readonly copies: readonly { readonly workId: string; readonly barcode: string }[];
}
