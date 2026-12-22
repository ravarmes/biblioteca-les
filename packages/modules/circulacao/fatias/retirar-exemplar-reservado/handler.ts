// Caso de uso circulacao.retirar-exemplar-reservado (spec 003 História 3 [3.3], RN-01, RN-02, RN-03, RN-07).
// O empréstimo da reserva também nasce pela raiz: `aluno.tomarEmprestado` no Aluno inteiro, gravado com a versão lida.
import type { RetirarExemplarReservadoResultadoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Exemplar } from "../../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { Reserva } from "../../dominio/reserva.ts";
import { type CirculacaoDeps, paraEmprestimoDto, paraExemplarDto, paraReservaDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface RetirarExemplarReservadoCommand {
  readonly reservaId: string;
  readonly versao: number;
}

export interface RetirarExemplarReservadoPreparado {
  readonly dataEmprestimo: string;
  readonly dataPrevista: string;
  readonly tituloObra: string;
}

export function criarRetirarExemplarReservadoHandler(
  deps: CirculacaoDeps,
): UseCase<RetirarExemplarReservadoCommand, RetirarExemplarReservadoResultadoDto, RetirarExemplarReservadoPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.retirar-exemplar-reservado",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const calendario = await deps.calendario.obterCalendario();
      const dataEmprestimo = clock.todayYmd();
      const dataPrevista = calendario.calcularDataPrevista(dataEmprestimo);
      const reserva = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarReservaPorId(input.reservaId));
      if (!reserva) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }
      const obra = await deps.acervo.buscarObra(reserva.obraId);
      return {
        dataEmprestimo,
        dataPrevista,
        tituloObra: obra?.titulo ?? "Obra não identificada",
      };
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();

      const reservaProps = await repo.buscarReservaPorId(input.reservaId);
      if (!reservaProps) {
        throw new ProblemError("not-found", { detail: "Reserva não encontrada." });
      }

      const reservaConcluida = Reserva.reconstituir(reservaProps).concluir(input.versao, nowIso);
      if (!reservaProps.exemplarAtribuidoId) {
        throw new ProblemError("situacao-do-exemplar-invalida", { detail: "A reserva não possui exemplar atribuído." });
      }

      const [aluno, exemplarProps] = await Promise.all([
        repo.carregarAluno(reservaProps.alunoId),
        repo.buscarExemplarPorId(reservaProps.exemplarAtribuidoId),
      ]);

      if (!aluno || !exemplarProps) {
        throw new ProblemError("internal-error", { detail: "Aluno ou exemplar da reserva não encontrado." });
      }
      const alunoProps = aluno.props;

      const emprestimoTomado = aluno.tomarEmprestado(
        { exemplarId: exemplarProps.id, obraId: exemplarProps.obraId, dataEmprestimo: prepared.dataEmprestimo, dataPrevista: prepared.dataPrevista },
        nowIso,
      );

      const proximoExemplar = Exemplar.reconstituir(exemplarProps).retirarDaReserva(nowIso);
      const reservaSalva = await repo.atualizarReservaComVersao(reservaConcluida.props, input.versao);
      const exemplarSalvo = await repo.atualizarExemplarComVersao(proximoExemplar.props, exemplarProps.versao);
      await repo.salvarAluno(emprestimoTomado.aluno, alunoProps.versao);
      const emprestimoSalvo = emprestimoTomado.emprestimo.props;

      emit({
        action: "reserva.concluida",
        resourceType: "reserva",
        resourceId: reservaSalva.id,
        changes: {
          emprestimoId: emprestimoSalvo.id,
          codigoDeBarras: exemplarSalvo.codigoDeBarras.valor,
          matriculaAluno: alunoProps.matricula.valor,
          dataPrevista: emprestimoSalvo.dataPrevista,
        },
      });

      return {
        reserva: paraReservaDto(reservaSalva, {
          tituloObra: prepared.tituloObra,
          matriculaAluno: alunoProps.matricula,
          codigoDeBarrasAtribuido: exemplarSalvo.codigoDeBarras,
        }),
        emprestimo: paraEmprestimoDto(emprestimoSalvo, {
          codigoDeBarras: exemplarSalvo.codigoDeBarras,
          tituloObra: prepared.tituloObra,
          matriculaAluno: alunoProps.matricula,
        }),
        exemplar: paraExemplarDto(exemplarSalvo, prepared.tituloObra),
      };
    },
  };
}
