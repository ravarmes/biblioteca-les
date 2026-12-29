// Os três relatórios da bibliotecária (ADR-0036): cada um tem filtros, uma linha por grupo e a linha de totais.
import {
  SituacaoDaReservaSchema,
  SituacaoNoRelatorioDeComprasSchema,
  SituacaoNoRelatorioDeEmprestimosSchema,
} from "@biblioteca/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type FiltroDoRelatorio, NOMES_DOS_RELATORIOS, type NomeDoRelatorio, type RelatorioGerado, useRelatorio } from "../api/queries.ts";
import { Card, formatarCentavosEmReais, ProblemAlert } from "../components/ui.tsx";

const DIAS_DO_PERIODO_INICIAL = 30;

interface FormaDoRelatorio<Nome extends NomeDoRelatorio> {
  /** Coluna de texto que diz de quem é a linha. */
  readonly grupo: keyof RelatorioGerado[Nome]["linhas"][number] & string;
  /** Colunas somadas na linha de totais, na ordem em que aparecem. */
  readonly numeros: readonly (keyof RelatorioGerado[Nome]["totais"] & string)[];
  readonly situacoes: readonly string[];
  readonly prefixoDaSituacao: "situacaoDaReserva" | "situacaoDoEmprestimo" | "situacaoDoPedido";
}

const FORMAS: { readonly [Nome in NomeDoRelatorio]: FormaDoRelatorio<Nome> } = {
  "reservas-por-aluno": {
    grupo: "nomeAluno",
    numeros: ["reservas", "aguardando", "prontas", "concluidas", "expiradas", "canceladas"],
    situacoes: SituacaoDaReservaSchema.options,
    prefixoDaSituacao: "situacaoDaReserva",
  },
  "obras-mais-emprestadas": {
    grupo: "tituloObra",
    numeros: ["emprestimos", "renovacoes", "devolvidosComAtraso", "multasCentavos"],
    situacoes: SituacaoNoRelatorioDeEmprestimosSchema.options,
    prefixoDaSituacao: "situacaoDoEmprestimo",
  },
  "compras-por-fornecedor": {
    grupo: "nomeFornecedor",
    numeros: ["pedidos", "exemplaresEncomendados", "exemplaresRecebidos", "valorEncomendadoCentavos", "valorRecebidoCentavos"],
    situacoes: SituacaoNoRelatorioDeComprasSchema.options,
    prefixoDaSituacao: "situacaoDoPedido",
  },
};

/** Dia de hoje menos `dias`, em UTC, como as datas gravadas pela API. */
function diaAtras(dias: number): string {
  return new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
}

function formatarNumero(coluna: string, valor: number): string {
  return coluna.endsWith("Centavos") ? formatarCentavosEmReais(valor) : valor.toLocaleString("pt-BR");
}

function RelatorioCard({ nome }: { nome: NomeDoRelatorio }) {
  const { t } = useTranslation();
  const forma = FORMAS[nome];
  const [dataInicio, setDataInicio] = useState(() => diaAtras(DIAS_DO_PERIODO_INICIAL));
  const [dataTermino, setDataTermino] = useState(() => diaAtras(0));
  const [situacao, setSituacao] = useState("");
  /** Os filtros do último "Gerar": mexer no formulário não muda a tabela já mostrada. */
  const [filtro, setFiltro] = useState<FiltroDoRelatorio | null>(null);
  const relatorio = useRelatorio(nome, filtro);

  function aoGerar(e: React.FormEvent) {
    e.preventDefault();
    const novo = { dataInicio, dataTermino, situacao };
    const repetido = filtro !== null && JSON.stringify(filtro) === JSON.stringify(novo);
    if (repetido) void relatorio.refetch();
    else setFiltro(novo);
  }

  const linhas: readonly Partial<Record<string, string | number>>[] = (relatorio.data?.linhas ?? []).map((linha) => ({ ...linha }));
  const totais: Partial<Record<string, number>> = { ...relatorio.data?.totais };

  return (
    <Card title={t(`relatorios.${nome}.titulo`)} subtitle={t(`relatorios.${nome}.subtitulo`)}>
      <form onSubmit={aoGerar} className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="data-inicio" className="block text-xs font-semibold text-slate-700">
            {t("relatorios.dataInicio")}
          </label>
          <input
            id="data-inicio"
            type="date"
            required
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="data-termino" className="block text-xs font-semibold text-slate-700">
            {t("relatorios.dataTermino")}
          </label>
          <input
            id="data-termino"
            type="date"
            required
            value={dataTermino}
            onChange={(e) => setDataTermino(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="situacao-do-relatorio" className="block text-xs font-semibold text-slate-700">
            {t("relatorios.situacao")}
          </label>
          <select
            id="situacao-do-relatorio"
            value={situacao}
            onChange={(e) => setSituacao(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">{t("relatorios.todasAsSituacoes")}</option>
            {forma.situacoes.map((opcao) => (
              <option key={opcao} value={opcao}>
                {t(`${forma.prefixoDaSituacao}.${opcao}`)}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={relatorio.isFetching}
          className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
        >
          {relatorio.isFetching ? t("relatorios.gerando") : t("relatorios.gerar")}
        </button>
      </form>

      <ProblemAlert error={relatorio.error} />
      {relatorio.data && linhas.length === 0 ? <p className="text-sm text-slate-600">{t("relatorios.vazio")}</p> : null}

      {linhas.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th scope="col" className="py-2 pr-3">
                  {t(`relatorios.${nome}.grupo`)}
                </th>
                {forma.numeros.map((coluna) => (
                  <th key={coluna} scope="col" className="py-2 pl-3 text-right">
                    {t(`relatorios.${nome}.colunas.${coluna}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {linhas.map((linha) => (
                <tr key={String(linha.matriculaAluno ?? linha.obraId ?? linha.nomeFornecedor)}>
                  <th scope="row" className="py-2 pr-3 font-medium text-slate-900">
                    {linha[forma.grupo]}
                    {linha.matriculaAluno ? <span className="ml-2 font-mono text-xs text-slate-600">{linha.matriculaAluno}</span> : null}
                  </th>
                  {forma.numeros.map((coluna) => (
                    <td key={coluna} className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                      {formatarNumero(coluna, Number(linha[coluna]))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 font-semibold text-slate-900">
              <tr>
                <th scope="row" className="py-2 pr-3">
                  {t(`relatorios.${nome}.total`, { count: linhas.length })}
                </th>
                {forma.numeros.map((coluna) => (
                  <td key={coluna} className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                    {formatarNumero(coluna, totais[coluna] ?? 0)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}
    </Card>
  );
}

export function RelatoriosPage() {
  const { t } = useTranslation();
  const [nome, setNome] = useState<NomeDoRelatorio>("reservas-por-aluno");

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-slate-900">{t("relatorios.titulo")}</h2>
      <div role="group" aria-label={t("relatorios.escolher")} className="flex flex-wrap gap-2">
        {NOMES_DOS_RELATORIOS.map((opcao) => (
          <button
            key={opcao}
            type="button"
            aria-pressed={opcao === nome}
            onClick={() => setNome(opcao)}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              opcao === nome ? "border-teal-800 bg-teal-800 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {t(`relatorios.${opcao}.titulo`)}
          </button>
        ))}
      </div>
      <RelatorioCard key={nome} nome={nome} />
    </div>
  );
}
