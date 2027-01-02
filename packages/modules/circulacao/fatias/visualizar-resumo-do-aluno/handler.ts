// Caso de uso circulacao.visualizar-resumo-do-aluno (spec 003 História 5 [5.4], RF-05).
import type { EmprestimoDto, MultaDto, ReservaDto, ResumoDoAlunoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { type AlunoProps, LIMITE_DE_EMPRESTIMOS_DO_ALUNO } from "../../dominio/aluno.ts";
import type { EmprestimoProps } from "../../dominio/emprestimo.ts";
import type { ExemplarProps } from "../../dominio/exemplar.ts";
import type { MultaProps } from "../../dominio/multa.ts";
import { Matricula } from "../../dominio/objetos-de-valor.ts";
import { type AlunoDaSecretaria, CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import type { ReservaProps } from "../../dominio/reserva.ts";
import {
  type CirculacaoDeps,
  paraEmprestimoDto,
  paraMultaDto,
  paraReservaDto,
  resolveClock,
  resolveRepoFactory,
} from "../compartilhado.ts";

export interface VisualizarResumoDoAlunoQuery {
  readonly matricula: string;
}

export type ResumoDoAlunoPreparado =
  | {
      readonly existeLocalmente: true;
      readonly aluno: AlunoProps;
      readonly emprestimosAtivos: readonly { readonly emprestimo: EmprestimoProps; readonly exemplar: ExemplarProps }[];
      readonly reservas: readonly ReservaProps[];
      readonly multas: readonly MultaProps[];
      readonly exemplaresPorId: ReadonlyMap<string, ExemplarProps>;
      readonly titulosPorObraId: ReadonlyMap<string, string>;
    }
  | {
      readonly existeLocalmente: false;
      readonly alunoDaSecretaria: AlunoDaSecretaria;
    };

export function criarVisualizarResumoDoAlunoHandler(
  deps: CirculacaoDeps,
): UseCase<VisualizarResumoDoAlunoQuery, ResumoDoAlunoDto, ResumoDoAlunoPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.visualizar-resumo-do-aluno",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria", "aluno"],
    authorize: (input, principal) => {
      if (principal.role === "bibliotecaria") return true;
      if (!principal.matriculaAluno) return false;
      return Matricula.de(input.matricula).valor === principal.matriculaAluno;
    },
    prepare: async ({ input, read }) => {
      const matricula = Matricula.de(input.matricula);
      const dadosLocais = await read(CIRCULACAO_SCOPE, async (trx) => {
        const repo = repositoryFor(trx);
        const aluno = await repo.buscarAlunoPorMatricula(matricula);
        if (!aluno) return null;

        const [emprestimos, reservas, multas] = await Promise.all([
          repo.listarEmprestimosAtivosPorAluno(aluno.id),
          repo.listarReservasPorAluno(aluno.id),
          repo.listarMultasPorAluno(aluno.id),
        ]);

        const exemplarIds = new Set<string>();
        for (const emprestimo of emprestimos) exemplarIds.add(emprestimo.exemplarId);
        for (const reserva of reservas) {
          if (reserva.exemplarAtribuidoId) exemplarIds.add(reserva.exemplarAtribuidoId);
        }
        const exemplares = await repo.buscarExemplaresPorIds([...exemplarIds]);
        const exemplaresPorId = new Map(exemplares.map((exemplar) => [exemplar.id, exemplar]));
        const emprestimosAtivos = emprestimos.map((emprestimo) => {
          const exemplar = exemplaresPorId.get(emprestimo.exemplarId);
          if (!exemplar) {
            throw new ProblemError("internal-error", { detail: "Registro vinculado ao empréstimo não encontrado." });
          }
          return { emprestimo, exemplar };
        });

        return { aluno, emprestimosAtivos, reservas, multas, exemplaresPorId };
      });

      if (!dadosLocais) {
        const alunoDaSecretaria = await deps.secretaria.buscarPorMatricula(matricula);
        if (!alunoDaSecretaria) {
          throw new ProblemError("not-found", {
            detail: `Aluno com matrícula '${matricula.valor}' não encontrado.`,
          });
        }
        return { existeLocalmente: false, alunoDaSecretaria };
      }

      const obraIds = new Set<string>();
      for (const { exemplar } of dadosLocais.emprestimosAtivos) obraIds.add(exemplar.obraId);
      for (const reserva of dadosLocais.reservas) obraIds.add(reserva.obraId);
      const obras = await deps.acervo.buscarObrasPorIds([...obraIds]);
      const titulosPorObraId = new Map<string, string>();
      for (const [id, resumo] of obras) {
        titulosPorObraId.set(id, resumo.titulo);
      }

      return {
        existeLocalmente: true,
        ...dadosLocais,
        titulosPorObraId,
      };
    },
    handle: async ({ trx, prepared }) => {
      if (!prepared.existeLocalmente) {
        const aluno = await repositoryFor(trx).sincronizarAlunoDaSecretaria(prepared.alunoDaSecretaria, clock.nowIso());
        return {
          id: aluno.id,
          matricula: aluno.matricula.valor,
          nome: aluno.nome,
          email: aluno.email.valor,
          quantidadeEmprestimosAtivos: 0,
          limiteEmprestimos: LIMITE_DE_EMPRESTIMOS_DO_ALUNO,
          emprestimosAtivos: [],
          reservas: [],
          multas: [],
        };
      }

      const emprestimosAtivos: EmprestimoDto[] = prepared.emprestimosAtivos.map(({ emprestimo, exemplar }) =>
        paraEmprestimoDto(emprestimo, {
          exemplar,
          tituloObra: prepared.titulosPorObraId.get(exemplar.obraId) ?? "Obra não identificada",
          matriculaAluno: prepared.aluno.matricula,
        }),
      );

      const reservas: ReservaDto[] = prepared.reservas.map((reserva) =>
        paraReservaDto(reserva, {
          tituloObra: prepared.titulosPorObraId.get(reserva.obraId) ?? "Obra não identificada",
          matriculaAluno: prepared.aluno.matricula,
          codigoDeBarrasAtribuido: reserva.exemplarAtribuidoId ? (prepared.exemplaresPorId.get(reserva.exemplarAtribuidoId)?.codigoDeBarras ?? null) : null,
        }),
      );

      const multas: MultaDto[] = prepared.multas.map(paraMultaDto);

      return {
        id: prepared.aluno.id,
        matricula: prepared.aluno.matricula.valor,
        nome: prepared.aluno.nome,
        email: prepared.aluno.email.valor,
        quantidadeEmprestimosAtivos: emprestimosAtivos.length,
        limiteEmprestimos: LIMITE_DE_EMPRESTIMOS_DO_ALUNO,
        emprestimosAtivos,
        reservas,
        multas,
      };
    },
  };
}
