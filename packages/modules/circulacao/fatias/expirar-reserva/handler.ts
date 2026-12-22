// Caso de uso circulacao.expirar-reserva (spec 003 História 3 [3.4], RN-07, RN-08).
import type { ExpirarReservaResultadoDto, ReservaDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Exemplar } from "../../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { Reserva } from "../../dominio/reserva.ts";
import {
  type CirculacaoDeps,
  montarExemplarDevolvidoEventV1,
  paraExemplarDto,
  paraReservaDto,
  promoverReservaMaisAntiga,
  resolveClock,
  resolveRepoFactory,
} from "../compartilhado.ts";

export interface ExpirarReservaCommand {
  readonly reservaId: string;
  readonly versao: number;
}

export interface ExpirarReservaPreparado {
  readonly tituloObra: string;
}

export function criarExpirarReservaHandler(
  deps: CirculacaoDeps,
): UseCase<ExpirarReservaCommand, ExpirarReservaResultadoDto, ExpirarReservaPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.expirar-reserva",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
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
      const nowIso = clock.nowIso();

      const reservaProps = await repo.buscarReservaPorId(input.reservaId);
      if (!reservaProps) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }

      const reservaExpirada = Reserva.reconstituir(reservaProps).expirar(input.versao, nowIso);
      if (!reservaProps.exemplarAtribuidoId) {
        throw new ProblemError("situacao-do-exemplar-invalida", { detail: "Reserva expirada não possui exemplar vinculado." });
      }

      const [alunoDaReservaExpirada, exemplarProps] = await Promise.all([
        repo.buscarAlunoPorId(reservaProps.alunoId),
        repo.buscarExemplarPorId(reservaProps.exemplarAtribuidoId),
      ]);
      if (!alunoDaReservaExpirada || !exemplarProps) {
        throw new ProblemError("internal-error", { detail: "Dados vinculados à reserva não encontrados." });
      }

      const expiradaSalva = await repo.atualizarReservaComVersao(reservaExpirada.props, input.versao);
      // O exemplar da reserva expirada passa à próxima da fila (RN-08); sem fila, volta a `disponivel`.
      const promovida = await promoverReservaMaisAntiga(repo, reservaProps.obraId, exemplarProps.id, nowIso);
      const proximoExemplar = Exemplar.reconstituir(exemplarProps).liberarReserva(promovida !== null, nowIso);
      const exemplarSalvo = await repo.atualizarExemplarComVersao(proximoExemplar.props, exemplarProps.versao);

      let promovidaDto: ReservaDto | null = null;
      if (promovida) {
        promovidaDto = paraReservaDto(promovida.reserva, {
          tituloObra: prepared.tituloObra,
          matriculaAluno: promovida.aluno.matricula,
          codigoDeBarrasAtribuido: exemplarSalvo.codigoDeBarras,
        });

        const evento = montarExemplarDevolvidoEventV1({
          ocorridoEm: nowIso,
          exemplar: exemplarSalvo,
          tituloObra: prepared.tituloObra,
          reservaPromovida: promovida.reserva,
          alunoDestinatario: promovida.aluno,
        });
        afterCommit(() => deps.avisos.tratarExemplarDevolvido(evento));
      }

      emit({
        action: "reserva.expirada",
        resourceType: "reserva",
        resourceId: expiradaSalva.id,
        changes: {
          codigoDeBarras: exemplarSalvo.codigoDeBarras.valor,
          situacaoExemplar: exemplarSalvo.situacao,
          reservaPromovidaId: promovidaDto?.id ?? null,
        },
      });

      return {
        reservaExpirada: paraReservaDto(expiradaSalva, {
          tituloObra: prepared.tituloObra,
          matriculaAluno: alunoDaReservaExpirada.matricula,
          codigoDeBarrasAtribuido: exemplarSalvo.codigoDeBarras,
        }),
        exemplar: paraExemplarDto(exemplarSalvo, prepared.tituloObra),
        reservaPromovida: promovidaDto,
      };
    },
  };
}
