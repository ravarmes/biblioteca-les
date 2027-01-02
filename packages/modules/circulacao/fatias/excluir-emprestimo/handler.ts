// Caso de uso circulacao.excluir-emprestimo (spec 003 História 6 [6.1]-[6.9], ADR-0034).
import type { ExcluirEmprestimoRequest, ExcluirEmprestimoResultadoDto, ReservaDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Emprestimo } from "../../dominio/emprestimo.ts";
import { Exemplar } from "../../dominio/exemplar.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import {
  buscarExemplarDoEmprestimo,
  type CirculacaoDeps,
  montarExemplarDevolvidoEventV1,
  paraEmprestimoDto,
  paraExemplarDto,
  paraReservaDto,
  promoverReservaMaisAntiga,
  resolveClock,
  resolveRepoFactory,
} from "../compartilhado.ts";

export interface ExcluirEmprestimoCommand extends ExcluirEmprestimoRequest {
  readonly emprestimoId: string;
}

export interface ExcluirEmprestimoPreparado {
  readonly tituloObra: string;
}

export function criarExcluirEmprestimoHandler(
  deps: CirculacaoDeps,
): UseCase<ExcluirEmprestimoCommand, ExcluirEmprestimoResultadoDto, ExcluirEmprestimoPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.excluir-emprestimo",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const exemplar = await read(CIRCULACAO_SCOPE, (trx) => buscarExemplarDoEmprestimo(repositoryFor(trx), input.emprestimoId));
      const obra = await deps.acervo.buscarObra(exemplar.obraId);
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

      const { emprestimo: excluido, exclusao } = Emprestimo.reconstituir(emprestimoProps).excluir({
        motivo: input.motivo,
        excluidoPor: principal!.userId, // o mediador já exigiu a bibliotecária autenticada
        nowIso,
        versaoEsperada: input.versao,
      });
      const emprestimoSalvo = await repo.atualizarEmprestimoComVersao(excluido.props, input.versao);
      await repo.registrarExclusaoDeEmprestimo(exclusao);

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
        action: "emprestimo.excluido",
        resourceType: "emprestimo",
        resourceId: emprestimoSalvo.id,
        changes: {
          codigoDeBarras: exemplarSalvo.codigoDeBarras.valor,
          matriculaAluno: aluno.matricula.valor,
          motivo: exclusao.motivo,
          situacaoExemplar: exemplarSalvo.situacao,
          reservaAtendidaId: reservaSalvaDto?.id ?? null,
        },
      });

      return {
        emprestimo: paraEmprestimoDto(emprestimoSalvo, {
          exemplar: exemplarSalvo,
          tituloObra: prepared.tituloObra,
          matriculaAluno: aluno.matricula,
        }),
        exemplar: paraExemplarDto(exemplarSalvo, prepared.tituloObra),
        exclusao: {
          motivo: exclusao.motivo,
          excluidoPor: exclusao.excluidoPor,
          excluidoEm: exclusao.excluidoEm,
        },
        reservaAtendida: reservaSalvaDto,
      };
    },
  };
}
