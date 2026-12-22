// Tipos de injeção, mapeadores de DTO e ajudantes compartilhados entre as fatias da Aquisição (fora de dominio/).
// Os mapeadores recebem o agregado e entregam ao contrato valores primitivos (texto e centavos).
import type { ExemplaresRecebidosEventV1, PedidoDto, RecebimentoDto } from "@biblioteca/contract";
import { ProblemError, type ScopedReader } from "@biblioteca/core";
import type { AcervoFacade } from "@biblioteca/module-acervo/publico";
import type { CirculacaoFacade } from "@biblioteca/module-circulacao/publico";
import type { ExemplaresRecebidos } from "../dominio/eventos.ts";
import type { Pedido, Recebimento } from "../dominio/pedido.ts";
import type { ClockPort, PedidoRepository } from "../dominio/ports.ts";
import { AQUISICAO_SCOPE } from "../infraestrutura/aquisicao-scope.ts";
import { kyselyPedidoRepository, type PedidoRepositoryFactory } from "../infraestrutura/kysely-pedido-repository.ts";
import { SystemClock } from "../infraestrutura/system-clock.ts";

/** O que a composição entrega ao módulo: as duas fachadas de que ele depende e, nos testes, relógio e repositório. */
export interface AquisicaoDeps {
  readonly acervo: AcervoFacade;
  readonly circulacao: CirculacaoFacade;
  readonly clock?: ClockPort;
  readonly repositoryFor?: PedidoRepositoryFactory;
}

/** Entrada de `enviar`, `cancelar` e `encerrar`: o pedido e a versão que a bibliotecária viu. */
export interface AcaoDoPedidoInput {
  readonly pedidoId: string;
  readonly versao: number;
}

/** Títulos das obras por `obraId`, lidos do Acervo no `prepare` (o schema `aquisicao` não guarda título). */
export type TitulosDasObras = ReadonlyMap<string, string>;

const TITULO_DE_OBRA_DESCONHECIDA = "Obra não identificada";

export function resolveClock(deps: AquisicaoDeps): ClockPort {
  return deps.clock ?? new SystemClock();
}

export function resolveRepoFactory(deps: AquisicaoDeps): PedidoRepositoryFactory {
  return deps.repositoryFor ?? kyselyPedidoRepository;
}

export async function carregarTitulosDasObras(deps: AquisicaoDeps, obraIds: readonly string[]): Promise<TitulosDasObras> {
  const obras = await deps.acervo.buscarObrasPorIds(obraIds);
  return new Map([...obras].map(([id, resumo]) => [id, resumo.titulo]));
}

/** No `prepare`: o pedido, lido numa transação de leitura própria (`not-found` se não existe). */
export async function lerPedido(deps: AquisicaoDeps, read: ScopedReader, pedidoId: string): Promise<Pedido> {
  const pedido = await read(AQUISICAO_SCOPE, (trx) => resolveRepoFactory(deps)(trx).buscarPorId(pedidoId));
  if (!pedido) throw pedidoNaoEncontrado(pedidoId);
  return pedido;
}

/** `prepare` das fatias que respondem com o pedido: lê o pedido e, fora da transação, os títulos das obras dele. */
export async function prepararTitulosDasObras(
  deps: AquisicaoDeps,
  read: ScopedReader,
  pedidoId: string,
): Promise<TitulosDasObras> {
  const pedido = await lerPedido(deps, read, pedidoId);
  return carregarTitulosDasObras(deps, pedido.props.itens.map((item) => item.props.obraId));
}

/** Dentro da transação: o pedido pelo id ou `not-found`. */
export async function exigirPedido(repo: PedidoRepository, pedidoId: string): Promise<Pedido> {
  const pedido = await repo.buscarPorId(pedidoId);
  if (!pedido) throw pedidoNaoEncontrado(pedidoId);
  return pedido;
}

function pedidoNaoEncontrado(pedidoId: string): ProblemError {
  return new ProblemError("not-found", { detail: `Pedido de compra '${pedidoId}' não encontrado.` });
}

export function paraPedidoDto(pedido: Pedido, titulos: TitulosDasObras): PedidoDto {
  const props = pedido.props;
  return {
    id: props.id,
    nomeFornecedor: props.nomeFornecedor.valor,
    situacao: props.situacao,
    versao: props.versao,
    itens: props.itens.map((item) => ({
      id: item.props.id,
      obraId: item.props.obraId,
      tituloObra: titulos.get(item.props.obraId) ?? TITULO_DE_OBRA_DESCONHECIDA,
      quantidade: item.props.quantidade,
      quantidadeRecebida: item.props.quantidadeRecebida,
      saldo: item.saldo,
      precoUnitarioCentavos: item.props.precoUnitario.centavos,
      totalCentavos: item.total.centavos,
    })),
    recebimentos: props.recebimentos.map(paraRecebimentoDto),
    totalCentavos: pedido.total.centavos,
    criadoEm: props.criadoEm,
    enviadoEm: props.enviadoEm,
    canceladoEm: props.canceladoEm,
    encerradoEm: props.encerradoEm,
    atualizadoEm: props.atualizadoEm,
  };
}

export function paraRecebimentoDto(recebimento: Recebimento): RecebimentoDto {
  return {
    id: recebimento.id,
    recebidoEm: recebimento.recebidoEm,
    exemplares: recebimento.exemplares.map((exemplar) => ({ itemId: exemplar.itemId, obraId: exemplar.obraId, codigoDeBarras: exemplar.codigoDeBarras.valor })),
  };
}

/** Traduz o evento de domínio para o contrato `ExemplaresRecebidos` v1 que a Circulação valida (ADR-0031). */
export function montarExemplaresRecebidosEventV1(evento: ExemplaresRecebidos): ExemplaresRecebidosEventV1 {
  return {
    eventoId: evento.eventoId,
    versaoEsquema: 1,
    ocorridoEm: evento.ocorridoEm,
    pedidoId: evento.pedidoId,
    recebimentoId: evento.recebimentoId,
    exemplares: evento.exemplares.map((exemplar) => ({ obraId: exemplar.obraId, codigoDeBarras: exemplar.codigoDeBarras })),
  };
}
