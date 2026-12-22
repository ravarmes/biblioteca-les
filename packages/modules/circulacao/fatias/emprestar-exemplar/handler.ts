// Caso de uso circulacao.emprestar-exemplar (spec 003 História 1 [1.1]-[1.6], RN-01, RN-02, RN-03, ACL + Conformista).
// Pelo agregado Aluno: busca o Aluno inteiro (com os empréstimos ativos e as multas pendentes), pede
// à raiz (`aluno.tomarEmprestado`), que confere as regras e abre o empréstimo, e grava o Aluno inteiro, só se a
// versão ainda for a lida (duas requisições ao mesmo tempo: a segunda recebe `version-conflict`).
import type { EmprestarExemplarRequest, EmprestimoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Exemplar } from "../../dominio/exemplar.ts";
import { CodigoDeBarras, Matricula } from "../../dominio/objetos-de-valor.ts";
import { type AlunoDaSecretaria, CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { exigirAlunoComMatriculaAtiva } from "../../infraestrutura/tradutor-da-secretaria.ts";
import { type CirculacaoDeps, paraEmprestimoDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface EmprestarExemplarPreparado {
  readonly alunoDaSecretaria: AlunoDaSecretaria;
  readonly dataEmprestimo: string;
  readonly dataPrevista: string;
  readonly tituloObra: string;
}

export function criarEmprestarExemplarHandler(
  deps: CirculacaoDeps,
): UseCase<EmprestarExemplarRequest, EmprestimoDto, EmprestarExemplarPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.emprestar-exemplar",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const matricula = Matricula.de(input.matriculaAluno);
      const codigoDeBarras = CodigoDeBarras.de(input.codigoDeBarras);

      const alunoDaSecretaria = await exigirAlunoComMatriculaAtiva(deps.secretaria, matricula);
      const calendario = await deps.calendario.obterCalendario();
      const dataEmprestimo = clock.todayYmd();
      const dataPrevista = calendario.calcularDataPrevista(dataEmprestimo);

      const exemplar = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarExemplarPorCodigoDeBarras(codigoDeBarras));
      if (!exemplar) {
        throw new ProblemError("not-found", {
          detail: `Exemplar com código de barras '${codigoDeBarras.valor}' não encontrado.`,
        });
      }
      const obra = await deps.acervo.buscarObra(exemplar.obraId);
      return {
        alunoDaSecretaria,
        dataEmprestimo,
        dataPrevista,
        tituloObra: obra?.titulo ?? "Obra não identificada",
      };
    },
    handle: async ({ input, trx, emit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();
      const codigoDeBarras = CodigoDeBarras.de(input.codigoDeBarras);

      // 1. Busca o Aluno inteiro: o aluno (sincronizado com a Secretaria), os empréstimos ativos e as multas.
      const sincronizado = await repo.sincronizarAlunoDaSecretaria(prepared.alunoDaSecretaria, nowIso);
      const aluno = await repo.carregarAluno(sincronizado.id);
      if (!aluno) {
        throw new ProblemError("internal-error", { detail: "Aluno não encontrado depois da sincronização." });
      }
      const alunoProps = aluno.props;

      const exemplarProps = await repo.buscarExemplarPorCodigoDeBarras(codigoDeBarras);
      if (!exemplarProps) {
        throw new ProblemError("not-found", {
          detail: `Exemplar com código de barras '${codigoDeBarras.valor}' não encontrado.`,
        });
      }

      // 2. Pede à raiz: multa pendente (RN-01) ou 3 ativos (RN-02) recusam; senão, o empréstimo nasce dentro do Aluno.
      const emprestimoTomado = aluno.tomarEmprestado(
        { exemplarId: exemplarProps.id, obraId: exemplarProps.obraId, dataEmprestimo: prepared.dataEmprestimo, dataPrevista: prepared.dataPrevista },
        nowIso,
      );

      const proximoExemplar = Exemplar.reconstituir(exemplarProps).emprestar(nowIso);
      const exemplarSalvo = await repo.atualizarExemplarComVersao(proximoExemplar.props, exemplarProps.versao);

      // 3. Grava o Aluno inteiro, na mesma transação, só se a versão ainda for a lida.
      await repo.salvarAluno(emprestimoTomado.aluno, alunoProps.versao);
      const emprestimoSalvo = emprestimoTomado.emprestimo.props;

      emit({
        action: "emprestimo.criado",
        resourceType: "emprestimo",
        resourceId: emprestimoSalvo.id,
        changes: {
          codigoDeBarras: exemplarSalvo.codigoDeBarras.valor,
          matriculaAluno: alunoProps.matricula.valor,
          dataPrevista: emprestimoSalvo.dataPrevista,
        },
      });

      return paraEmprestimoDto(emprestimoSalvo, {
        codigoDeBarras: exemplarSalvo.codigoDeBarras,
        tituloObra: prepared.tituloObra,
        matriculaAluno: alunoProps.matricula,
      });
    },
  };
}
