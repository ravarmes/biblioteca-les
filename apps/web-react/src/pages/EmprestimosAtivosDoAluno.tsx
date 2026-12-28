// Empréstimos ativos do aluno consultado no balcão, com o cancelamento do que foi registrado por engano (spec 003 [6.10]).
import type { EmprestimoDto } from "@biblioteca/contract";
import { useState } from "react";
import { ApiProblemError } from "../api/http.ts";
import { useCancelarEmprestimoMutation } from "../api/queries.ts";
import { ProblemAlert } from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";

export interface EmprestimosAtivosDoAlunoProps {
  readonly emprestimos: readonly EmprestimoDto[];
  readonly isReloading: boolean;
  readonly onReload: () => void;
}

export function EmprestimosAtivosDoAluno({ emprestimos, isReloading, onReload }: EmprestimosAtivosDoAlunoProps) {
  const cancelarEmprestimo = useCancelarEmprestimoMutation();
  /** O empréstimo cujo motivo está sendo escrito; `null` enquanto nenhum foi escolhido. */
  const [emCancelamento, setEmCancelamento] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [sucesso, setSucesso] = useState<string | null>(null);

  function escolher(emprestimoId: string | null) {
    setEmCancelamento(emprestimoId);
    setMotivo("");
    setSucesso(null);
    cancelarEmprestimo.reset();
  }

  function aoConfirmar(e: React.FormEvent, emprestimo: EmprestimoDto) {
    e.preventDefault();
    cancelarEmprestimo.mutate(
      { emprestimoId: emprestimo.id, motivo, versao: emprestimo.versao },
      {
        onSuccess: ({ exemplar, reservaAtendida }) => {
          escolher(null);
          setSucesso(
            reservaAtendida
              ? `Empréstimo de ${exemplar.codigoDeBarras} cancelado, sem multa. O exemplar foi reservado para a matrícula ${reservaAtendida.matriculaAluno}.`
              : `Empréstimo de ${exemplar.codigoDeBarras} cancelado, sem multa. O exemplar está disponível.`,
          );
        },
      },
    );
  }

  const conflitoDeVersao = cancelarEmprestimo.error instanceof ApiProblemError && cancelarEmprestimo.error.isVersionConflict;

  if (emprestimos.length === 0 && !sucesso && !cancelarEmprestimo.error) return null;

  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-slate-800">Empréstimos ativos</h3>
      {sucesso ? (
        <div role="status" className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {sucesso}
        </div>
      ) : null}
      <VersionConflictBanner
        error={cancelarEmprestimo.error}
        isReloading={isReloading}
        onReloadCurrent={() => {
          onReload();
          cancelarEmprestimo.reset();
        }}
      />
      {conflitoDeVersao ? null : <ProblemAlert error={cancelarEmprestimo.error} onDismiss={() => cancelarEmprestimo.reset()} />}

      <div className="space-y-2">
        {emprestimos.map((emprestimo) => (
          <div key={emprestimo.id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold">{emprestimo.tituloObra}</span>{" "}
                <span className="font-mono text-xs">({emprestimo.codigoDeBarras})</span>
                <span className="ml-2 text-xs text-slate-600">Devolução prevista: {emprestimo.dataPrevista}</span>
              </div>
              {emCancelamento === emprestimo.id ? null : (
                <button
                  type="button"
                  aria-label={`Cancelar empréstimo de ${emprestimo.codigoDeBarras}`}
                  disabled={cancelarEmprestimo.isPending}
                  onClick={() => escolher(emprestimo.id)}
                  className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                >
                  Cancelar empréstimo
                </button>
              )}
            </div>
            {emCancelamento === emprestimo.id ? (
              <form onSubmit={(e) => aoConfirmar(e, emprestimo)} className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                <p className="text-xs text-slate-600">
                  Use só para empréstimo registrado por engano. Livro que o aluno levou e trouxe de volta entra em "Registrar Devolução".
                </p>
                <label htmlFor="motivo-do-cancelamento" className="block text-xs font-semibold text-slate-700">
                  Motivo do cancelamento
                </label>
                <input
                  id="motivo-do-cancelamento"
                  type="text"
                  required
                  maxLength={200}
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="ex.: matrícula errada"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={cancelarEmprestimo.isPending || isReloading || motivo.trim() === ""}
                    className="rounded bg-rose-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-900 disabled:opacity-60"
                  >
                    {cancelarEmprestimo.isPending ? "Cancelando..." : "Confirmar cancelamento"}
                  </button>
                  <button
                    type="button"
                    disabled={cancelarEmprestimo.isPending}
                    onClick={() => escolher(null)}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Manter empréstimo
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
