// Caso de uso circulacao.renovar-emprestimo (spec 003 História 4 [4.1]-[4.4], RN-03, RN-06).
import type { EmprestimoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Emprestimo } from "../../dominio/emprestimo.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { type CirculacaoDeps, paraEmprestimoDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface RenovarEmprestimoCommand {
  readonly emprestimoId: string;
  readonly versao: number;
}

export interface RenovarEmprestimoPreparado {
  readonly novaDataPrevista: string;
  readonly tituloObra: string;
}

export function criarRenovarEmprestimoHandler(
  deps: CirculacaoDeps,
): UseCase<RenovarEmprestimoCommand, EmprestimoDto, RenovarEmprestimoPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.renovar-emprestimo",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria", "aluno"],
    authorize: async (input, principal, read) => {
      if (principal.role === "bibliotecaria") return true;
      if (!principal.matriculaAluno) return false;
      return read(CIRCULACAO_SCOPE, async (trx) => {
        const repo = repositoryFor(trx);
        const emprestimo = await repo.buscarEmprestimoPorId(input.emprestimoId);
        if (!emprestimo) return true; // deixa `prepare` responder 404 em vez de mascarar com 403
        const alunoDoEmprestimo = await repo.buscarAlunoPorId(emprestimo.alunoId);
        return alunoDoEmprestimo?.matricula.valor === principal.matriculaAluno;
      });
    },
    prepare: async ({ input, read }) => {
      const calendario = await deps.calendario.obterCalendario();
      const novaDataPrevista = calendario.calcularDataPrevista(clock.todayYmd());
      const emprestimo = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarEmprestimoPorId(input.emprestimoId));
      if (!emprestimo) {
        throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
      }
      const obra = await deps.acervo.buscarObra(emprestimo.obraId);
      return {
        novaDataPrevista,
        tituloObra: obra?.titulo ?? "Obra não identificada",
      };
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const emprestimoProps = await repo.buscarEmprestimoPorId(input.emprestimoId);
      if (!emprestimoProps) {
        throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
      }

      const [aluno, exemplarProps, haReservaAguardando] = await Promise.all([
        repo.carregarAluno(emprestimoProps.alunoId),
        repo.buscarExemplarPorId(emprestimoProps.exemplarId),
        repo.temReservaAguardandoNaObra(emprestimoProps.obraId),
      ]);

      if (!aluno || !exemplarProps) {
        throw new ProblemError("internal-error", { detail: "Registro vinculado ao empréstimo não encontrado." });
      }
      const alunoProps = aluno.props;

      // Multa pendente recusa a renovação (RN-01): a raiz confere pelas multas que guarda.
      aluno.garantirQuePodeRenovar();

      if (haReservaAguardando) {
        throw new ProblemError("reserva-ativa-impede-renovacao", {
          detail: "Há alunos na fila de espera desta obra; devolva o exemplar sem renovar.",
        });
      }

      const renovado = Emprestimo.reconstituir(emprestimoProps).renovar(prepared.novaDataPrevista, input.versao);
      const salvo = await repo.atualizarEmprestimoComVersao(renovado.props, input.versao);

      emit({
        action: "emprestimo.renovado",
        resourceType: "emprestimo",
        resourceId: salvo.id,
        changes: {
          dataPrevista: { antes: emprestimoProps.dataPrevista, depois: salvo.dataPrevista },
          quantidadeRenovacoes: salvo.quantidadeRenovacoes,
        },
      });

      return paraEmprestimoDto(salvo, {
        codigoDeBarras: exemplarProps.codigoDeBarras,
        tituloObra: prepared.tituloObra,
        matriculaAluno: alunoProps.matricula,
      });
    },
  };
}
