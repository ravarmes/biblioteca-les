// Tela "Aquisições" (spec 006 [7.3], [8.4]): a bibliotecária abre, envia, cancela, recebe e encerra pedidos de compra.
// O preço é digitado em reais e enviado em centavos; o recebimento lê um código de barras por vez.
import type { ItemDoPedidoDto, PedidoDto, SituacaoDoPedido } from "@biblioteca/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiProblemError } from "../api/http.ts";
import {
  useIncluirPedidoMutation,
  useBuscarObras,
  useCancelarPedidoMutation,
  useEncerrarPedidoMutation,
  useEnviarPedidoMutation,
  useListarPedidos,
  useReceberExemplaresMutation,
} from "../api/queries.ts";
import {
  Card,
  converterReaisEmCentavos,
  formatarCentavosEmReais,
  formatDateTimePtBr,
  ProblemAlert,
  SituacaoBadge,
} from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";

const SITUACOES_DO_PEDIDO: readonly SituacaoDoPedido[] = [
  "aberto",
  "enviado",
  "recebido-em-parte",
  "recebido",
  "cancelado",
  "encerrado",
];

const INPUT_CLASS = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const PRIMARY_BUTTON = "rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60";
const SECONDARY_BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60";

interface ItemDoRascunho {
  readonly obraId: string;
  readonly tituloObra: string;
  readonly quantidade: number;
  readonly precoUnitarioCentavos: number;
}

interface ExemplarLido {
  readonly itemId: string;
  readonly codigoDeBarras: string;
}

/** Formulário de abertura: itens montados em memória até a bibliotecária abrir o pedido. */
function IncluirPedidoCard({ aoIncluirPedido }: { aoIncluirPedido: (fornecedor: string) => void }) {
  const { t } = useTranslation();
  const obras = useBuscarObras({ limit: 100 });
  const incluirPedido = useIncluirPedidoMutation();

  const [fornecedor, setFornecedor] = useState("");
  const [obraId, setObraId] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [preco, setPreco] = useState("");
  const [rascunho, setRascunho] = useState<ItemDoRascunho[]>([]);
  const [erroDoItem, setErroDoItem] = useState<string | null>(null);

  const totalDoRascunho = rascunho.reduce((soma, item) => soma + item.quantidade * item.precoUnitarioCentavos, 0);

  function aoAdicionarItem() {
    const obra = obras.data?.items.find((candidato) => candidato.id === obraId);
    const quantidadeLida = Number(quantidade);
    const precoUnitarioCentavos = converterReaisEmCentavos(preco);
    if (!obra) return setErroDoItem(t("aquisicao.abrir.erros.obra"));
    if (!Number.isInteger(quantidadeLida) || quantidadeLida < 1) return setErroDoItem(t("aquisicao.abrir.erros.quantidade"));
    if (precoUnitarioCentavos === null || precoUnitarioCentavos < 1) return setErroDoItem(t("aquisicao.abrir.erros.preco"));

    setErroDoItem(null);
    setRascunho([...rascunho, { obraId: obra.id, tituloObra: obra.titulo, quantidade: quantidadeLida, precoUnitarioCentavos }]);
    setObraId("");
    setQuantidade("1");
    setPreco("");
  }

  function aoAbrir(e: React.FormEvent) {
    e.preventDefault();
    incluirPedido.mutate(
      {
        nomeFornecedor: fornecedor,
        itens: rascunho.map(({ obraId: id, quantidade: qtd, precoUnitarioCentavos }) => ({ obraId: id, quantidade: qtd, precoUnitarioCentavos })),
      },
      {
        onSuccess: (criado) => {
          setFornecedor("");
          setRascunho([]);
          aoIncluirPedido(criado.nomeFornecedor);
        },
      },
    );
  }

  return (
    <Card title={t("aquisicao.abrir.titulo")} subtitle={t("aquisicao.abrir.subtitulo")}>
      <ProblemAlert error={incluirPedido.error} onDismiss={() => incluirPedido.reset()} />
      <form onSubmit={aoAbrir} className="space-y-4">
        <div>
          <label htmlFor="fornecedor-do-pedido" className="block text-xs font-semibold text-slate-700">
            {t("aquisicao.abrir.fornecedor")}
          </label>
          <input
            id="fornecedor-do-pedido"
            type="text"
            required
            maxLength={200}
            value={fornecedor}
            onChange={(e) => setFornecedor(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
          <div>
            <label htmlFor="obra-do-item" className="block text-xs font-semibold text-slate-700">
              {t("aquisicao.abrir.obra")}
            </label>
            <select id="obra-do-item" value={obraId} onChange={(e) => setObraId(e.target.value)} className={`${INPUT_CLASS} bg-white`}>
              <option value="">{t("aquisicao.abrir.selecionarObra")}</option>
              {obras.data?.items.map((obra) => (
                <option key={obra.id} value={obra.id}>
                  {obra.titulo}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="quantidade-do-item" className="block text-xs font-semibold text-slate-700">
              {t("aquisicao.abrir.quantidade")}
            </label>
            <input
              id="quantidade-do-item"
              type="number"
              min={1}
              step={1}
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="preco-do-item" className="block text-xs font-semibold text-slate-700">
              {t("aquisicao.abrir.precoUnitario")}
            </label>
            <input
              id="preco-do-item"
              type="text"
              inputMode="decimal"
              placeholder={t("aquisicao.abrir.dicaDoPrecoUnitario")}
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <button type="button" onClick={aoAdicionarItem} className={SECONDARY_BUTTON}>
            {t("aquisicao.abrir.adicionarItem")}
          </button>
        </div>
        {erroDoItem ? (
          <p role="alert" className="text-sm text-rose-800">
            {erroDoItem}
          </p>
        ) : null}

        {rascunho.length > 0 ? (
          <div>
            <ul aria-label={t("aquisicao.abrir.itensDoRascunho")} className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
              {rascunho.map((item, index) => (
                <li key={`${item.obraId}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {t("aquisicao.abrir.itemDoRascunho", {
                      titulo: item.tituloObra,
                      quantidade: item.quantidade,
                      preco: formatarCentavosEmReais(item.precoUnitarioCentavos),
                    })}
                  </span>
                  <button
                    type="button"
                    aria-label={t("aquisicao.abrir.removerItem", { titulo: item.tituloObra })}
                    onClick={() => setRascunho(rascunho.filter((_, position) => position !== index))}
                    className="text-xs font-medium text-rose-800 hover:underline"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {t("aquisicao.abrir.totalDoRascunho", { total: formatarCentavosEmReais(totalDoRascunho) })}
            </p>
          </div>
        ) : null}

        <button type="submit" disabled={incluirPedido.isPending || rascunho.length === 0} className={PRIMARY_BUTTON}>
          {incluirPedido.isPending ? t("aquisicao.abrir.confirmando") : t("aquisicao.abrir.confirmar")}
        </button>
      </form>
    </Card>
  );
}

/** Leitura dos códigos de barras de um recebimento: um código por vez, com a contagem do que falta por item. */
function PainelDeRecebimento({
  pedido,
  isPending,
  aoConfirmar,
  aoFechar,
}: {
  pedido: PedidoDto;
  isPending: boolean;
  aoConfirmar: (exemplares: ExemplarLido[]) => void;
  aoFechar: () => void;
}) {
  const { t } = useTranslation();
  const itensPendentes = pedido.itens.filter((item) => item.saldo > 0);
  const [itemId, setItemId] = useState(itensPendentes[0]?.id ?? "");
  const [codigoDeBarras, setCodigoDeBarras] = useState("");
  const [exemplares, setExemplares] = useState<ExemplarLido[]>([]);

  const faltam = (item: ItemDoPedidoDto) =>
    Math.max(item.saldo - exemplares.filter((exemplar) => exemplar.itemId === item.id).length, 0);

  function aoLer(e: React.FormEvent) {
    e.preventDefault();
    const codigoLido = codigoDeBarras.trim().toUpperCase();
    if (!codigoLido || !itemId) return;
    setExemplares([...exemplares, { itemId, codigoDeBarras: codigoLido }]);
    setCodigoDeBarras("");
  }

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-teal-200 bg-teal-50/60 p-4">
      <h4 className="text-sm font-semibold text-teal-950">{t("aquisicao.leitor.titulo")}</h4>
      <ul className="space-y-0.5 text-sm text-slate-800">
        {pedido.itens.map((item) => (
          <li key={item.id}>{t("aquisicao.leitor.faltam", { titulo: item.tituloObra, count: faltam(item) })}</li>
        ))}
      </ul>

      <form onSubmit={aoLer} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <div>
          <label htmlFor={`item-do-leitor-${pedido.id}`} className="block text-xs font-semibold text-slate-700">
            {t("aquisicao.leitor.item")}
          </label>
          <select
            id={`item-do-leitor-${pedido.id}`}
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className={`${INPUT_CLASS} bg-white`}
          >
            {itensPendentes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.tituloObra}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`codigo-de-barras-do-leitor-${pedido.id}`} className="block text-xs font-semibold text-slate-700">
            {t("aquisicao.leitor.codigoDeBarras")}
          </label>
          <input
            id={`codigo-de-barras-do-leitor-${pedido.id}`}
            type="text"
            autoFocus
            autoComplete="off"
            value={codigoDeBarras}
            onChange={(e) => setCodigoDeBarras(e.target.value)}
            className={`${INPUT_CLASS} font-mono`}
          />
        </div>
        <button type="submit" className={SECONDARY_BUTTON}>
          {t("aquisicao.leitor.ler")}
        </button>
      </form>

      {exemplares.length > 0 ? (
        <ul aria-label={t("aquisicao.leitor.lidos")} className="flex flex-wrap gap-2">
          {exemplares.map((exemplar, index) => (
            <li key={`${exemplar.codigoDeBarras}-${index}`} className="flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs">
              <span className="font-mono font-semibold">{exemplar.codigoDeBarras}</span>
              <button
                type="button"
                aria-label={t("aquisicao.leitor.remover", { codigoDeBarras: exemplar.codigoDeBarras })}
                onClick={() => setExemplares(exemplares.filter((_, position) => position !== index))}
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
          disabled={isPending || exemplares.length === 0}
          onClick={() => aoConfirmar(exemplares)}
          className={PRIMARY_BUTTON}
        >
          {isPending ? t("aquisicao.leitor.confirmando") : t("aquisicao.leitor.confirmar")}
        </button>
        <button type="button" onClick={aoFechar} className={SECONDARY_BUTTON}>
          {t("aquisicao.leitor.fechar")}
        </button>
      </div>
    </div>
  );
}

function TabelaDeItens({ pedido }: { pedido: PedidoDto }) {
  const { t } = useTranslation();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-600 uppercase">
          <tr>
            <th className="py-2 pr-3">{t("aquisicao.pedidos.colunas.obra")}</th>
            <th className="py-2 pr-3">{t("aquisicao.pedidos.colunas.quantidade")}</th>
            <th className="py-2 pr-3">{t("aquisicao.pedidos.colunas.recebido")}</th>
            <th className="py-2 pr-3">{t("aquisicao.pedidos.colunas.saldo")}</th>
            <th className="py-2 pr-3">{t("aquisicao.pedidos.colunas.preco")}</th>
            <th className="py-2">{t("aquisicao.pedidos.colunas.total")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {pedido.itens.map((item) => (
            <tr key={item.id}>
              <td className="py-2 pr-3 text-slate-900">{item.tituloObra}</td>
              <td className="py-2 pr-3">{item.quantidade}</td>
              <td className="py-2 pr-3">{item.quantidadeRecebida}</td>
              <td className="py-2 pr-3">
                {item.saldo === 0
                  ? "—"
                  : pedido.situacao === "encerrado"
                    ? t("aquisicao.pedidos.naoEntregue", { count: item.saldo })
                    : t("aquisicao.pedidos.saldo", { count: item.saldo })}
              </td>
              <td className="py-2 pr-3">{formatarCentavosEmReais(item.precoUnitarioCentavos)}</td>
              <td className="py-2">{formatarCentavosEmReais(item.totalCentavos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A ação em andamento é deste pedido? O rótulo "Enviando…", "Encerrando…" ou "Cancelando…" só vale para ele. */
function estaAgindoSobre(
  mutation: { readonly isPending: boolean; readonly variables: { readonly pedidoId: string } | undefined },
  pedido: PedidoDto,
): boolean {
  return mutation.isPending && mutation.variables?.pedidoId === pedido.id;
}

export function AquisicaoPage() {
  const { t } = useTranslation();
  const [filtroDeSituacao, setFiltroDeSituacao] = useState<SituacaoDoPedido | "">("");
  const pedidos = useListarPedidos({ situacao: filtroDeSituacao || undefined, limit: 20 });
  const listaDePedidos = pedidos.data?.pages.flatMap((page) => page.items) ?? [];

  const enviar = useEnviarPedidoMutation();
  const cancelar = useCancelarPedidoMutation();
  const encerrar = useEncerrarPedidoMutation();
  const receber = useReceberExemplaresMutation();

  const [pedidoEmRecebimentoId, setPedidoEmRecebimentoId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const erroDaAcao = enviar.error ?? cancelar.error ?? encerrar.error ?? receber.error;
  const ocupado = enviar.isPending || cancelar.isPending || encerrar.isPending || receber.isPending;

  function limparAcoes() {
    enviar.reset();
    cancelar.reset();
    encerrar.reset();
    receber.reset();
    setBanner(null);
  }

  function aoConfirmarRecebimento(pedido: PedidoDto, exemplares: ExemplarLido[]) {
    limparAcoes();
    receber.mutate(
      { pedidoId: pedido.id, versao: pedido.versao, exemplares },
      {
        onSuccess: (result) => {
          setPedidoEmRecebimentoId(null);
          setBanner(t("aquisicao.leitor.recebido", { count: result.recebimento.exemplares.length, fornecedor: pedido.nomeFornecedor }));
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-slate-900">{t("aquisicao.titulo")}</h2>

      <IncluirPedidoCard
        aoIncluirPedido={(fornecedor) => {
          limparAcoes();
          setBanner(t("aquisicao.abrir.aberto", { fornecedor }));
        }}
      />

      <Card title={t("aquisicao.pedidos.titulo")} subtitle={t("aquisicao.pedidos.subtitulo")}>
        <div className="mb-4">
          <label htmlFor="filtro-de-situacao" className="block text-xs font-semibold text-slate-700">
            {t("aquisicao.pedidos.filtro")}
          </label>
          <select
            id="filtro-de-situacao"
            value={filtroDeSituacao}
            onChange={(e) => {
              setFiltroDeSituacao(e.target.value as SituacaoDoPedido | "");
            }}
            className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">{t("aquisicao.pedidos.todasAsSituacoes")}</option>
            {SITUACOES_DO_PEDIDO.map((situacao) => (
              <option key={situacao} value={situacao}>
                {t(`situacaoDoPedido.${situacao}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="mb-4 space-y-2">
          <ProblemAlert error={pedidos.error} />
          <VersionConflictBanner
            error={erroDaAcao}
            isReloading={pedidos.isFetching}
            onReloadCurrent={() => {
              void pedidos.refetch();
              limparAcoes();
            }}
          />
          {!(erroDaAcao instanceof ApiProblemError && erroDaAcao.isVersionConflict) ? (
            <ProblemAlert error={erroDaAcao} onDismiss={limparAcoes} />
          ) : null}
          {banner ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{banner}</div>
          ) : null}
        </div>

        {pedidos.data && listaDePedidos.length === 0 ? (
          <p className="text-sm text-slate-600">{t("aquisicao.pedidos.vazio")}</p>
        ) : null}

        <div className="space-y-4">
          {listaDePedidos.map((pedido) => (
            <article
              key={pedido.id}
              aria-label={t("aquisicao.pedidos.pedidoDe", { fornecedor: pedido.nomeFornecedor })}
              className="rounded-xl border border-slate-200 p-4"
            >
              <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{pedido.nomeFornecedor}</h3>
                  <p className="text-xs text-slate-600">
                    {t("aquisicao.pedidos.resumo", {
                      total: formatarCentavosEmReais(pedido.totalCentavos),
                      versao: pedido.versao,
                      criadoEm: formatDateTimePtBr(pedido.criadoEm),
                    })}
                  </p>
                </div>
                <SituacaoBadge situacao={pedido.situacao} label={t(`situacaoDoPedido.${pedido.situacao}`)} />
              </header>

              <TabelaDeItens pedido={pedido} />

              {pedido.recebimentos.length > 0 ? (
                <div className="mt-3">
                  <h4 className="text-xs font-semibold text-slate-700 uppercase">{t("aquisicao.pedidos.recebimentos")}</h4>
                  <ul className="mt-1 space-y-0.5 text-xs text-slate-700">
                    {pedido.recebimentos.map((recebimento) => (
                      <li key={recebimento.id}>
                        {t("aquisicao.pedidos.linhaDoRecebimento", {
                          recebidoEm: formatDateTimePtBr(recebimento.recebidoEm),
                          codigosDeBarras: recebimento.exemplares.map((exemplar) => exemplar.codigoDeBarras).join(", "),
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                {pedido.situacao === "aberto" ? (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => {
                      limparAcoes();
                      enviar.mutate({ pedidoId: pedido.id, versao: pedido.versao });
                    }}
                    className={PRIMARY_BUTTON}
                  >
                    {estaAgindoSobre(enviar, pedido) ? t("aquisicao.acoes.enviando") : t("aquisicao.acoes.enviar")}
                  </button>
                ) : null}
                {pedido.situacao === "enviado" || pedido.situacao === "recebido-em-parte" ? (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => {
                      limparAcoes();
                      setPedidoEmRecebimentoId(pedido.id);
                    }}
                    className={PRIMARY_BUTTON}
                  >
                    {t("aquisicao.acoes.receber")}
                  </button>
                ) : null}
                {pedido.situacao === "recebido-em-parte" ? (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => {
                      limparAcoes();
                      encerrar.mutate({ pedidoId: pedido.id, versao: pedido.versao });
                    }}
                    className={SECONDARY_BUTTON}
                  >
                    {estaAgindoSobre(encerrar, pedido) ? t("aquisicao.acoes.encerrando") : t("aquisicao.acoes.encerrar")}
                  </button>
                ) : null}
                {pedido.situacao === "aberto" || pedido.situacao === "enviado" ? (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => {
                      limparAcoes();
                      cancelar.mutate({ pedidoId: pedido.id, versao: pedido.versao });
                    }}
                    className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                  >
                    {estaAgindoSobre(cancelar, pedido) ? t("aquisicao.acoes.cancelando") : t("aquisicao.acoes.cancelar")}
                  </button>
                ) : null}
              </div>

              {pedidoEmRecebimentoId === pedido.id ? (
                <PainelDeRecebimento
                  pedido={pedido}
                  isPending={estaAgindoSobre(receber, pedido)}
                  aoConfirmar={(exemplares) => aoConfirmarRecebimento(pedido, exemplares)}
                  aoFechar={() => setPedidoEmRecebimentoId(null)}
                />
              ) : null}
            </article>
          ))}
        </div>

        {pedidos.hasNextPage ? (
          <div className="mt-4">
            <button
              type="button"
              disabled={pedidos.isFetchingNextPage}
              onClick={() => void pedidos.fetchNextPage()}
              className={SECONDARY_BUTTON}
            >
              {t("aquisicao.pedidos.verMais")}
            </button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
