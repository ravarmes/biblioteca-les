// Tela "Aquisições" (spec 006 [7.3], [8.4]): a bibliotecária abre, envia, cancela, recebe e encerra pedidos de compra.
// O preço é digitado em reais e enviado em centavos; o recebimento lê um código de barras por vez.
import type { PurchaseItemDto, PurchaseOrderDto, PurchaseOrderStatus } from "@biblioteca/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiProblemError } from "../api/http.ts";
import {
  useCancelPurchaseOrderMutation,
  useClosePurchaseOrderMutation,
  useListPurchaseOrders,
  useOpenPurchaseOrderMutation,
  useReceiveCopiesMutation,
  useSearchWorks,
  useSendPurchaseOrderMutation,
} from "../api/queries.ts";
import {
  Card,
  formatBrlFromCents,
  formatDateTimePtBr,
  parseBrlToCents,
  ProblemAlert,
  StatusBadge,
} from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";

const ORDER_STATUSES: readonly PurchaseOrderStatus[] = [
  "open",
  "sent",
  "partially-received",
  "received",
  "cancelled",
  "closed",
];

const INPUT_CLASS = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const PRIMARY_BUTTON = "rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60";
const SECONDARY_BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60";

interface DraftItem {
  readonly workId: string;
  readonly workTitle: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
}

interface ReadCopy {
  readonly itemId: string;
  readonly barcode: string;
}

/** Formulário de abertura: itens montados em memória até a bibliotecária abrir o pedido. */
function OpenOrderCard({ onOpened }: { onOpened: (supplier: string) => void }) {
  const { t } = useTranslation();
  const works = useSearchWorks({ limit: 100 });
  const openOrder = useOpenPurchaseOrderMutation();

  const [supplier, setSupplier] = useState("");
  const [workId, setWorkId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [itemError, setItemError] = useState<string | null>(null);

  const draftTotal = draft.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);

  function handleAddItem() {
    const work = works.data?.items.find((candidate) => candidate.id === workId);
    const parsedQuantity = Number(quantity);
    const unitPriceCents = parseBrlToCents(price);
    if (!work) return setItemError(t("acquisitions.open.errors.work"));
    if (!Number.isInteger(parsedQuantity) || parsedQuantity < 1) return setItemError(t("acquisitions.open.errors.quantity"));
    if (unitPriceCents === null || unitPriceCents < 1) return setItemError(t("acquisitions.open.errors.price"));

    setItemError(null);
    setDraft([...draft, { workId: work.id, workTitle: work.title, quantity: parsedQuantity, unitPriceCents }]);
    setWorkId("");
    setQuantity("1");
    setPrice("");
  }

  function handleOpen(e: React.FormEvent) {
    e.preventDefault();
    openOrder.mutate(
      {
        supplierName: supplier,
        items: draft.map(({ workId: id, quantity: qty, unitPriceCents }) => ({ workId: id, quantity: qty, unitPriceCents })),
      },
      {
        onSuccess: (created) => {
          setSupplier("");
          setDraft([]);
          onOpened(created.supplierName);
        },
      },
    );
  }

  return (
    <Card title={t("acquisitions.open.title")} subtitle={t("acquisitions.open.subtitle")}>
      <ProblemAlert error={openOrder.error} onDismiss={() => openOrder.reset()} />
      <form onSubmit={handleOpen} className="space-y-4">
        <div>
          <label htmlFor="order-supplier" className="block text-xs font-semibold text-slate-700">
            {t("acquisitions.open.supplier")}
          </label>
          <input
            id="order-supplier"
            type="text"
            required
            maxLength={200}
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
          <div>
            <label htmlFor="item-work" className="block text-xs font-semibold text-slate-700">
              {t("acquisitions.open.work")}
            </label>
            <select id="item-work" value={workId} onChange={(e) => setWorkId(e.target.value)} className={`${INPUT_CLASS} bg-white`}>
              <option value="">{t("acquisitions.open.selectWork")}</option>
              {works.data?.items.map((work) => (
                <option key={work.id} value={work.id}>
                  {work.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="item-quantity" className="block text-xs font-semibold text-slate-700">
              {t("acquisitions.open.quantity")}
            </label>
            <input
              id="item-quantity"
              type="number"
              min={1}
              step={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="item-price" className="block text-xs font-semibold text-slate-700">
              {t("acquisitions.open.unitPrice")}
            </label>
            <input
              id="item-price"
              type="text"
              inputMode="decimal"
              placeholder={t("acquisitions.open.unitPriceHint")}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <button type="button" onClick={handleAddItem} className={SECONDARY_BUTTON}>
            {t("acquisitions.open.addItem")}
          </button>
        </div>
        {itemError ? (
          <p role="alert" className="text-sm text-rose-800">
            {itemError}
          </p>
        ) : null}

        {draft.length > 0 ? (
          <div>
            <ul aria-label={t("acquisitions.open.draftItems")} className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
              {draft.map((item, index) => (
                <li key={`${item.workId}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {t("acquisitions.open.draftItem", {
                      title: item.workTitle,
                      quantity: item.quantity,
                      price: formatBrlFromCents(item.unitPriceCents),
                    })}
                  </span>
                  <button
                    type="button"
                    aria-label={t("acquisitions.open.removeItem", { title: item.workTitle })}
                    onClick={() => setDraft(draft.filter((_, position) => position !== index))}
                    className="text-xs font-medium text-rose-800 hover:underline"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {t("acquisitions.open.draftTotal", { total: formatBrlFromCents(draftTotal) })}
            </p>
          </div>
        ) : null}

        <button type="submit" disabled={openOrder.isPending || draft.length === 0} className={PRIMARY_BUTTON}>
          {openOrder.isPending ? t("acquisitions.open.submitting") : t("acquisitions.open.submit")}
        </button>
      </form>
    </Card>
  );
}

/** Leitura dos códigos de barras de um recebimento: um código por vez, com a contagem do que falta por item. */
function ReceivePanel({
  order,
  isPending,
  onConfirm,
  onClose,
}: {
  order: PurchaseOrderDto;
  isPending: boolean;
  onConfirm: (copies: ReadCopy[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const pendingItems = order.items.filter((item) => item.remainingQuantity > 0);
  const [itemId, setItemId] = useState(pendingItems[0]?.id ?? "");
  const [barcode, setBarcode] = useState("");
  const [copies, setCopies] = useState<ReadCopy[]>([]);

  const missing = (item: PurchaseItemDto) =>
    Math.max(item.remainingQuantity - copies.filter((copy) => copy.itemId === item.id).length, 0);

  function handleRead(e: React.FormEvent) {
    e.preventDefault();
    const code = barcode.trim().toUpperCase();
    if (!code || !itemId) return;
    setCopies([...copies, { itemId, barcode: code }]);
    setBarcode("");
  }

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-teal-200 bg-teal-50/60 p-4">
      <h4 className="text-sm font-semibold text-teal-950">{t("acquisitions.reader.title")}</h4>
      <ul className="space-y-0.5 text-sm text-slate-800">
        {order.items.map((item) => (
          <li key={item.id}>{t("acquisitions.reader.missing", { title: item.workTitle, count: missing(item) })}</li>
        ))}
      </ul>

      <form onSubmit={handleRead} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <div>
          <label htmlFor={`reader-item-${order.id}`} className="block text-xs font-semibold text-slate-700">
            {t("acquisitions.reader.item")}
          </label>
          <select
            id={`reader-item-${order.id}`}
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className={`${INPUT_CLASS} bg-white`}
          >
            {pendingItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.workTitle}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`reader-barcode-${order.id}`} className="block text-xs font-semibold text-slate-700">
            {t("acquisitions.reader.barcode")}
          </label>
          <input
            id={`reader-barcode-${order.id}`}
            type="text"
            autoFocus
            autoComplete="off"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            className={`${INPUT_CLASS} font-mono`}
          />
        </div>
        <button type="submit" className={SECONDARY_BUTTON}>
          {t("acquisitions.reader.read")}
        </button>
      </form>

      {copies.length > 0 ? (
        <ul aria-label={t("acquisitions.reader.readList")} className="flex flex-wrap gap-2">
          {copies.map((copy, index) => (
            <li key={`${copy.barcode}-${index}`} className="flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs">
              <span className="font-mono font-semibold">{copy.barcode}</span>
              <button
                type="button"
                aria-label={t("acquisitions.reader.remove", { barcode: copy.barcode })}
                onClick={() => setCopies(copies.filter((_, position) => position !== index))}
                className="text-rose-800"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex gap-2">
        <button
          type="button"
          disabled={isPending || copies.length === 0}
          onClick={() => onConfirm(copies)}
          className={PRIMARY_BUTTON}
        >
          {isPending ? t("acquisitions.reader.confirming") : t("acquisitions.reader.confirm")}
        </button>
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
          {t("acquisitions.reader.close")}
        </button>
      </div>
    </div>
  );
}

function ItemsTable({ order }: { order: PurchaseOrderDto }) {
  const { t } = useTranslation();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-600 uppercase">
          <tr>
            <th className="py-2 pr-3">{t("acquisitions.orders.columns.work")}</th>
            <th className="py-2 pr-3">{t("acquisitions.orders.columns.quantity")}</th>
            <th className="py-2 pr-3">{t("acquisitions.orders.columns.received")}</th>
            <th className="py-2 pr-3">{t("acquisitions.orders.columns.balance")}</th>
            <th className="py-2 pr-3">{t("acquisitions.orders.columns.price")}</th>
            <th className="py-2">{t("acquisitions.orders.columns.total")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {order.items.map((item) => (
            <tr key={item.id}>
              <td className="py-2 pr-3 text-slate-900">{item.workTitle}</td>
              <td className="py-2 pr-3">{item.quantity}</td>
              <td className="py-2 pr-3">{item.receivedQuantity}</td>
              <td className="py-2 pr-3">
                {item.remainingQuantity === 0
                  ? "—"
                  : order.status === "closed"
                    ? t("acquisitions.orders.notDelivered", { count: item.remainingQuantity })
                    : t("acquisitions.orders.remaining", { count: item.remainingQuantity })}
              </td>
              <td className="py-2 pr-3">{formatBrlFromCents(item.unitPriceCents)}</td>
              <td className="py-2">{formatBrlFromCents(item.totalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A ação em andamento é deste pedido? O rótulo "Enviando…", "Encerrando…" ou "Cancelando…" só vale para ele. */
function isActingOn(
  mutation: { readonly isPending: boolean; readonly variables: { readonly orderId: string } | undefined },
  order: PurchaseOrderDto,
): boolean {
  return mutation.isPending && mutation.variables?.orderId === order.id;
}

export function AcquisitionsPage() {
  const { t } = useTranslation();
  const [statusFilter, setStatusFilter] = useState<PurchaseOrderStatus | "">("");
  const orders = useListPurchaseOrders({ status: statusFilter || undefined, limit: 20 });
  const orderList = orders.data?.pages.flatMap((page) => page.items) ?? [];

  const send = useSendPurchaseOrderMutation();
  const cancel = useCancelPurchaseOrderMutation();
  const close = useClosePurchaseOrderMutation();
  const receive = useReceiveCopiesMutation();

  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const actionError = send.error ?? cancel.error ?? close.error ?? receive.error;
  const busy = send.isPending || cancel.isPending || close.isPending || receive.isPending;

  function resetActions() {
    send.reset();
    cancel.reset();
    close.reset();
    receive.reset();
    setBanner(null);
  }

  function handleConfirmReceipt(order: PurchaseOrderDto, copies: ReadCopy[]) {
    resetActions();
    receive.mutate(
      { orderId: order.id, version: order.version, copies },
      {
        onSuccess: (result) => {
          setReceivingOrderId(null);
          setBanner(t("acquisitions.reader.received", { count: result.receipt.copies.length, supplier: order.supplierName }));
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-slate-900">{t("acquisitions.title")}</h2>

      <OpenOrderCard
        onOpened={(supplier) => {
          resetActions();
          setBanner(t("acquisitions.open.opened", { supplier }));
        }}
      />

      <Card title={t("acquisitions.orders.title")} subtitle={t("acquisitions.orders.subtitle")}>
        <div className="mb-4">
          <label htmlFor="order-status-filter" className="block text-xs font-semibold text-slate-700">
            {t("acquisitions.orders.filter")}
          </label>
          <select
            id="order-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as PurchaseOrderStatus | "");
            }}
            className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">{t("acquisitions.orders.allStatuses")}</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`purchaseOrderStatus.${status}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="mb-4 space-y-2">
          <ProblemAlert error={orders.error} />
          <VersionConflictBanner
            error={actionError}
            isReloading={orders.isFetching}
            onReloadCurrent={() => {
              void orders.refetch();
              resetActions();
            }}
          />
          {!(actionError instanceof ApiProblemError && actionError.isVersionConflict) ? (
            <ProblemAlert error={actionError} onDismiss={resetActions} />
          ) : null}
          {banner ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{banner}</div>
          ) : null}
        </div>

        {orders.data && orderList.length === 0 ? (
          <p className="text-sm text-slate-600">{t("acquisitions.orders.empty")}</p>
        ) : null}

        <div className="space-y-4">
          {orderList.map((order) => (
            <article
              key={order.id}
              aria-label={t("acquisitions.orders.article", { supplier: order.supplierName })}
              className="rounded-xl border border-slate-200 p-4"
            >
              <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{order.supplierName}</h3>
                  <p className="text-xs text-slate-600">
                    {t("acquisitions.orders.summary", {
                      total: formatBrlFromCents(order.totalCents),
                      version: order.version,
                      createdAt: formatDateTimePtBr(order.createdAt),
                    })}
                  </p>
                </div>
                <StatusBadge status={order.status} label={t(`purchaseOrderStatus.${order.status}`)} />
              </header>

              <ItemsTable order={order} />

              {order.receipts.length > 0 ? (
                <div className="mt-3">
                  <h4 className="text-xs font-semibold text-slate-700 uppercase">{t("acquisitions.orders.receipts")}</h4>
                  <ul className="mt-1 space-y-0.5 text-xs text-slate-700">
                    {order.receipts.map((receipt) => (
                      <li key={receipt.id}>
                        {t("acquisitions.orders.receiptLine", {
                          receivedAt: formatDateTimePtBr(receipt.receivedAt),
                          barcodes: receipt.copies.map((copy) => copy.barcode).join(", "),
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                {order.status === "open" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      resetActions();
                      send.mutate({ orderId: order.id, version: order.version });
                    }}
                    className={PRIMARY_BUTTON}
                  >
                    {isActingOn(send, order) ? t("acquisitions.actions.sending") : t("acquisitions.actions.send")}
                  </button>
                ) : null}
                {order.status === "sent" || order.status === "partially-received" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      resetActions();
                      setReceivingOrderId(order.id);
                    }}
                    className={PRIMARY_BUTTON}
                  >
                    {t("acquisitions.actions.receive")}
                  </button>
                ) : null}
                {order.status === "partially-received" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      resetActions();
                      close.mutate({ orderId: order.id, version: order.version });
                    }}
                    className={SECONDARY_BUTTON}
                  >
                    {isActingOn(close, order) ? t("acquisitions.actions.closing") : t("acquisitions.actions.close")}
                  </button>
                ) : null}
                {order.status === "open" || order.status === "sent" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      resetActions();
                      cancel.mutate({ orderId: order.id, version: order.version });
                    }}
                    className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                  >
                    {isActingOn(cancel, order) ? t("acquisitions.actions.cancelling") : t("acquisitions.actions.cancel")}
                  </button>
                ) : null}
              </div>

              {receivingOrderId === order.id ? (
                <ReceivePanel
                  order={order}
                  isPending={isActingOn(receive, order)}
                  onConfirm={(copies) => handleConfirmReceipt(order, copies)}
                  onClose={() => setReceivingOrderId(null)}
                />
              ) : null}
            </article>
          ))}
        </div>

        {orders.hasNextPage ? (
          <div className="mt-4">
            <button
              type="button"
              disabled={orders.isFetchingNextPage}
              onClick={() => void orders.fetchNextPage()}
              className={SECONDARY_BUTTON}
            >
              {t("acquisitions.orders.more")}
            </button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
