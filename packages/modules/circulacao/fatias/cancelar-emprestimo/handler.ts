// Caso de uso circulacao.cancelar-emprestimo (spec 003 História 6 [6.1]-[6.9], ADR-0034).
import type { CancelarEmprestimoRequest, CancelarEmprestimoResultadoDto, ReservaDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Emprestimo } from "../../dominio/emprestimo.ts";
import { Exemplar } from "../../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import {
  type CirculacaoDeps,
  montarExemplarDevolvidoEventV1,
  paraEmprestimoDto,
  paraExemplarDto,
  paraReservaDto,
  promoverReservaMaisAntiga,
  resolveClock,
  resolveRepoFactory,
} from "../compartilhado.ts";

export interface CancelarEmprestimoCommand extends CancelarEmprestimoRequest {
  readonly emprestimoId: string;
}

export interface CancelarEmprestimoPreparado {
  readonly tituloObra: string;
}

export function criarCancelarEmprestimoHandler(
  deps: CirculacaoDeps,
): UseCase<CancelarEmprestimoCommand, CancelarEmprestimoResultadoDto, CancelarEmprestimoPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.cancelar-emprestimo",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const emprestimo = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarEmprestimoPorId(input.emprestimoId));
      if (!emprestimo) {
        throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
      }
      const obra = await deps.acervo.buscarObra(emprestimo.obraId);
      return { tituloObra: obra?.titulo ?? "Obra não identificada" };
    },
    handle: async ({ input, principal, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();

      const emprestimoProps = await repo.buscarEmprestimoPorId(input.emprestimoId);
      if (!emprestimoProps) {
        throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
      }
      const [aluno, exemplarProps] = await Promise.all([
        repo.buscarAlunoPorId(emprestimoProps.alunoId),
        repo.buscarExemplarPorId(emprestimoProps.exemplarId),
      ]);
      if (!aluno || !exemplarProps) {
        throw new ProblemError("internal-error", { detail: "Registro vinculado ao empréstimo não encontrado." });
      }

      const { emprestimo: cancelado, cancelamento } = Emprestimo.reconstituir(emprestimoProps).cancelar({
        motivo: input.motivo,
        canceladoPor: principal!.userId, // o mediador já exigiu a bibliotecária autenticada
        nowIso,
        versaoEsperada: input.versao,
      });
      const emprestimoSalvo = await repo.atualizarEmprestimoComVersao(cancelado.props, input.versao);
      await repo.registrarCancelamentoDeEmprestimo(cancelamento);

      // Como na devolução, o exemplar liberado vai para a reserva mais antiga da obra, se houver (RN-07).
      const promovida = await promoverReservaMaisAntiga(repo, exemplarProps.obraId, exemplarProps.id, nowIso);
      const exemplarLiberado = Exemplar.reconstituir(exemplarProps).devolver(promovida !== null, nowIso);
      const exemplarSalvo = await repo.atualizarExemplarComVersao(exemplarLiberado.props, exemplarProps.versao);

      let reservaSalvaDto: ReservaDto | null = null;
      if (promovida) {
        reservaSalvaDto = paraReservaDto(promovida.reserva, {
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
        action: "emprestimo.cancelado",
        resourceType: "emprestimo",
        resourceId: emprestimoSalvo.id,
        changes: {
          codigoDeBarras: exemplarSalvo.codigoDeBarras.valor,
          matriculaAluno: aluno.matricula.valor,
          motivo: cancelamento.motivo,
          situacaoExemplar: exemplarSalvo.situacao,
          reservaAtendidaId: reservaSalvaDto?.id ?? null,
        },
      });

      return {
        emprestimo: paraEmprestimoDto(emprestimoSalvo, {
          codigoDeBarras: exemplarSalvo.codigoDeBarras,
          tituloObra: prepared.tituloObra,
          matriculaAluno: aluno.matricula,
        }),
        exemplar: paraExemplarDto(exemplarSalvo, prepared.tituloObra),
        cancelamento: {
          motivo: cancelamento.motivo,
          canceladoPor: cancelamento.canceladoPor,
          canceladoEm: cancelamento.canceladoEm,
        },
        reservaAtendida: reservaSalvaDto,
      };
    },
  };
}
