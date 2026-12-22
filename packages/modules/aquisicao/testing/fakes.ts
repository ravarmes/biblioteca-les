// Dublês de teste da Aquisição: usados pelas fatias e pelos testes de integração, nunca pelo código de produção.
import type { ExemplaresRecebidosEventV1 } from "@biblioteca/contract";
import type { CirculacaoFacade } from "@biblioteca/module-circulacao/publico";

/**
 * A `CirculacaoFacade` falsa: registra os eventos `ExemplaresRecebidos` entregues, responde como "já registrados" os
 * códigos de `codigosDeBarrasRegistrados` e guarda cada consulta feita (para provar que ela ocorre no `prepare`).
 */
export class FakeCirculacaoFacade implements CirculacaoFacade {
  readonly eventosRecebidos: ExemplaresRecebidosEventV1[] = [];
  readonly codigosDeBarrasRegistrados = new Set<string>();
  readonly lookups: (readonly string[])[] = [];
  /** Se preenchido, `tratarExemplaresRecebidos` falha com este erro (simula a Circulação fora do ar depois do COMMIT). */
  deliveryError: Error | null = null;
  /** Quantas vezes `tratarExemplaresRecebidos` foi chamada, inclusive as que falharam por `deliveryError`. */
  deliveryAttempts = 0;

  async tratarExemplaresRecebidos(evento: ExemplaresRecebidosEventV1): Promise<void> {
    this.deliveryAttempts += 1;
    if (this.deliveryError) throw this.deliveryError;
    this.eventosRecebidos.push(evento);
  }

  async buscarCodigosDeBarrasRegistrados(codigosDeBarras: readonly string[]): Promise<string[]> {
    this.lookups.push(codigosDeBarras);
    return codigosDeBarras.filter((codigoDeBarras) => this.codigosDeBarrasRegistrados.has(codigoDeBarras));
  }
}
