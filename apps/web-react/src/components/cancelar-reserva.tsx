// Desistir de uma reserva (spec 003 [8.8]): vale na fila ou com exemplar separado, e pede confirmação, porque o
// aluno que cancela perde o lugar.
import type { ReservaDto } from "@biblioteca/contract";
import { useState } from "react";
import { ApiProblemError } from "../api/http.ts";
import { useCancelarReservaMutation } from "../api/queries.ts";
import { ProblemAlert } from "./ui.tsx";
import { VersionConflictBanner } from "./version-conflict.tsx";

export interface CancelarReservaProps {
  readonly reserva: ReservaDto;
  readonly isReloading: boolean;
  readonly onReload: () => void;
}

export function CancelarReserva({ reserva, isReloading, onReload }: CancelarReservaProps) {
  const cancelarReserva = useCancelarReservaMutation();
  const [confirmando, setConfirmando] = useState(false);

  const conflitoDeVersao = cancelarReserva.error instanceof ApiProblemError && cancelarReserva.error.isVersionConflict;
  const podeCancelar = reserva.situacao === "aguardando" || reserva.situacao === "pronta";
  // A recusa continua à vista depois que a lista recarrega e a reserva aparece encerrada.
  if (!podeCancelar && !cancelarReserva.error) return null;

  return (
    <div className="mt-1 space-y-2">
      <VersionConflictBanner
        error={cancelarReserva.error}
        isReloading={isReloading}
        onReloadCurrent={() => {
          onReload();
          cancelarReserva.reset();
          setConfirmando(false);
        }}
      />
      {conflitoDeVersao ? null : <ProblemAlert error={cancelarReserva.error} onDismiss={() => cancelarReserva.reset()} />}

      {!podeCancelar ? null : confirmando ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-700">Quem cancela perde o lugar na fila.</span>
          <button
            type="button"
            disabled={cancelarReserva.isPending || isReloading}
            onClick={() => cancelarReserva.mutate({ reservaId: reserva.id, versao: reserva.versao })}
            className="rounded bg-rose-800 px-2.5 py-1 font-semibold text-white hover:bg-rose-900 disabled:opacity-60"
          >
            {cancelarReserva.isPending ? "Cancelando..." : "Confirmar cancelamento"}
          </button>
          <button
            type="button"
            disabled={cancelarReserva.isPending}
            onClick={() => setConfirmando(false)}
            className="rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Manter reserva
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-label={`Cancelar reserva de ${reserva.tituloObra}`}
          onClick={() => setConfirmando(true)}
          className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
        >
          Cancelar reserva
        </button>
      )}
    </div>
  );
}
