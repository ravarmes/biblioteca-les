import type { DevolverExemplarResultadoDto } from "@biblioteca/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiProblemError } from "../api/http.ts";
import {
  useDarBaixaEmExemplarMutation,
  useDevolverExemplarMutation,
  useEmprestarExemplarMutation,
  useExpirarReservaMutation,
  useListarExemplares,
  useQuitarMultaMutation,
  useResumoDoAluno,
  useRetirarExemplarReservadoMutation,
} from "../api/queries.ts";
import { CancelarReserva } from "../components/cancelar-reserva.tsx";
import { Card, formatarCentavosEmReais, formatDateTimePtBr, ProblemAlert, SituacaoBadge } from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";
import { EmprestimosAtivosDoAluno } from "./EmprestimosAtivosDoAluno.tsx";

export function BalcaoPage() {
  const { t } = useTranslation();

  // Empréstimo
  const [matriculaDoEmprestimo, setMatriculaDoEmprestimo] = useState("2026-0001");
  const [codigoDeBarrasDoEmprestimo, setCodigoDeBarrasDoEmprestimo] = useState("DDD-001");
  const [sucessoDoEmprestimo, setSucessoDoEmprestimo] = useState<string | null>(null);
  const emprestar = useEmprestarExemplarMutation();

  // Devolução
  const [codigoDeBarrasDaDevolucao, setCodigoDeBarrasDaDevolucao] = useState("DDD-001");
  const [resultadoDaDevolucao, setResultadoDaDevolucao] = useState<DevolverExemplarResultadoDto | null>(null);
  const devolverExemplar = useDevolverExemplarMutation();

  // Consulta de aluno no balcão
  const [matriculaDaConsulta, setMatriculaDaConsulta] = useState("2026-0001");
  const [matriculaAtiva, setMatriculaAtiva] = useState("2026-0001");
  const resumo = useResumoDoAluno(matriculaAtiva);
  const retirarExemplarReservado = useRetirarExemplarReservadoMutation();
  const expirarReserva = useExpirarReservaMutation();
  const quitarMulta = useQuitarMultaMutation();

  // Lista de exemplares
  const exemplares = useListarExemplares({ limit: 30 });
  const darBaixaEmExemplar = useDarBaixaEmExemplarMutation();

  function aoEmprestar(e: React.FormEvent) {
    e.preventDefault();
    setSucessoDoEmprestimo(null);
    emprestar.mutate(
      { matriculaAluno: matriculaDoEmprestimo, codigoDeBarras: codigoDeBarrasDoEmprestimo },
      {
        onSuccess: (criado) => {
          setSucessoDoEmprestimo(
            `Empréstimo registrado para matrícula ${criado.matriculaAluno} (${criado.codigoDeBarras}). Devolução prevista em ${criado.dataPrevista}.`,
          );
          setMatriculaAtiva(criado.matriculaAluno);
          setMatriculaDaConsulta(criado.matriculaAluno);
        },
      },
    );
  }

  function aoDevolver(e: React.FormEvent) {
    e.preventDefault();
    setResultadoDaDevolucao(null);
    devolverExemplar.mutate(codigoDeBarrasDaDevolucao, {
      onSuccess: (res) => {
        setResultadoDaDevolucao(res);
      },
    });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Registrar Empréstimo" subtitle="Prazo automático de 14 dias letivos + validação na Secretaria.">
          <ProblemAlert error={emprestar.error} onDismiss={() => emprestar.reset()} />
          {sucessoDoEmprestimo ? (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              {sucessoDoEmprestimo}
            </div>
          ) : null}
          <form onSubmit={aoEmprestar} className="space-y-3">
            <div>
              <label htmlFor="matricula-do-emprestimo" className="block text-xs font-semibold text-slate-700">
                Matrícula do aluno (ex.: 2026-0001)
              </label>
              <input
                id="matricula-do-emprestimo"
                type="text"
                required
                value={matriculaDoEmprestimo}
                onChange={(e) => setMatriculaDoEmprestimo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="codigo-de-barras-do-emprestimo" className="block text-xs font-semibold text-slate-700">
                Código de barras do exemplar
              </label>
              <input
                id="codigo-de-barras-do-emprestimo"
                type="text"
                required
                value={codigoDeBarrasDoEmprestimo}
                onChange={(e) => setCodigoDeBarrasDoEmprestimo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={emprestar.isPending}
              className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
            >
              {emprestar.isPending ? "Emprestando..." : "Confirmar Empréstimo"}
            </button>
          </form>
        </Card>

        <Card title="Registrar Devolução" subtitle="Calcula multa atômica em caso de atraso e atende a fila de reservas.">
          <ProblemAlert error={devolverExemplar.error} onDismiss={() => devolverExemplar.reset()} />
          <form onSubmit={aoDevolver} className="space-y-3">
            <div>
              <label htmlFor="codigo-de-barras-da-devolucao" className="block text-xs font-semibold text-slate-700">
                Código de barras devolvido
              </label>
              <input
                id="codigo-de-barras-da-devolucao"
                type="text"
                required
                value={codigoDeBarrasDaDevolucao}
                onChange={(e) => setCodigoDeBarrasDaDevolucao(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={devolverExemplar.isPending}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {devolverExemplar.isPending ? "Devolvendo..." : "Registrar Devolução"}
            </button>
          </form>

          {resultadoDaDevolucao ? (
            <div className="mt-4 space-y-2 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-sm text-teal-950">
              <p className="font-semibold">
                Devolução concluída: {resultadoDaDevolucao.exemplar.codigoDeBarras} ({t(`situacaoDoExemplar.${resultadoDaDevolucao.exemplar.situacao}`)})
              </p>
              {resultadoDaDevolucao.multa ? (
                <p className="text-rose-800">
                  Multa gerada por {resultadoDaDevolucao.multa.diasDeAtraso} dia(s) de atraso:{" "}
                  <span className="font-semibold">{formatarCentavosEmReais(resultadoDaDevolucao.multa.valorCentavos)}</span>
                </p>
              ) : (
                <p>Sem multa por atraso.</p>
              )}
              {resultadoDaDevolucao.reservaAtendida ? (
                <p className="text-sky-900">
                  Reserva promovida para matrícula{" "}
                  <span className="font-semibold">{resultadoDaDevolucao.reservaAtendida.matriculaAluno}</span> (aviso enviado;
                  expira em {formatDateTimePtBr(resultadoDaDevolucao.reservaAtendida.expiraEm ?? "")}).
                </p>
              ) : null}
            </div>
          ) : null}
        </Card>
      </div>

      <Card
        title="Situação do Aluno no Balcão"
        subtitle="Consulte ou cancele empréstimos ativos, retire/expire reservas e quite multas."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setMatriculaAtiva(matriculaDaConsulta.trim());
          }}
          className="mb-4 flex flex-wrap gap-2"
        >
          <label htmlFor="matricula-da-consulta" className="sr-only">
            Matrícula para consulta
          </label>
          <input
            id="matricula-da-consulta"
            type="text"
            value={matriculaDaConsulta}
            onChange={(e) => setMatriculaDaConsulta(e.target.value)}
            placeholder="Matrícula (ex.: 2026-0001)"
            className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
          >
            Consultar matrícula
          </button>
        </form>

        <ProblemAlert error={resumo.error} />
        <VersionConflictBanner
          error={
            quitarMulta.error instanceof ApiProblemError && quitarMulta.error.isVersionConflict
              ? quitarMulta.error
              : retirarExemplarReservado.error instanceof ApiProblemError && retirarExemplarReservado.error.isVersionConflict
                ? retirarExemplarReservado.error
                : expirarReserva.error
          }
          isReloading={resumo.isFetching}
          onReloadCurrent={() => {
            void resumo.refetch();
            quitarMulta.reset();
            retirarExemplarReservado.reset();
            expirarReserva.reset();
          }}
        />
        {!(quitarMulta.error instanceof ApiProblemError && quitarMulta.error.isVersionConflict) ? (
          <ProblemAlert error={quitarMulta.error} onDismiss={() => quitarMulta.reset()} />
        ) : null}
        {!(retirarExemplarReservado.error instanceof ApiProblemError && retirarExemplarReservado.error.isVersionConflict) ? (
          <ProblemAlert error={retirarExemplarReservado.error} onDismiss={() => retirarExemplarReservado.reset()} />
        ) : null}
        {!(expirarReserva.error instanceof ApiProblemError && expirarReserva.error.isVersionConflict) ? (
          <ProblemAlert error={expirarReserva.error} onDismiss={() => expirarReserva.reset()} />
        ) : null}

        {resumo.data ? (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-100 px-4 py-2.5 text-sm">
              <span className="font-semibold text-slate-900">{resumo.data.nome}</span> ({resumo.data.matricula}) •{" "}
              {resumo.data.email} • Empréstimos ativos: {resumo.data.quantidadeEmprestimosAtivos}/{resumo.data.limiteEmprestimos}
            </div>

            <EmprestimosAtivosDoAluno
              key={resumo.data.matricula}
              emprestimos={resumo.data.emprestimosAtivos}
              isReloading={resumo.isFetching}
              onReload={() => void resumo.refetch()}
            />

            {resumo.data.reservas.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Reservas</h3>
                <div className="space-y-2">
                  {resumo.data.reservas.map((reserva) => (
                    <div
                      key={reserva.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
                    >
                      <div>
                        <span className="font-semibold">{reserva.tituloObra}</span>{" "}
                        {reserva.situacao === "pronta" && reserva.codigoDeBarrasAtribuido ? (
                          <span className="font-mono text-xs">({reserva.codigoDeBarrasAtribuido})</span>
                        ) : null}
                        {reserva.situacao === "pronta" && reserva.expiraEm ? (
                          <span className="ml-2 text-xs text-slate-600">
                            Limite: {formatDateTimePtBr(reserva.expiraEm)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <SituacaoBadge situacao={reserva.situacao} label={t(`situacaoDaReserva.${reserva.situacao}`)} />
                        {reserva.situacao === "pronta" ? (
                          <>
                            <button
                              type="button"
                              disabled={retirarExemplarReservado.isPending || expirarReserva.isPending}
                              onClick={() => retirarExemplarReservado.mutate({ reservaId: reserva.id, versao: reserva.versao })}
                              className="rounded bg-teal-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
                            >
                              Retirar reserva
                            </button>
                            <button
                              type="button"
                              disabled={retirarExemplarReservado.isPending || expirarReserva.isPending}
                              onClick={() => expirarReserva.mutate({ reservaId: reserva.id, versao: reserva.versao })}
                              className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                            >
                              Expirar reserva
                            </button>
                          </>
                        ) : null}
                      </div>
                      <div className="basis-full">
                        <CancelarReserva reserva={reserva} isReloading={resumo.isFetching} onReload={() => void resumo.refetch()} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {resumo.data.multas.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Multas</h3>
                <div className="space-y-2">
                  {resumo.data.multas.map((multa) => (
                    <div
                      key={multa.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
                    >
                      <span>
                        <span className="font-semibold">{formatarCentavosEmReais(multa.valorCentavos)}</span> ({multa.diasDeAtraso}{" "}
                        dias em atraso)
                      </span>
                      <div className="flex items-center gap-2">
                        <SituacaoBadge situacao={multa.situacao} label={t(`situacaoDaMulta.${multa.situacao}`)} />
                        {multa.situacao === "pendente" ? (
                          <button
                            type="button"
                            disabled={quitarMulta.isPending}
                            onClick={() => quitarMulta.mutate({ multaId: multa.id, versao: multa.versao })}
                            className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            Quitar multa
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>

      <Card title="Exemplares Físicos Cadastrados" subtitle="Inventário com código de barras e baixa definitiva.">
        <div className="mb-3 space-y-2">
          <VersionConflictBanner
            error={darBaixaEmExemplar.error}
            isReloading={exemplares.isFetching}
            onReloadCurrent={() => {
              void exemplares.refetch();
              darBaixaEmExemplar.reset();
            }}
          />
          {!(darBaixaEmExemplar.error instanceof ApiProblemError && darBaixaEmExemplar.error.isVersionConflict) ? (
            <ProblemAlert error={darBaixaEmExemplar.error} onDismiss={() => darBaixaEmExemplar.reset()} />
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="py-2 pr-3">Código de barras</th>
                <th className="py-2 pr-3">Obra</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {exemplares.data?.items.map((exemplar) => (
                <tr key={exemplar.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{exemplar.codigoDeBarras}</td>
                  <td className="py-2.5 pr-3 text-slate-700">{exemplar.tituloObra}</td>
                  <td className="py-2.5 pr-3">
                    <SituacaoBadge situacao={exemplar.situacao} label={t(`situacaoDoExemplar.${exemplar.situacao}`)} />
                  </td>
                  <td className="py-2.5">
                    {exemplar.situacao === "disponivel" ? (
                      <button
                        type="button"
                        disabled={darBaixaEmExemplar.isPending}
                        onClick={() => darBaixaEmExemplar.mutate({ exemplarId: exemplar.id, versao: exemplar.versao })}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        Dar baixa
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
