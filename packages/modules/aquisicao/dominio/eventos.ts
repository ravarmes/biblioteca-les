// Evento de domínio da Aquisição (spec 006, ADR-0031). O agregado só o registra; a fatia o traduz para o
// contrato `ExemplaresRecebidosEventV1` e o publica depois do COMMIT. Por isso o domínio não importa `@biblioteca/contract`.

/** Os exemplares de um recebimento, prontos para a Circulação registrá-los (RN-12). */
export interface ExemplaresRecebidos {
  readonly type: "ExemplaresRecebidos";
  readonly eventoId: string;
  readonly ocorridoEm: string;
  readonly pedidoId: string;
  readonly recebimentoId: string;
  readonly exemplares: readonly { readonly obraId: string; readonly codigoDeBarras: string }[];
}
