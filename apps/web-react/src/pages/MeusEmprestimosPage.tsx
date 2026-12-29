import type { Principal } from "@biblioteca/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiProblemError } from "../api/http.ts";
import { useListarAvisos, useRenovarEmprestimoMutation, useResumoDoAluno } from "../api/queries.ts";
import { CancelarReserva } from "../components/cancelar-reserva.tsx";
import { Card, formatarCentavosEmReais, formatDateTimePtBr, ProblemAlert, SituacaoBadge } from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";

export function MeusEmprestimosPage({ principal }: { principal: Principal }) {
  const { t } = useTranslation();
  const matricula = principal.matriculaAluno;
  const resumo = useResumoDoAluno(matricula);
  const avisos = useListarAvisos({ matriculaAluno: matricula ?? undefined, limit: 20 });
  const renovar = useRenovarEmprestimoMutation();
  const [retornoDaRenovacao, setRetornoDaRenovacao] = useState<string | null>(null);

  if (!matricula) {
    return (
      <Card title="Área do Aluno">
        <p className="text-sm text-slate-600">
          Seu usuário não possui matrícula de aluno associada. Utilize o Balcão para consultar matrículas.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <ProblemAlert error={resumo.error} />

      <Card
        title="Meus Empréstimos Ativos"
        subtitle={
          resumo.data
            ? `Aluno(a): ${resumo.data.nome} • Empréstimos ativos: ${resumo.data.quantidadeEmprestimosAtivos} de ${resumo.data.limiteEmprestimos}`
            : "Carregando situação..."
        }
      >
        <div className="space-y-3">
          <VersionConflictBanner
            error={renovar.error}
            isReloading={resumo.isFetching}
            onReloadCurrent={() => {
              void resumo.refetch();
              renovar.reset();
            }}
          />
          {!(renovar.error instanceof ApiProblemError && renovar.error.isVersionConflict) ? (
            <ProblemAlert error={renovar.error} onDismiss={() => renovar.reset()} />
          ) : null}
          {retornoDaRenovacao ? (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              {retornoDaRenovacao}
            </p>
          ) : null}

          {resumo.data && resumo.data.emprestimosAtivos.length === 0 ? (
            <p className="text-sm text-slate-600">Você não possui empréstimos ativos no momento.</p>
          ) : null}

          <div className="grid gap-3">
            {resumo.data?.emprestimosAtivos.map((emprestimo) => (
              <div
                key={emprestimo.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3.5"
              >
                <div>
                  <p className="font-semibold text-slate-900">{emprestimo.tituloObra}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Exemplar <span className="font-mono font-semibold">{emprestimo.codigoDeBarras}</span> • Emprestado em{" "}
                    {emprestimo.dataEmprestimo} • Vencimento: <span className="font-semibold text-slate-900">{emprestimo.dataPrevista}</span> •{" "}
                    Renovações: {emprestimo.quantidadeRenovacoes}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <SituacaoBadge situacao={emprestimo.situacao} label={t(`situacaoDoEmprestimo.${emprestimo.situacao}`)} />
                  <button
                    type="button"
                    disabled={renovar.isPending}
                    onClick={() => {
                      setRetornoDaRenovacao(null);
                      renovar.mutate(
                        { emprestimoId: emprestimo.id, versao: emprestimo.versao },
                        {
                          onSuccess: (atualizado) => {
                            setRetornoDaRenovacao(
                              `Empréstimo de ${atualizado.tituloObra} renovado com sucesso até ${atualizado.dataPrevista}.`,
                            );
                          },
                        },
                      );
                    }}
                    className="rounded-lg bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
                  >
                    Renovar (+14 dias letivos)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Minhas Reservas">
          {resumo.data && resumo.data.reservas.length === 0 ? (
            <p className="text-sm text-slate-600">Nenhuma reserva registrada.</p>
          ) : (
            <ul className="space-y-2.5">
              {resumo.data?.reservas.map((reserva) => (
                <li key={reserva.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{reserva.tituloObra}</span>
                    <SituacaoBadge situacao={reserva.situacao} label={t(`situacaoDaReserva.${reserva.situacao}`)} />
                  </div>
                  {reserva.situacao === "pronta" && reserva.codigoDeBarrasAtribuido ? (
                    <p className="mt-1 text-xs text-slate-700">
                      Exemplar separado: <span className="font-mono font-semibold">{reserva.codigoDeBarrasAtribuido}</span>
                      {reserva.expiraEm ? ` • Retirar até ${formatDateTimePtBr(reserva.expiraEm)}` : ""}
                    </p>
                  ) : null}
                  <CancelarReserva reserva={reserva} isReloading={resumo.isFetching} onReload={() => void resumo.refetch()} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Minhas Multas">
          {resumo.data && resumo.data.multas.length === 0 ? (
            <p className="text-sm text-slate-600">Nenhuma multa registrada.</p>
          ) : (
            <ul className="space-y-2.5">
              {resumo.data?.multas.map((multa) => (
                <li key={multa.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{formatarCentavosEmReais(multa.valorCentavos)}</span>
                    <SituacaoBadge situacao={multa.situacao} label={t(`situacaoDaMulta.${multa.situacao}`)} />
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {multa.diasDeAtraso} dia(s) de atraso • Tarifa vigente na devolução:{" "}
                    {formatarCentavosEmReais(multa.valorDiarioCentavos)}/dia
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Avisos de Reserva Recebidos" subtitle="Notificações enviadas por e-mail após devolução de obras reservadas.">
        <ProblemAlert error={avisos.error} />
        {avisos.data && avisos.data.items.length === 0 ? (
          <p className="text-sm text-slate-600">Nenhum aviso recebido até o momento.</p>
        ) : (
          <ul className="space-y-2.5">
            {avisos.data?.items.map((aviso) => (
              <li key={aviso.id} className="rounded-lg border border-slate-200 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-900">{aviso.assunto}</p>
                  <span className="text-xs text-slate-500">{formatDateTimePtBr(aviso.criadoEm)}</span>
                </div>
                <p className="mt-1 text-slate-700">{aviso.corpo}</p>
                <p className="mt-1 font-mono text-xs text-slate-500">Chave de idempotência: {aviso.chaveDeIdempotencia}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
