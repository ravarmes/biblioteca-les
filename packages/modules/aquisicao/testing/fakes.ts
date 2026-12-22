// Dublês de teste da Aquisição: usados pelas fatias e pelos testes de integração, nunca pelo código de produção.
import type { ExemplaresRecebidosEventV1 } from "@biblioteca/contract";
import type { CirculacaoFacade } from "@biblioteca/module-circulacao/publico";

/**
 * A `CirculacaoFacade` falsa: registra os eventos `ExemplaresRecebidos` entregues, responde como "já cadastrados" os
 * códigos de `codigosDeBarrasCadastrados` e guarda cada consulta feita (para provar que ela ocorre no `prepare`).
 */
export class FakeCirculacaoFacade implements CirculacaoFacade {
  readonly eventosRecebidos: ExemplaresRecebidosEventV1[] = [];
  readonly codigosDeBarrasCadastrados = new Set<string>();
  readonly consultas: (readonly string[])[] = [];
  /** Se preenchido, `tratarExemplaresRecebidos` falha com este erro (simula a Circulação fora do ar depois do COMMIT). */
  erroNaEntrega: Error | null = null;
  /** Quantas vezes `tratarExemplaresRecebidos` foi chamada, inclusive as que falharam por `erroNaEntrega`. */
  tentativasDeEntrega = 0;

  async tratarExemplaresRecebidos(evento: ExemplaresRecebidosEventV1): Promise<void> {
    this.tentativasDeEntrega += 1;
    if (this.erroNaEntrega) throw this.erroNaEntrega;
    this.eventosRecebidos.push(evento);
  }

  async buscarCodigosDeBarrasCadastrados(codigosDeBarras: readonly string[]): Promise<string[]> {
    this.consultas.push(codigosDeBarras);
    return codigosDeBarras.filter((codigoDeBarras) => this.codigosDeBarrasCadastrados.has(codigoDeBarras));
  }
}
