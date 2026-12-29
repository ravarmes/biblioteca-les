// Portas do módulo Aquisição (Clean Architecture: interfaces puras em dominio/, sem dependência de Kysely ou HTTP).
import type { SituacaoNoRelatorioDeCompras } from "@biblioteca/contract";
import type { PageResult } from "@biblioteca/core";
import type { CodigoDeBarras } from "./objetos-de-valor.ts";
import type { Pedido, Recebimento, SituacaoDoPedido } from "./pedido.ts";

/** Relógio injetado: `enviadoEm`, `canceladoEm`, `encerradoEm` e `recebidoEm` vêm dele, e o teste fixa o instante. */
export interface ClockPort {
  nowIso(): string;
}

export interface FiltroDePedidos {
  readonly situacao?: SituacaoDoPedido;
  readonly limit: number;
  readonly cursor?: string;
}

/** Relatório de compras (ADR-0036): período pela data de abertura do pedido, com os dois dias incluídos. */
export interface FiltroDeComprasPorFornecedor {
  readonly dataInicio: string;
  readonly dataTermino: string;
  readonly situacao?: SituacaoNoRelatorioDeCompras;
}

export interface ComprasDoFornecedor {
  readonly nomeFornecedor: string;
  readonly pedidos: number;
  readonly exemplaresEncomendados: number;
  readonly exemplaresRecebidos: number;
  readonly valorEncomendadoCentavos: number;
  readonly valorRecebidoCentavos: number;
}

export interface PedidoRepository {
  /** Grava o pedido novo com os itens. */
  inserir(pedido: Pedido): Promise<void>;
  /** O agregado inteiro (itens e recebimentos); `null` se não existe. */
  buscarPorId(pedidoId: string): Promise<Pedido | null>;
  /**
   * Grava o agregado: só atualiza se a versão do banco ainda for `versaoEsperada` (senão `version-conflict`).
   * `recebimentoNovo`, se houver, precisa ser a última entrada de `pedido.recebimentos` (é o que `Pedido.receber`
   * devolve junto com o pedido); ele entra junto, com os códigos; um código repetido vira `codigo-de-barras-ja-cadastrado` e o
   * `CHECK` de saldo do banco vira `recebimento-excede-pedido`.
   */
  salvar(pedido: Pedido, versaoEsperada: number, recebimentoNovo?: Recebimento): Promise<void>;
  /** Dos códigos informados, os que já foram recebidos em qualquer pedido. */
  buscarCodigosDeBarrasRecebidos(codigosDeBarras: readonly CodigoDeBarras[]): Promise<CodigoDeBarras[]>;
  /** Pedidos em ordem `id DESC`, com filtro opcional por estado e cursor opaco (ADR-0020). */
  listar(filter: FiltroDePedidos): Promise<PageResult<Pedido>>;
  /** Uma linha por fornecedor, sem ordem garantida; pedido cancelado não é compra e nunca entra na conta. */
  somarComprasPorFornecedor(filtro: FiltroDeComprasPorFornecedor): Promise<ComprasDoFornecedor[]>;
}
