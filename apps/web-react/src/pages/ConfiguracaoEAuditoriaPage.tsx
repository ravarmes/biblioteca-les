import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiProblemError } from "../api/http.ts";
import { useAtualizarTabelaDeMultaMutation, useEventosDeAuditoria, useTabelaDeMulta } from "../api/queries.ts";
import { Card, formatarCentavosEmReais, formatDateTimePtBr, ProblemAlert, SituacaoBadge } from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";

export function ConfiguracaoEAuditoriaPage() {
  const { t } = useTranslation();
  const tabelaDeMulta = useTabelaDeMulta();
  const atualizarTabelaDeMulta = useAtualizarTabelaDeMultaMutation();

  const [centavosInput, setCentavosInput] = useState("100");
  const [versaoEditada, setVersaoEditada] = useState<number>(1);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const [filtroDeAcao, setFiltroDeAcao] = useState("");
  const [filtroDeResultado, setFiltroDeResultado] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  const auditoria = useEventosDeAuditoria({
    acao: filtroDeAcao.trim() || undefined,
    resultado: filtroDeResultado || undefined,
    cursor,
    limit: 20,
  });

  useEffect(() => {
    if (tabelaDeMulta.data) {
      setCentavosInput(String(tabelaDeMulta.data.valorDiarioCentavos));
      setVersaoEditada(tabelaDeMulta.data.versao);
    }
  }, [tabelaDeMulta.data]);

  function aoSalvarTabelaDeMulta(e: React.FormEvent) {
    e.preventDefault();
    setSavedBanner(null);
    const centavosLidos = Number(centavosInput);
    atualizarTabelaDeMulta.mutate(
      { valorDiarioCentavos: centavosLidos, versao: versaoEditada },
      {
        onSuccess: (atualizado) => {
          setSavedBanner(
            `Valor diário atualizado para ${formatarCentavosEmReais(atualizado.valorDiarioCentavos)} (versão v${atualizado.versao}).`,
          );
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <Card
        title="Valor Diário da Multa (ADR-0007)"
        subtitle="Configuração editável sem novo deploy, com concorrência otimista por versão e auditoria atômica."
      >
        <div className="space-y-3">
          <VersionConflictBanner
            error={atualizarTabelaDeMulta.error}
            isReloading={tabelaDeMulta.isFetching}
            onReloadCurrent={() => {
              void tabelaDeMulta.refetch();
              atualizarTabelaDeMulta.reset();
            }}
          />
          {!(atualizarTabelaDeMulta.error instanceof ApiProblemError && atualizarTabelaDeMulta.error.isVersionConflict) ? (
            <ProblemAlert error={atualizarTabelaDeMulta.error} onDismiss={() => atualizarTabelaDeMulta.reset()} />
          ) : null}
          {savedBanner ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              {savedBanner}
            </div>
          ) : null}

          {tabelaDeMulta.data ? (
            <p className="text-sm text-slate-700">
              Tarifa vigente:{" "}
              <span className="font-semibold text-slate-900">{formatarCentavosEmReais(tabelaDeMulta.data.valorDiarioCentavos)}</span>{" "}
              ({tabelaDeMulta.data.valorDiarioCentavos} centavos/dia) • Versão atual:{" "}
              <span className="font-mono font-semibold">v{tabelaDeMulta.data.versao}</span>
            </p>
          ) : null}

          <form onSubmit={aoSalvarTabelaDeMulta} className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="valor-diario-centavos" className="block text-xs font-semibold text-slate-700">
                Novo valor diário (em centavos)
              </label>
              <input
                id="valor-diario-centavos"
                type="number"
                min={1}
                max={100000}
                step={1}
                value={centavosInput}
                onChange={(e) => setCentavosInput(e.target.value)}
                className="mt-1 w-48 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={atualizarTabelaDeMulta.isPending}
              className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
            >
              {atualizarTabelaDeMulta.isPending ? "Salvando..." : "Atualizar tarifa"}
            </button>
          </form>
        </div>
      </Card>

      <Card
        title="Trilha de Auditoria (auditoria.eventos)"
        subtitle="Leitura exclusiva sob papel auditoria_reader, ordenada da ocorrência mais recente à mais antiga."
      >
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="filtro-de-acao" className="block text-xs font-semibold text-slate-700">
              Filtrar por ação
            </label>
            <input
              id="filtro-de-acao"
              type="text"
              value={filtroDeAcao}
              onChange={(e) => {
                setCursor(undefined);
                setFiltroDeAcao(e.target.value);
              }}
              placeholder="ex.: tabela_de_multa.atualizada"
              className="mt-1 w-56 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="filtro-de-resultado" className="block text-xs font-semibold text-slate-700">
              Resultado
            </label>
            <select
              id="filtro-de-resultado"
              value={filtroDeResultado}
              onChange={(e) => {
                setCursor(undefined);
                setFiltroDeResultado(e.target.value);
              }}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Todos</option>
              <option value="sucesso">Sucesso</option>
              <option value="negado">Negado</option>
              <option value="erro">Erro</option>
            </select>
          </div>
        </div>

        <ProblemAlert error={auditoria.error} />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="py-2 pr-3">Quando</th>
                <th className="py-2 pr-3">Ação</th>
                <th className="py-2 pr-3">Ator</th>
                <th className="py-2 pr-3">Resultado</th>
                <th className="py-2">Alterações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditoria.data?.items.map((ev) => (
                <tr key={ev.id}>
                  <td className="py-2.5 pr-3 whitespace-nowrap text-slate-600">{formatDateTimePtBr(ev.ocorridoEm)}</td>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{ev.acao}</td>
                  <td className="py-2.5 pr-3 text-slate-700">{ev.perfilAtor ?? "sistema"}</td>
                  <td className="py-2.5 pr-3">
                    <SituacaoBadge situacao={ev.resultado} label={t(`resultadoDaAuditoria.${ev.resultado}`)} />
                  </td>
                  <td className="py-2.5 font-mono text-slate-600">
                    {ev.alteracoes ? JSON.stringify(ev.alteracoes) : (ev.motivo ?? "—")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {auditoria.data?.nextCursor ? (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setCursor(auditoria.data!.nextCursor!)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Carregar eventos anteriores
            </button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
