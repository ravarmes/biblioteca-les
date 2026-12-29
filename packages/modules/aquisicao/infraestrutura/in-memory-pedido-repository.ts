// Repositório em memória do agregado Pedido: o dublê das fatias nos testes sem banco (ADR-0028).
// Reproduz o que o PostgreSQL garante: versão otimista, UNIQUE (codigo_de_barras) e o CHECK do saldo.
import { decodeCursor, type PageResult, ProblemError, toPage } from "@biblioteca/core";
import type { CodigoDeBarras } from "../dominio/objetos-de-valor.ts";
import type { Pedido, Recebimento } from "../dominio/pedido.ts";
import type { ComprasDoFornecedor, FiltroDeComprasPorFornecedor, FiltroDePedidos, PedidoRepository } from "../dominio/ports.ts";

export class InMemoryPedidoRepository implements PedidoRepository {
  readonly pedidos = new Map<string, Pedido>();

  async inserir(pedido: Pedido): Promise<void> {
    this.pedidos.set(pedido.props.id, pedido);
  }

  async buscarPorId(pedidoId: string): Promise<Pedido | null> {
    return this.pedidos.get(pedidoId) ?? null;
  }

  async salvar(pedido: Pedido, versaoEsperada: number, recebimentoNovo?: Recebimento): Promise<void> {
    const atual = this.pedidos.get(pedido.props.id);
    if (!atual) throw new ProblemError("not-found", { detail: "Pedido de compra não encontrado." });
    if (atual.props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "O pedido foi alterado por outra operação; recarregue os dados.",
        currentVersion: atual.props.versao,
      });
    }
    if (recebimentoNovo) {
      const jaRecebidos = new Set(this.#codigosDeBarrasRecebidos());
      if (recebimentoNovo.exemplares.some((exemplar) => jaRecebidos.has(exemplar.codigoDeBarras.valor))) {
        throw new ProblemError("codigo-de-barras-ja-cadastrado", { detail: "Um dos códigos de barras já foi recebido." });
      }
      if (pedido.props.itens.some((item) => item.saldo < 0)) {
        throw new ProblemError("recebimento-excede-pedido", { detail: "O recebimento passa do encomendado." });
      }
    }
    this.pedidos.set(pedido.props.id, pedido);
  }

  async buscarCodigosDeBarrasRecebidos(codigosDeBarras: readonly CodigoDeBarras[]): Promise<CodigoDeBarras[]> {
    const jaRecebidos = new Set(this.#codigosDeBarrasRecebidos());
    return codigosDeBarras.filter((codigoDeBarras) => jaRecebidos.has(codigoDeBarras.valor));
  }

  async listar(filter: FiltroDePedidos): Promise<PageResult<Pedido>> {
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : null;
    const rows = [...this.pedidos.values()]
      .filter((pedido) => !filter.situacao || pedido.props.situacao === filter.situacao)
      .map((pedido) => ({ id: pedido.props.id, pedido }))
      .filter((row) => !cursorId || row.id < cursorId)
      .sort((a, b) => (a.id < b.id ? 1 : -1));
    const page = toPage(rows, filter.limit);
    return { items: page.items.map((row) => row.pedido), nextCursor: page.nextCursor };
  }

  async somarComprasPorFornecedor(filtro: FiltroDeComprasPorFornecedor): Promise<ComprasDoFornecedor[]> {
    const compras = new Map<string, ComprasDoFornecedor>();
    for (const { props } of this.pedidos.values()) {
      const dia = props.criadoEm.slice(0, 10);
      if (dia < filtro.dataInicio || dia > filtro.dataTermino) continue;
      if (props.situacao === "cancelado" || (filtro.situacao && props.situacao !== filtro.situacao)) continue;
      const nomeFornecedor = props.nomeFornecedor.valor;
      const somar = (campo: Exclude<keyof ComprasDoFornecedor, "nomeFornecedor">, valores: number[]) =>
        valores.reduce((soma, valor) => soma + valor, compras.get(nomeFornecedor)?.[campo] ?? 0);
      compras.set(nomeFornecedor, {
        nomeFornecedor,
        pedidos: somar("pedidos", [1]),
        exemplaresEncomendados: somar("exemplaresEncomendados", props.itens.map((item) => item.props.quantidade)),
        exemplaresRecebidos: somar("exemplaresRecebidos", props.itens.map((item) => item.props.quantidadeRecebida)),
        valorEncomendadoCentavos: somar("valorEncomendadoCentavos", props.itens.map((item) => item.total.centavos)),
        valorRecebidoCentavos: somar(
          "valorRecebidoCentavos",
          props.itens.map((item) => item.props.quantidadeRecebida * item.props.precoUnitario.centavos),
        ),
      });
    }
    return [...compras.values()];
  }

  #codigosDeBarrasRecebidos(): string[] {
    return [...this.pedidos.values()].flatMap((pedido) =>
      pedido.props.recebimentos.flatMap((recebimento) => recebimento.exemplares.map((exemplar) => exemplar.codigoDeBarras.valor)),
    );
  }
}
