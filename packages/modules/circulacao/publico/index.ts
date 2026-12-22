// Exportações públicas do módulo Circulação (tipos e adaptadores de integração para a composição).
import type { ExemplaresRecebidosEventV1 } from "@biblioteca/contract";
import { type AnyDatabase, type Mediator, runInUnitOfWork } from "@biblioteca/core";
import { CodigoDeBarras } from "../dominio/objetos-de-valor.ts";
import { CIRCULACAO_SCOPE } from "../dominio/ports.ts";
import { type CirculacaoDeps, resolveRepoFactory } from "../fatias/compartilhado.ts";
import { criarRegistrarExemplaresRecebidosHandler } from "../fatias/registrar-exemplares-recebidos/handler.ts";

/** Fachada que a Aquisição enxerga da Circulação (ADR-0031): o contrato entre os dois módulos. */
export interface CirculacaoFacade {
  /** Registra os exemplares recebidos e atende a fila de reserva; idempotente pelo código de barras. */
  tratarExemplaresRecebidos(evento: ExemplaresRecebidosEventV1): Promise<void>;
  /** Dos códigos informados (já normalizados), devolve os que já pertencem a um exemplar da Circulação. */
  buscarCodigosDeBarrasRegistrados(codigosDeBarras: readonly string[]): Promise<string[]>;
}

/**
 * A `CirculacaoFacade` no mesmo processo. `tratarExemplaresRecebidos` roda o caso de uso
 * `circulacao.registrar-exemplares-recebidos` pelo mediador, numa transação `mod_circulacao` própria: o evento é
 * conferido contra o contrato v1 no `prepare` do caso de uso. `buscarCodigosDeBarrasRegistrados` é só leitura (`readOnly`),
 * como a `AcervoFacade` em processo; a Aquisição a chama no `prepare`, nunca dentro da própria transação.
 */
export function criarCirculacaoFacadeEmProcesso(
  mediator: Mediator,
  db: AnyDatabase,
  deps: CirculacaoDeps,
): CirculacaoFacade {
  const registrarExemplaresRecebidos = criarRegistrarExemplaresRecebidosHandler(deps);
  const repositoryFor = resolveRepoFactory(deps);

  return {
    async tratarExemplaresRecebidos(evento) {
      await mediator.send(registrarExemplaresRecebidos, evento);
    },
    async buscarCodigosDeBarrasRegistrados(codigosDeBarras) {
      if (codigosDeBarras.length === 0) return [];
      const procurados = codigosDeBarras.map((bruto) => CodigoDeBarras.de(bruto));
      const exemplares = await runInUnitOfWork(
        db,
        CIRCULACAO_SCOPE,
        (trx) => repositoryFor(trx).buscarExemplaresPorCodigosDeBarras(procurados),
        { readOnly: true },
      );
      const registrados = new Set(exemplares.map((exemplar) => exemplar.codigoDeBarras.valor));
      return procurados.map((codigoDeBarras) => codigoDeBarras.valor).filter((valor) => registrados.has(valor));
    },
  };
}

export {
  InMemorySecretaria,
  type RegistroBrutoDaSecretaria,
  REGISTROS_PADRAO_DA_SECRETARIA,
} from "../infraestrutura/tradutor-da-secretaria.ts";
export {
  type CalendarioBruto,
  CalendarioConformistaClient,
  gerarDiasLetivos,
} from "../infraestrutura/calendario-client.ts";
export type { CirculacaoDeps } from "../fatias/compartilhado.ts";
export type { CalendarioAcademicoPort, SecretariaPort } from "../dominio/ports.ts";
export { type ClockPort, FixedClock, SystemClock } from "../dominio/objetos-de-valor.ts";
