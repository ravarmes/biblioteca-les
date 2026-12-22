// Pedido, o agregado do pedido de compra, com seus itens (ItemDoPedido) e recebimentos — spec 006.
// A raiz guarda as invariantes (RN-09 a RN-14): a máquina de estados do pedido e "nunca recebe mais do que
// encomendou". Cada operação devolve um agregado novo (o lido não muda) e confere, nesta ordem, a `versao`
// (ADR-0021), o estado, o item e o saldo, para o erro de cada falha ser sempre o mesmo.
import { newUuidV7, ProblemError } from "@biblioteca/core";
import { Dinheiro } from "./dinheiro.ts";
import type { ExemplaresRecebidos } from "./eventos.ts";
import { type CodigoDeBarras, NomeDoFornecedor } from "./objetos-de-valor.ts";

export const SITUACOES_DO_PEDIDO = [
  "aberto",
  "enviado",
  "recebido-em-parte",
  "recebido",
  "cancelado",
  "encerrado",
] as const;
export type SituacaoDoPedido = (typeof SITUACOES_DO_PEDIDO)[number];

/** Teto de quantidade e de preço unitário: o maior `integer` do PostgreSQL, que é como as colunas guardam os dois. */
export const TETO_DE_INTEIRO = 2_147_483_647;

export interface ItemDoPedidoProps {
  readonly id: string;
  readonly obraId: string;
  readonly quantidade: number;
  readonly precoUnitario: Dinheiro;
  readonly quantidadeRecebida: number;
}

/** Item do pedido: uma obra do Acervo (só o `obraId`), a quantidade encomendada e o preço unitário. */
export class ItemDoPedido {
  readonly props: ItemDoPedidoProps;

  private constructor(props: ItemDoPedidoProps) {
    this.props = props;
  }

  /**
   * `index` é a posição do item no pedido, para apontar o campo (`itens.0.quantidade`) na recusa. Quantidade e
   * preço têm teto (`TETO_DE_INTEIRO`) e o total do item é calculado já aqui: um pedido que não consegue
   * somar seus totais é recusado na abertura, em vez de ser gravado e ficar ilegível.
   */
  static abrir(input: { obraId: string; quantidade: number; precoUnitarioCentavos: number }, index: number): ItemDoPedido {
    if (!Number.isSafeInteger(input.quantidade) || input.quantidade < 1) {
      throw itemInvalido(`itens.${index}.quantidade`, "quantidade deve ser um inteiro >= 1");
    }
    if (input.quantidade > TETO_DE_INTEIRO) {
      throw itemInvalido(`itens.${index}.quantidade`, `quantidade deve ser no máximo ${TETO_DE_INTEIRO}`);
    }
    if (!Number.isSafeInteger(input.precoUnitarioCentavos) || input.precoUnitarioCentavos < 1) {
      throw itemInvalido(`itens.${index}.precoUnitarioCentavos`, "preço unitário deve ser um inteiro de centavos >= 1");
    }
    if (input.precoUnitarioCentavos > TETO_DE_INTEIRO) {
      throw itemInvalido(`itens.${index}.precoUnitarioCentavos`, `preço unitário deve ser no máximo ${TETO_DE_INTEIRO} centavos`);
    }
    const item = new ItemDoPedido({
      id: newUuidV7(),
      obraId: input.obraId,
      quantidade: input.quantidade,
      precoUnitario: Dinheiro.deCentavos(input.precoUnitarioCentavos),
      quantidadeRecebida: 0,
    });
    try {
      void item.total;
    } catch {
      throw itemInvalido(`itens.${index}.precoUnitarioCentavos`, "total do item (quantidade x preço) passa do limite de dinheiro");
    }
    return item;
  }

  static reconstituir(props: ItemDoPedidoProps): ItemDoPedido {
    return new ItemDoPedido(props);
  }

  /** O que ainda falta chegar; num pedido `encerrado`, é o saldo não entregue (RN-14). */
  get saldo(): number {
    return this.props.quantidade - this.props.quantidadeRecebida;
  }

  /** Total do item: `quantidade * precoUnitario`. */
  get total(): Dinheiro {
    return this.props.precoUnitario.multiplicarPor(this.props.quantidade);
  }

  comRecebidos(quantos: number): ItemDoPedido {
    return new ItemDoPedido({ ...this.props, quantidadeRecebida: this.props.quantidadeRecebida + quantos });
  }
}

/** Um exemplar lido no balcão, já ligado ao item e à obra do pedido. */
export interface ExemplarRecebido {
  readonly itemId: string;
  readonly obraId: string;
  readonly codigoDeBarras: CodigoDeBarras;
}

/** Uma confirmação de recebimento: tudo ou nada, só acréscimo (nunca se edita nem se apaga). */
export interface Recebimento {
  readonly id: string;
  readonly recebidoEm: string;
  readonly exemplares: readonly ExemplarRecebido[];
}

/** O que a bibliotecária lê: o item de cada exemplar que chegou e o código de barras dele. */
export interface LinhaDoRecebimento {
  readonly itemId: string;
  readonly codigoDeBarras: CodigoDeBarras;
}

export interface PedidoProps {
  readonly id: string;
  readonly nomeFornecedor: NomeDoFornecedor;
  readonly situacao: SituacaoDoPedido;
  readonly versao: number;
  readonly itens: readonly ItemDoPedido[];
  readonly recebimentos: readonly Recebimento[];
  readonly criadoEm: string;
  readonly enviadoEm: string | null;
  readonly canceladoEm: string | null;
  readonly encerradoEm: string | null;
  readonly atualizadoEm: string;
}

export interface AbrirPedidoInput {
  readonly nomeFornecedor: string;
  readonly itens: readonly { readonly obraId: string; readonly quantidade: number; readonly precoUnitarioCentavos: number }[];
}

export interface ResultadoDoRecebimento {
  readonly pedido: Pedido;
  readonly recebimento: Recebimento;
  readonly evento: ExemplaresRecebidos;
}

// Estados em que o pedido aceita a conferência do recebimento; `recebido` entra porque lá nada falta e a
// invariante do saldo é quem recusa o exemplar a mais (RN-11).
const SITUACOES_QUE_RECEBEM: readonly SituacaoDoPedido[] = ["enviado", "recebido-em-parte", "recebido"];

export class Pedido {
  readonly #props: PedidoProps;

  private constructor(props: PedidoProps) {
    this.#props = props;
  }

  static abrir(input: AbrirPedidoInput, nowIso: string): Pedido {
    const nomeFornecedor = NomeDoFornecedor.de(input.nomeFornecedor);
    if (input.itens.length === 0) {
      throw new ProblemError("validation-error", {
        detail: "O pedido precisa de ao menos um item.",
        errors: [{ field: "itens", message: "informe ao menos um item" }],
      });
    }
    const pedido = new Pedido({
      id: newUuidV7(),
      nomeFornecedor,
      situacao: "aberto",
      versao: 1,
      itens: input.itens.map((item, index) => ItemDoPedido.abrir(item, index)),
      recebimentos: [],
      criadoEm: nowIso,
      enviadoEm: null,
      canceladoEm: null,
      encerradoEm: null,
      atualizadoEm: nowIso,
    });
    try {
      void pedido.total;
    } catch {
      throw new ProblemError("validation-error", {
        detail: "O total do pedido passa do limite de dinheiro.",
        errors: [{ field: "itens", message: "total do pedido passa do limite de dinheiro" }],
      });
    }
    return pedido;
  }

  static reconstituir(props: PedidoProps): Pedido {
    return new Pedido(props);
  }

  get props(): PedidoProps {
    return this.#props;
  }

  /** Total do pedido (o encomendado, não o recebido): soma dos totais dos itens. */
  get total(): Dinheiro {
    return this.#props.itens.reduce((soma, item) => soma.somar(item.total), Dinheiro.zero());
  }

  /** `aberto` -> `enviado`. */
  enviar(versaoEsperada: number, nowIso: string): Pedido {
    this.#garantirVersao(versaoEsperada);
    this.#garantirSituacao(["aberto"], "não pode ser enviado ao fornecedor");
    return this.#proximo({ situacao: "enviado", enviadoEm: nowIso }, nowIso);
  }

  /** `aberto` ou `enviado` -> `cancelado`: só antes do primeiro recebimento. */
  cancelar(versaoEsperada: number, nowIso: string): Pedido {
    this.#garantirVersao(versaoEsperada);
    this.#garantirSituacao(["aberto", "enviado"], "não pode ser cancelado");
    return this.#proximo({ situacao: "cancelado", canceladoEm: nowIso }, nowIso);
  }

  /** `recebido-em-parte` -> `encerrado`: o que já chegou fica como está e o saldo passa a ser não entregue (RN-14). */
  encerrar(versaoEsperada: number, nowIso: string): Pedido {
    this.#garantirVersao(versaoEsperada);
    this.#garantirSituacao(["recebido-em-parte"], "não pode ser encerrado");
    return this.#proximo({ situacao: "encerrado", encerradoEm: nowIso }, nowIso);
  }

  /**
   * Recebe exemplares (RN-11): o lote é tudo ou nada, e se algum item passar do encomendado o recebimento
   * inteiro é recusado. Devolve o pedido novo, o `Recebimento` e o evento `ExemplaresRecebidos` (RN-12).
   */
  receber(versaoEsperada: number, linhas: readonly LinhaDoRecebimento[], nowIso: string): ResultadoDoRecebimento {
    garantirLinhasValidas(linhas);
    this.#garantirVersao(versaoEsperada);
    this.#garantirSituacao(SITUACOES_QUE_RECEBEM, "não recebe exemplares");

    const contagemPorItem = new Map<string, number>();
    for (const linha of linhas) {
      if (!this.#props.itens.some((item) => item.props.id === linha.itemId)) {
        throw new ProblemError("not-found", { detail: `O item ${linha.itemId} não pertence a este pedido.` });
      }
      contagemPorItem.set(linha.itemId, (contagemPorItem.get(linha.itemId) ?? 0) + 1);
    }
    for (const item of this.#props.itens) {
      const quantos = contagemPorItem.get(item.props.id) ?? 0;
      if (quantos > item.saldo) {
        throw new ProblemError("recebimento-excede-pedido", {
          detail: `O recebimento passa do encomendado: faltam ${item.saldo} exemplar(es) do item ${item.props.id}, mas vieram ${quantos}.`,
        });
      }
    }

    const itens = this.#props.itens.map((item) => item.comRecebidos(contagemPorItem.get(item.props.id) ?? 0));
    const recebimento: Recebimento = {
      id: newUuidV7(),
      recebidoEm: nowIso,
      exemplares: linhas.map((linha) => ({
        itemId: linha.itemId,
        obraId: this.#itemPorId(linha.itemId).props.obraId,
        codigoDeBarras: linha.codigoDeBarras,
      })),
    };
    const evento: ExemplaresRecebidos = {
      type: "ExemplaresRecebidos",
      eventoId: newUuidV7(),
      ocorridoEm: nowIso,
      pedidoId: this.#props.id,
      recebimentoId: recebimento.id,
      exemplares: recebimento.exemplares.map((exemplar) => ({ obraId: exemplar.obraId, codigoDeBarras: exemplar.codigoDeBarras.valor })),
    };
    const situacao: SituacaoDoPedido = itens.every((item) => item.saldo === 0) ? "recebido" : "recebido-em-parte";
    const pedido = this.#proximo({ situacao, itens, recebimentos: [...this.#props.recebimentos, recebimento] }, nowIso);
    return { pedido, recebimento, evento };
  }

  #itemPorId(itemId: string): ItemDoPedido {
    return this.#props.itens.find((item) => item.props.id === itemId)!;
  }

  #proximo(mudancas: Partial<PedidoProps>, nowIso: string): Pedido {
    return new Pedido({
      ...this.#props,
      ...mudancas,
      versao: this.#props.versao + 1,
      atualizadoEm: nowIso,
    });
  }

  #garantirVersao(versaoEsperada: number): void {
    if (this.#props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "O pedido foi alterado por outra operação; recarregue antes de continuar.",
        currentVersion: this.#props.versao,
      });
    }
  }

  #garantirSituacao(permitidas: readonly SituacaoDoPedido[], recusa: string): void {
    if (!permitidas.includes(this.#props.situacao)) {
      throw new ProblemError("situacao-do-pedido-invalida", {
        detail: `O pedido está em estado '${this.#props.situacao}' e ${recusa}.`,
      });
    }
  }
}

function itemInvalido(field: string, message: string): ProblemError {
  return new ProblemError("validation-error", { detail: "Item do pedido inválido.", errors: [{ field, message }] });
}

/** A confirmação traz ao menos um exemplar e nenhum código repetido (o código identifica o exemplar, ADR-0006). */
function garantirLinhasValidas(linhas: readonly LinhaDoRecebimento[]): void {
  if (linhas.length === 0) {
    throw new ProblemError("validation-error", {
      detail: "A confirmação de recebimento precisa de ao menos um exemplar.",
      errors: [{ field: "exemplares", message: "informe ao menos um exemplar" }],
    });
  }
  const vistos = new Set<string>();
  linhas.forEach((linha, index) => {
    if (vistos.has(linha.codigoDeBarras.valor)) {
      throw new ProblemError("validation-error", {
        detail: `O código ${linha.codigoDeBarras.valor} foi lido duas vezes na mesma confirmação.`,
        errors: [{ field: `exemplares.${index}.codigoDeBarras`, message: "código de barras repetido na mesma confirmação" }],
      });
    }
    vistos.add(linha.codigoDeBarras.valor);
  });
}
