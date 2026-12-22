// Agregado Pedido de Compra (PurchaseOrder) com seus itens (PurchaseItem) e recebimentos (Receipt) — spec 006.
// A raiz guarda as invariantes (RN-09 a RN-14): a máquina de estados do pedido e "nunca recebe mais do que
// encomendou". Cada operação devolve um agregado novo (o lido não muda) e confere, nesta ordem, a `version`
// (ADR-0021), o estado, o item e o saldo, para o erro de cada falha ser sempre o mesmo.
import { newUuidV7, ProblemError } from "@biblioteca/core";
import { Money } from "./dinheiro.ts";
import type { CopiesReceived } from "./eventos.ts";
import { type Barcode, SupplierName } from "./objetos-de-valor.ts";

export const PURCHASE_ORDER_STATUSES = [
  "open",
  "sent",
  "partially-received",
  "received",
  "cancelled",
  "closed",
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

/** Teto de quantidade e de preço unitário: o maior `integer` do PostgreSQL, que é como as colunas guardam os dois. */
export const INTEGER_CEILING = 2_147_483_647;

export interface PurchaseItemProps {
  readonly id: string;
  readonly workId: string;
  readonly quantity: number;
  readonly unitPrice: Money;
  readonly receivedQuantity: number;
}

/** Item do pedido: uma obra do Acervo (só o `workId`), a quantidade encomendada e o preço unitário. */
export class PurchaseItem {
  readonly props: PurchaseItemProps;

  private constructor(props: PurchaseItemProps) {
    this.props = props;
  }

  /**
   * `index` é a posição do item no pedido, para apontar o campo (`items.0.quantity`) na recusa. Quantidade e
   * preço têm teto (`INTEGER_CEILING`) e o total do item é calculado já aqui: um pedido que não consegue
   * somar seus totais é recusado na abertura, em vez de ser gravado e ficar ilegível.
   */
  static open(input: { workId: string; quantity: number; unitPriceCents: number }, index: number): PurchaseItem {
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) {
      throw invalidItem(`items.${index}.quantity`, "quantidade deve ser um inteiro >= 1");
    }
    if (input.quantity > INTEGER_CEILING) {
      throw invalidItem(`items.${index}.quantity`, `quantidade deve ser no máximo ${INTEGER_CEILING}`);
    }
    if (!Number.isSafeInteger(input.unitPriceCents) || input.unitPriceCents < 1) {
      throw invalidItem(`items.${index}.unitPriceCents`, "preço unitário deve ser um inteiro de centavos >= 1");
    }
    if (input.unitPriceCents > INTEGER_CEILING) {
      throw invalidItem(`items.${index}.unitPriceCents`, `preço unitário deve ser no máximo ${INTEGER_CEILING} centavos`);
    }
    const item = new PurchaseItem({
      id: newUuidV7(),
      workId: input.workId,
      quantity: input.quantity,
      unitPrice: Money.ofCents(input.unitPriceCents),
      receivedQuantity: 0,
    });
    try {
      void item.total;
    } catch {
      throw invalidItem(`items.${index}.unitPriceCents`, "total do item (quantidade x preço) passa do limite de dinheiro");
    }
    return item;
  }

  static reconstitute(props: PurchaseItemProps): PurchaseItem {
    return new PurchaseItem(props);
  }

  /** O que ainda falta chegar; num pedido `closed`, é o saldo não entregue (RN-14). */
  get remaining(): number {
    return this.props.quantity - this.props.receivedQuantity;
  }

  /** Total do item: `quantity * unitPrice`. */
  get total(): Money {
    return this.props.unitPrice.times(this.props.quantity);
  }

  withReceived(count: number): PurchaseItem {
    return new PurchaseItem({ ...this.props, receivedQuantity: this.props.receivedQuantity + count });
  }
}

/** Um exemplar lido no balcão, já ligado ao item e à obra do pedido. */
export interface ReceivedCopy {
  readonly itemId: string;
  readonly workId: string;
  readonly barcode: Barcode;
}

/** Uma confirmação de recebimento: tudo ou nada, só acréscimo (nunca se edita nem se apaga). */
export interface Receipt {
  readonly id: string;
  readonly receivedAt: string;
  readonly copies: readonly ReceivedCopy[];
}

/** O que a bibliotecária lê: o item de cada exemplar que chegou e o código de barras dele. */
export interface ReceiptLine {
  readonly itemId: string;
  readonly barcode: Barcode;
}

export interface PurchaseOrderProps {
  readonly id: string;
  readonly supplierName: SupplierName;
  readonly status: PurchaseOrderStatus;
  readonly version: number;
  readonly items: readonly PurchaseItem[];
  readonly receipts: readonly Receipt[];
  readonly createdAt: string;
  readonly sentAt: string | null;
  readonly cancelledAt: string | null;
  readonly closedAt: string | null;
  readonly updatedAt: string;
}

export interface OpenPurchaseOrderInput {
  readonly supplierName: string;
  readonly items: readonly { readonly workId: string; readonly quantity: number; readonly unitPriceCents: number }[];
}

export interface ReceiveResult {
  readonly order: PurchaseOrder;
  readonly receipt: Receipt;
  readonly event: CopiesReceived;
}

// Estados em que o pedido aceita a conferência do recebimento; `received` entra porque lá nada falta e a
// invariante do saldo é quem recusa o exemplar a mais (RN-11).
const RECEIVING_STATUSES: readonly PurchaseOrderStatus[] = ["sent", "partially-received", "received"];

export class PurchaseOrder {
  readonly #props: PurchaseOrderProps;

  private constructor(props: PurchaseOrderProps) {
    this.#props = props;
  }

  static open(input: OpenPurchaseOrderInput, nowIso: string): PurchaseOrder {
    const supplierName = SupplierName.of(input.supplierName);
    if (input.items.length === 0) {
      throw new ProblemError("validation-error", {
        detail: "O pedido precisa de ao menos um item.",
        errors: [{ field: "items", message: "informe ao menos um item" }],
      });
    }
    const order = new PurchaseOrder({
      id: newUuidV7(),
      supplierName,
      status: "open",
      version: 1,
      items: input.items.map((item, index) => PurchaseItem.open(item, index)),
      receipts: [],
      createdAt: nowIso,
      sentAt: null,
      cancelledAt: null,
      closedAt: null,
      updatedAt: nowIso,
    });
    try {
      void order.total;
    } catch {
      throw new ProblemError("validation-error", {
        detail: "O total do pedido passa do limite de dinheiro.",
        errors: [{ field: "items", message: "total do pedido passa do limite de dinheiro" }],
      });
    }
    return order;
  }

  static reconstitute(props: PurchaseOrderProps): PurchaseOrder {
    return new PurchaseOrder(props);
  }

  get props(): PurchaseOrderProps {
    return this.#props;
  }

  /** Total do pedido (o encomendado, não o recebido): soma dos totais dos itens. */
  get total(): Money {
    return this.#props.items.reduce((sum, item) => sum.plus(item.total), Money.zero());
  }

  /** `open` -> `sent`. */
  send(expectedVersion: number, nowIso: string): PurchaseOrder {
    this.#ensureVersion(expectedVersion);
    this.#ensureStatus(["open"], "não pode ser enviado ao fornecedor");
    return this.#next({ status: "sent", sentAt: nowIso }, nowIso);
  }

  /** `open` ou `sent` -> `cancelled`: só antes do primeiro recebimento. */
  cancel(expectedVersion: number, nowIso: string): PurchaseOrder {
    this.#ensureVersion(expectedVersion);
    this.#ensureStatus(["open", "sent"], "não pode ser cancelado");
    return this.#next({ status: "cancelled", cancelledAt: nowIso }, nowIso);
  }

  /** `partially-received` -> `closed`: o que já chegou fica como está e o saldo passa a ser não entregue (RN-14). */
  close(expectedVersion: number, nowIso: string): PurchaseOrder {
    this.#ensureVersion(expectedVersion);
    this.#ensureStatus(["partially-received"], "não pode ser encerrado");
    return this.#next({ status: "closed", closedAt: nowIso }, nowIso);
  }

  /**
   * Recebe exemplares (RN-11): o lote é tudo ou nada, e se algum item passar do encomendado o recebimento
   * inteiro é recusado. Devolve o pedido novo, o `Receipt` e o evento `CopiesReceived` (RN-12).
   */
  receive(expectedVersion: number, lines: readonly ReceiptLine[], nowIso: string): ReceiveResult {
    ensureLinesAreValid(lines);
    this.#ensureVersion(expectedVersion);
    this.#ensureStatus(RECEIVING_STATUSES, "não recebe exemplares");

    const countByItem = new Map<string, number>();
    for (const line of lines) {
      if (!this.#props.items.some((item) => item.props.id === line.itemId)) {
        throw new ProblemError("not-found", { detail: `O item ${line.itemId} não pertence a este pedido.` });
      }
      countByItem.set(line.itemId, (countByItem.get(line.itemId) ?? 0) + 1);
    }
    for (const item of this.#props.items) {
      const count = countByItem.get(item.props.id) ?? 0;
      if (count > item.remaining) {
        throw new ProblemError("receipt-exceeds-order", {
          detail: `O recebimento passa do encomendado: faltam ${item.remaining} exemplar(es) do item ${item.props.id}, mas vieram ${count}.`,
        });
      }
    }

    const items = this.#props.items.map((item) => item.withReceived(countByItem.get(item.props.id) ?? 0));
    const receipt: Receipt = {
      id: newUuidV7(),
      receivedAt: nowIso,
      copies: lines.map((line) => ({
        itemId: line.itemId,
        workId: this.#itemOf(line.itemId).props.workId,
        barcode: line.barcode,
      })),
    };
    const event: CopiesReceived = {
      type: "CopiesReceived",
      eventId: newUuidV7(),
      occurredAt: nowIso,
      purchaseOrderId: this.#props.id,
      receiptId: receipt.id,
      copies: receipt.copies.map((copy) => ({ workId: copy.workId, barcode: copy.barcode.value })),
    };
    const status: PurchaseOrderStatus = items.every((item) => item.remaining === 0) ? "received" : "partially-received";
    const order = this.#next({ status, items, receipts: [...this.#props.receipts, receipt] }, nowIso);
    return { order, receipt, event };
  }

  #itemOf(itemId: string): PurchaseItem {
    return this.#props.items.find((item) => item.props.id === itemId)!;
  }

  #next(changes: Partial<PurchaseOrderProps>, nowIso: string): PurchaseOrder {
    return new PurchaseOrder({
      ...this.#props,
      ...changes,
      version: this.#props.version + 1,
      updatedAt: nowIso,
    });
  }

  #ensureVersion(expectedVersion: number): void {
    if (this.#props.version !== expectedVersion) {
      throw new ProblemError("version-conflict", {
        detail: "O pedido foi alterado por outra operação; recarregue antes de continuar.",
        currentVersion: this.#props.version,
      });
    }
  }

  #ensureStatus(allowed: readonly PurchaseOrderStatus[], refusal: string): void {
    if (!allowed.includes(this.#props.status)) {
      throw new ProblemError("invalid-order-state", {
        detail: `O pedido está em estado '${this.#props.status}' e ${refusal}.`,
      });
    }
  }
}

function invalidItem(field: string, message: string): ProblemError {
  return new ProblemError("validation-error", { detail: "Item do pedido inválido.", errors: [{ field, message }] });
}

/** A confirmação traz ao menos um exemplar e nenhum código repetido (o código identifica o exemplar, ADR-0006). */
function ensureLinesAreValid(lines: readonly ReceiptLine[]): void {
  if (lines.length === 0) {
    throw new ProblemError("validation-error", {
      detail: "A confirmação de recebimento precisa de ao menos um exemplar.",
      errors: [{ field: "copies", message: "informe ao menos um exemplar" }],
    });
  }
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    if (seen.has(line.barcode.value)) {
      throw new ProblemError("validation-error", {
        detail: `O código ${line.barcode.value} foi lido duas vezes na mesma confirmação.`,
        errors: [{ field: `copies.${index}.barcode`, message: "código de barras repetido na mesma confirmação" }],
      });
    }
    seen.add(line.barcode.value);
  });
}
