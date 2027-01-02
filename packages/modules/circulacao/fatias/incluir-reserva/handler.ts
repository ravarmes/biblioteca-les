// Caso de uso circulacao.incluir-reserva (spec 003 História 3 [3.1]-[3.2], RF-03, RN-07).
import type { ReservaDto, IncluirReservaRequest } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Matricula } from "../../dominio/objetos-de-valor.ts";
import { type AlunoDaSecretaria, CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { Reserva } from "../../dominio/reserva.ts";
import { exigirAlunoComMatriculaAtiva } from "../../infraestrutura/tradutor-da-secretaria.ts";
import { type CirculacaoDeps, paraReservaDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface IncluirReservaPreparado {
  readonly alunoDaSecretaria: AlunoDaSecretaria;
  readonly tituloObra: string;
}

export function criarIncluirReservaHandler(
  deps: CirculacaoDeps,
): UseCase<IncluirReservaRequest, ReservaDto, IncluirReservaPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.incluir-reserva",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria", "aluno"],
    authorize: (input, principal) => {
      if (principal.role === "bibliotecaria") return true;
      if (!principal.matriculaAluno) return false;
      return !input.matriculaAluno || Matricula.de(input.matriculaAluno).valor === principal.matriculaAluno;
    },
    prepare: async ({ input, principal }) => {
      const matriculaAlvo =
        principal?.role === "aluno" ? principal.matriculaAluno : input.matriculaAluno;

      if (!matriculaAlvo) {
        throw new ProblemError("validation-error", {
          detail: "Informe a matrícula do aluno para registrar a reserva.",
          errors: [{ field: "matriculaAluno", message: "matrícula obrigatória" }],
        });
      }

      const obra = await deps.acervo.buscarObra(input.obraId);
      if (!obra) {
        throw new ProblemError("not-found", { detail: "Obra não encontrada no catálogo." });
      }

      const alunoDaSecretaria = await exigirAlunoComMatriculaAtiva(
        deps.secretaria,
        Matricula.de(matriculaAlvo),
      );
      return { alunoDaSecretaria, tituloObra: obra.titulo };
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();

      await repo.bloquearFilaDaObra(input.obraId);
      const contagem = await repo.contarPorObra(input.obraId);
      if (contagem.exemplaresDisponiveis > 0) {
        throw new ProblemError("exemplar-disponivel-para-emprestimo", {
          detail: "Há exemplares disponíveis no acervo; faça o empréstimo direto no balcão.",
        });
      }
      if (contagem.exemplaresEmprestados + contagem.exemplaresReservados === 0) {
        throw new ProblemError("situacao-do-exemplar-invalida", {
          detail: "Esta obra não possui exemplares circulantes ativos para reserva.",
        });
      }

      const alunoProps = await repo.sincronizarAlunoDaSecretaria(prepared.alunoDaSecretaria, nowIso);
      const [aluno, jaTemReserva] = await Promise.all([
        repo.carregarAluno(alunoProps.id),
        repo.temReservaAtiva(alunoProps.id, input.obraId),
      ]);
      if (!aluno) {
        throw new ProblemError("internal-error", { detail: "Aluno não encontrado depois da sincronização." });
      }
      aluno.garantirQuePodeReservar(jaTemReserva);

      const reserva = Reserva.criar({
        obraId: input.obraId,
        alunoId: alunoProps.id,
        nowIso,
      });
      const reservaSalva = await repo.inserirReserva(reserva.props);

      emit({
        action: "reserva.criada",
        resourceType: "reserva",
        resourceId: reservaSalva.id,
        changes: {
          obraId: reservaSalva.obraId,
          matriculaAluno: alunoProps.matricula.valor,
          situacao: reservaSalva.situacao,
        },
      });

      return paraReservaDto(reservaSalva, {
        tituloObra: prepared.tituloObra,
        matriculaAluno: alunoProps.matricula,
        codigoDeBarrasAtribuido: null,
      });
    },
  };
}
