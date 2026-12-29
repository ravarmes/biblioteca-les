// Repositório PostgreSQL do agregado Pedido (schema aquisicao, role mod_aquisicao) via Kysely.
import { decodeCursor, newUuidV7, type PageResult, ProblemError, toPage } from "@biblioteca/core";
import { type Kysely, sql } from "kysely";
import { Dinheiro } from "../dominio/dinheiro.ts";
import { CodigoDeBarras, NomeDoFornecedor } from "../dominio/objetos-de-valor.ts";
import {
  type ExemplarRecebido,
  ItemDoPedido,
  Pedido,
  type Recebimento,
  type SituacaoDoPedido,
} from "../dominio/pedido.ts";
import type { ComprasDoFornecedor, FiltroDeComprasPorFornecedor, FiltroDePedidos, PedidoRepository } from "../dominio/ports.ts";

export type PedidoRepositoryFactory = (trx: Kysely<unknown>) => PedidoRepository;

interface PedidoRow {
  readonly id: string;
  readonly nome_fornecedor: string;
  readonly situacao: SituacaoDoPedido;
  readonly versao: number;
  readonly criado_em: Date | string;
  readonly enviado_em: Date | string | null;
  readonly cancelado_em: Date | string | null;
  readonly encerrado_em: Date | string | null;
  readonly atualizado_em: Date | string;
}

interface ItemDoPedidoRow {
  readonly id: string;
  readonly pedido_id: string;
  readonly obra_id: string;
  readonly quantidade: number;
  readonly preco_unitario_centavos: number;
  readonly quantidade_recebida: number;
}

interface RecebimentoRow {
  readonly id: string;
  readonly pedido_id: string;
  readonly recebido_em: Date | string;
}

interface ExemplarRecebidoRow {
  readonly recebimento_id: string;
  readonly item_do_pedido_id: string;
  readonly obra_id: string;
  readonly codigo_de_barras: string;
}

const COLUNAS_DO_PEDIDO = sql`id, nome_fornecedor, situacao, versao, criado_em, enviado_em, cancelado_em, encerrado_em, atualizado_em`;

function toIso(valor: Date | string): string {
  return valor instanceof Date ? valor.toISOString() : new Date(valor).toISOString();
}

function toIsoOrNull(valor: Date | string | null): string | null {
  return valor === null ? null : toIso(valor);
}

/** Nome que o PostgreSQL dá ao `UNIQUE (codigo_de_barras)` de `aquisicao.exemplares_recebidos` (migration 0007). */
const CODIGO_DE_BARRAS_RECEBIDO_CONSTRAINT = "exemplares_recebidos_codigo_de_barras_key";

function pgErrorOf(error: unknown): { code?: string; constraint?: string } {
  return typeof error === "object" && error !== null ? (error as { code?: string; constraint?: string }) : {};
}

export class KyselyPedidoRepository implements PedidoRepository {
  readonly #trx: Kysely<unknown>;

  constructor(trx: Kysely<unknown>) {
    this.#trx = trx;
  }

  async inserir(pedido: Pedido): Promise<void> {
    const props = pedido.props;
    await sql`
      INSERT INTO aquisicao.pedidos
        (id, nome_fornecedor, situacao, versao, criado_em, enviado_em, cancelado_em, encerrado_em, atualizado_em)
      VALUES (
        ${props.id}::uuid,
        ${props.nomeFornecedor.valor},
        ${props.situacao},
        ${props.versao},
        ${props.criadoEm}::timestamptz,
        ${props.enviadoEm}::timestamptz,
        ${props.canceladoEm}::timestamptz,
        ${props.encerradoEm}::timestamptz,
        ${props.atualizadoEm}::timestamptz
      )
    `.execute(this.#trx);
    for (const item of props.itens) {
      await sql`
        INSERT INTO aquisicao.itens_do_pedido
          (id, pedido_id, obra_id, quantidade, preco_unitario_centavos, quantidade_recebida)
        VALUES (
          ${item.props.id}::uuid,
          ${props.id}::uuid,
          ${item.props.obraId}::uuid,
          ${item.props.quantidade},
          ${item.props.precoUnitario.centavos},
          ${item.props.quantidadeRecebida}
        )
      `.execute(this.#trx);
    }
  }

  async buscarPorId(pedidoId: string): Promise<Pedido | null> {
    const res = await sql<PedidoRow>`
      SELECT ${COLUNAS_DO_PEDIDO} FROM aquisicao.pedidos WHERE id = ${pedidoId}::uuid LIMIT 1
    `.execute(this.#trx);
    const [pedido] = await this.#hydrate(res.rows);
    return pedido ?? null;
  }

  async salvar(pedido: Pedido, versaoEsperada: number, recebimentoNovo?: Recebimento): Promise<void> {
    const props = pedido.props;
    const atualizado = await sql<{ id: string }>`
      UPDATE aquisicao.pedidos
      SET situacao = ${props.situacao}, versao = ${props.versao}, enviado_em = ${props.enviadoEm}::timestamptz,
        cancelado_em = ${props.canceladoEm}::timestamptz, encerrado_em = ${props.encerradoEm}::timestamptz,
        atualizado_em = ${props.atualizadoEm}::timestamptz
      WHERE id = ${props.id}::uuid AND versao = ${versaoEsperada}
      RETURNING id
    `.execute(this.#trx);
    if (!atualizado.rows[0]) {
      const atual = await sql<{ versao: number }>`
        SELECT versao FROM aquisicao.pedidos WHERE id = ${props.id}::uuid
      `.execute(this.#trx);
      if (!atual.rows[0]) throw new ProblemError("not-found", { detail: "Pedido de compra não encontrado." });
      throw new ProblemError("version-conflict", {
        detail: "O pedido foi alterado por outra operação; recarregue os dados.",
        currentVersion: atual.rows[0].versao,
      });
    }
    if (recebimentoNovo) await this.#inserirRecebimento(pedido, recebimentoNovo);
  }

  async buscarCodigosDeBarrasRecebidos(codigosDeBarras: readonly CodigoDeBarras[]): Promise<CodigoDeBarras[]> {
    if (codigosDeBarras.length === 0) return [];
    const values = sql.join(codigosDeBarras.map((codigoDeBarras) => sql`${codigoDeBarras.valor}`));
    const res = await sql<{ codigo_de_barras: string }>`
      SELECT codigo_de_barras FROM aquisicao.exemplares_recebidos WHERE codigo_de_barras IN (${values})
    `.execute(this.#trx);
    return res.rows.map((row) => CodigoDeBarras.de(row.codigo_de_barras));
  }

  async listar(filter: FiltroDePedidos): Promise<PageResult<Pedido>> {
    const conditions = [];
    if (filter.situacao) conditions.push(sql`situacao = ${filter.situacao}`);
    if (filter.cursor) conditions.push(sql`id < ${decodeCursor(filter.cursor).id}::uuid`);
    const where = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const res = await sql<PedidoRow>`
      SELECT ${COLUNAS_DO_PEDIDO} FROM aquisicao.pedidos
      ${where}
      ORDER BY id DESC
      LIMIT ${filter.limit + 1}
    `.execute(this.#trx);
    const page = toPage(res.rows, filter.limit);
    return { items: await this.#hydrate(page.items), nextCursor: page.nextCursor };
  }

  async somarComprasPorFornecedor(filtro: FiltroDeComprasPorFornecedor): Promise<ComprasDoFornecedor[]> {
    const porSituacao = filtro.situacao ? sql`p.situacao = ${filtro.situacao}` : sql`p.situacao <> 'cancelado'`;
    // As somas saem do banco como `bigint`, que o driver entrega como texto.
    const res = await sql<{ readonly nomeFornecedor: string } & Record<Exclude<keyof ComprasDoFornecedor, "nomeFornecedor">, string | number>>`
      SELECT
        p.nome_fornecedor AS "nomeFornecedor",
        COUNT(DISTINCT p.id) AS pedidos,
        SUM(i.quantidade) AS "exemplaresEncomendados",
        SUM(i.quantidade_recebida) AS "exemplaresRecebidos",
        SUM(i.quantidade::bigint * i.preco_unitario_centavos) AS "valorEncomendadoCentavos",
        SUM(i.quantidade_recebida::bigint * i.preco_unitario_centavos) AS "valorRecebidoCentavos"
      FROM aquisicao.pedidos p
      JOIN aquisicao.itens_do_pedido i ON i.pedido_id = p.id
      WHERE p.criado_em >= ${filtro.dataInicio}::timestamp AT TIME ZONE 'UTC'
        AND p.criado_em < (${filtro.dataTermino}::timestamp + INTERVAL '1 day') AT TIME ZONE 'UTC'
        AND ${porSituacao}
      GROUP BY p.nome_fornecedor
    `.execute(this.#trx);
    return res.rows.map((row) => ({
      nomeFornecedor: row.nomeFornecedor,
      pedidos: Number(row.pedidos),
      exemplaresEncomendados: Number(row.exemplaresEncomendados),
      exemplaresRecebidos: Number(row.exemplaresRecebidos),
      valorEncomendadoCentavos: Number(row.valorEncomendadoCentavos),
      valorRecebidoCentavos: Number(row.valorRecebidoCentavos),
    }));
  }

  /**
   * Grava o saldo dos itens tocados, o recebimento e os códigos. Duas barreiras do banco viram problema:
   * `UNIQUE (codigo_de_barras)` -> `codigo-de-barras-ja-cadastrado` e o `CHECK` do saldo -> `recebimento-excede-pedido`.
   */
  async #inserirRecebimento(pedido: Pedido, recebimento: Recebimento): Promise<void> {
    try {
      for (const item of pedido.props.itens) {
        if (!recebimento.exemplares.some((exemplar) => exemplar.itemId === item.props.id)) continue;
        await sql`
          UPDATE aquisicao.itens_do_pedido SET quantidade_recebida = ${item.props.quantidadeRecebida}
          WHERE id = ${item.props.id}::uuid
        `.execute(this.#trx);
      }
      await sql`
        INSERT INTO aquisicao.recebimentos (id, pedido_id, recebido_em)
        VALUES (${recebimento.id}::uuid, ${pedido.props.id}::uuid, ${recebimento.recebidoEm}::timestamptz)
      `.execute(this.#trx);
      for (const exemplar of recebimento.exemplares) {
        await sql`
          INSERT INTO aquisicao.exemplares_recebidos (id, recebimento_id, item_do_pedido_id, codigo_de_barras)
          VALUES (${newUuidV7()}::uuid, ${recebimento.id}::uuid, ${exemplar.itemId}::uuid, ${exemplar.codigoDeBarras.valor})
        `.execute(this.#trx);
      }
    } catch (error) {
      const { code, constraint } = pgErrorOf(error);
      // Só o UNIQUE do código de barras recebido vira `codigo-de-barras-ja-cadastrado`; outra violação de unicidade é defeito e sobe.
      if (code === "23505" && constraint === CODIGO_DE_BARRAS_RECEBIDO_CONSTRAINT) {
        throw new ProblemError("codigo-de-barras-ja-cadastrado", { detail: "Um dos códigos de barras já foi recebido." });
      }
      if (code === "23514") {
        throw new ProblemError("recebimento-excede-pedido", { detail: "O recebimento passa do encomendado." });
      }
      throw error;
    }
  }

  /** Monta os agregados das linhas de pedido lidas: itens, recebimentos e códigos em três consultas, não N+1. */
  async #hydrate(pedidos: readonly PedidoRow[]): Promise<Pedido[]> {
    if (pedidos.length === 0) return [];
    const ids = sql.join(pedidos.map((row) => sql`${row.id}::uuid`));
    const itens = await sql<ItemDoPedidoRow>`
      SELECT id, pedido_id, obra_id, quantidade, preco_unitario_centavos, quantidade_recebida
      FROM aquisicao.itens_do_pedido WHERE pedido_id IN (${ids}) ORDER BY id
    `.execute(this.#trx);
    const recebimentos = await sql<RecebimentoRow>`
      SELECT id, pedido_id, recebido_em
      FROM aquisicao.recebimentos WHERE pedido_id IN (${ids}) ORDER BY id
    `.execute(this.#trx);
    const exemplares = await sql<ExemplarRecebidoRow>`
      SELECT c.recebimento_id, c.item_do_pedido_id, i.obra_id, c.codigo_de_barras
      FROM aquisicao.exemplares_recebidos c
      JOIN aquisicao.recebimentos r ON r.id = c.recebimento_id
      JOIN aquisicao.itens_do_pedido i ON i.id = c.item_do_pedido_id
      WHERE r.pedido_id IN (${ids}) ORDER BY c.id
    `.execute(this.#trx);

    return pedidos.map((row) =>
      Pedido.reconstituir({
        id: row.id,
        nomeFornecedor: NomeDoFornecedor.de(row.nome_fornecedor),
        situacao: row.situacao,
        versao: row.versao,
        itens: itens.rows
          .filter((item) => item.pedido_id === row.id)
          .map((item) =>
            ItemDoPedido.reconstituir({
              id: item.id,
              obraId: item.obra_id,
              quantidade: item.quantidade,
              precoUnitario: Dinheiro.deCentavos(item.preco_unitario_centavos),
              quantidadeRecebida: item.quantidade_recebida,
            }),
          ),
        recebimentos: recebimentos.rows
          .filter((recebimento) => recebimento.pedido_id === row.id)
          .map((recebimento) => ({
            id: recebimento.id,
            recebidoEm: toIso(recebimento.recebido_em),
            exemplares: exemplares.rows
              .filter((exemplar) => exemplar.recebimento_id === recebimento.id)
              .map(
                (exemplar): ExemplarRecebido => ({
                  itemId: exemplar.item_do_pedido_id,
                  obraId: exemplar.obra_id,
                  codigoDeBarras: CodigoDeBarras.de(exemplar.codigo_de_barras),
                }),
              ),
          })),
        criadoEm: toIso(row.criado_em),
        enviadoEm: toIsoOrNull(row.enviado_em),
        canceladoEm: toIsoOrNull(row.cancelado_em),
        encerradoEm: toIsoOrNull(row.encerrado_em),
        atualizadoEm: toIso(row.atualizado_em),
      }),
    );
  }
}

export function kyselyPedidoRepository(trx: Kysely<unknown>): PedidoRepository {
  return new KyselyPedidoRepository(trx);
}
