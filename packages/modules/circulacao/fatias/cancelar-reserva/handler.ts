// Caso de uso circulacao.cancelar-reserva (spec 003 História 8, RN-07).
import type { CancelarReservaResultadoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { Reserva } from "../../dominio/reserva.ts";
import {
  type CirculacaoDeps,
  type ExemplarRepassado,
  paraExemplarDto,
  paraReservaDto,
  repassarExemplarDaReserva,
  resolveClock,
  resolveRepoFactory,
} from "../compartilhado.ts";

export interface CancelarReservaCommand {
  readonly reservaId: string;
  readonly versao: number;
}

export interface CancelarReservaPreparado {
  readonly tituloObra: string;
}

export function criarCancelarReservaHandler(
  deps: CirculacaoDeps,
): UseCase<CancelarReservaCommand, CancelarReservaResultadoDto, CancelarReservaPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.cancelar-reserva",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria", "aluno"],
    authorize: async (input, principal, read) => {
      if (principal.role === "bibliotecaria") return true;
      if (!principal.matriculaAluno) return false;
      return read(CIRCULACAO_SCOPE, async (trx) => {
        const repo = repositoryFor(trx);
        const reserva = await repo.buscarReservaPorId(input.reservaId);
        if (!reserva) return true; // deixa `prepare` responder 404 em vez de mascarar com 403
        const alunoDaReserva = await repo.buscarAlunoPorId(reserva.alunoId);
        return alunoDaReserva?.matricula.valor === principal.matriculaAluno;
      });
    },
    prepare: async ({ input, read }) => {
      const reserva = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarReservaPorId(input.reservaId));
      if (!reserva) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }
      const obra = await deps.acervo.buscarObra(reserva.obraId);
      return { tituloObra: obra?.titulo ?? "Obra não identificada" };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);

      const reservaProps = await repo.buscarReservaPorId(input.reservaId);
      if (!reservaProps) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }
      const cancelada = Reserva.reconstituir(reservaProps).cancelar(input.versao);

      const [aluno, separado] = await Promise.all([
        repo.buscarAlunoPorId(reservaProps.alunoId),
        reservaProps.exemplarAtribuidoId ? repo.buscarExemplarPorId(reservaProps.exemplarAtribuidoId) : null,
      ]);
      if (!aluno || (reservaProps.exemplarAtribuidoId && !separado)) {
        throw new ProblemError("internal-error", { detail: "Dados vinculados à reserva não encontrados." });
      }

      const canceladaSalva = await repo.atualizarReservaComVersao(cancelada.props, input.versao);
      // Quem ainda esperava na fila não tem exemplar separado: nada mais muda.
      const repasse: ExemplarRepassado | null = separado
        ? await repassarExemplarDaReserva({ repo, avisos: deps.avisos, afterCommit }, separado, prepared.tituloObra, clock.nowIso())
        : null;

      emit({
        action: "reserva.cancelada",
        resourceType: "reserva",
        resourceId: canceladaSalva.id,
        changes: {
          situacao: { antes: reservaProps.situacao, depois: canceladaSalva.situacao },
          codigoDeBarras: repasse?.exemplar.codigoDeBarras.valor ?? null,
          situacaoExemplar: repasse?.exemplar.situacao ?? null,
          reservaPromovidaId: repasse?.reservaPromovida?.id ?? null,
        },
      });

      return {
        reservaCancelada: paraReservaDto(canceladaSalva, {
          tituloObra: prepared.tituloObra,
          matriculaAluno: aluno.matricula,
          codigoDeBarrasAtribuido: repasse?.exemplar.codigoDeBarras ?? null,
        }),
        exemplar: repasse ? paraExemplarDto(repasse.exemplar, prepared.tituloObra) : null,
        reservaPromovida: repasse?.reservaPromovida ?? null,
      };
    },
  };
}
