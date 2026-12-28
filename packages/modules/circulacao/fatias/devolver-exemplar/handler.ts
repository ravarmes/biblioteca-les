// Caso de uso circulacao.devolver-exemplar (spec 003 História 2 [2.1]-[2.4], RN-04..RN-08).
import type { DevolverExemplarRequest, DevolverExemplarResultadoDto, MultaDto, ReservaDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { Emprestimo } from "../../dominio/emprestimo.ts";
import { Exemplar } from "../../dominio/exemplar.ts";
import { Multa } from "../../dominio/multa.ts";
import { CodigoDeBarras, Dinheiro } from "../../dominio/objetos-de-valor.ts";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import {
  type CirculacaoDeps,
  montarExemplarDevolvidoEventV1,
  paraEmprestimoDto,
  paraExemplarDto,
  paraMultaDto,
  paraReservaDto,
  promoverReservaMaisAntiga,
  resolveClock,
  resolveRepoFactory,
  resolveTabelaDeMultaRepoFactory,
} from "../compartilhado.ts";

export interface DevolverExemplarPreparado {
  readonly tituloObra: string;
}

export function criarDevolverExemplarHandler(
  deps: CirculacaoDeps,
): UseCase<DevolverExemplarRequest, DevolverExemplarResultadoDto, DevolverExemplarPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const tabelaDeMultaRepositoryFor = resolveTabelaDeMultaRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.devolver-exemplar",
    scope: CIRCULACAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const codigoDeBarras = CodigoDeBarras.de(input.codigoDeBarras);
      const exemplar = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).buscarExemplarPorCodigoDeBarras(codigoDeBarras));
      if (!exemplar) {
        throw new ProblemError("not-found", {
          detail: `Exemplar com código de barras '${codigoDeBarras.valor}' não encontrado.`,
        });
      }
      const obra = await deps.acervo.buscarObra(exemplar.obraId);
      return { tituloObra: obra?.titulo ?? "Obra não identificada" };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const codigoDeBarras = CodigoDeBarras.de(input.codigoDeBarras);
      const nowIso = clock.nowIso();
      const todayYmd = clock.todayYmd();

      const exemplarProps = await repo.buscarExemplarPorCodigoDeBarras(codigoDeBarras);
      if (!exemplarProps) {
        throw new ProblemError("not-found", {
          detail: `Exemplar com código de barras '${codigoDeBarras.valor}' não encontrado.`,
        });
      }

      if (exemplarProps.situacao !== "emprestado") {
        // Dispara erro padronizado sem-emprestimo-ativo pelo domínio de Exemplar
        Exemplar.reconstituir(exemplarProps).devolver(false, nowIso);
      }

      const emprestimoAtivo = await repo.buscarEmprestimoAtivoPorExemplar(exemplarProps.id);
      if (!emprestimoAtivo) {
        throw new ProblemError("sem-emprestimo-ativo", {
          detail: `Não há empréstimo ativo para o exemplar '${codigoDeBarras.valor}'.`,
        });
      }

      const aluno = await repo.buscarAlunoPorId(emprestimoAtivo.alunoId);
      if (!aluno) {
        throw new ProblemError("internal-error", { detail: "Aluno vinculado ao empréstimo não encontrado." });
      }

      const emprestimoEncerrado = Emprestimo.reconstituir(emprestimoAtivo).encerrar(todayYmd);
      const emprestimoSalvo = await repo.atualizarEmprestimoComVersao(emprestimoEncerrado.props, emprestimoAtivo.versao);

      // A tabela é da própria Circulação (ADR-0035): a mesma transação lê o valor vigente e grava a multa.
      const { valorDiarioCentavos } = await tabelaDeMultaRepositoryFor(trx).obterAtual();
      let multaSalvaDto: MultaDto | null = null;
      const multaOuNulo = Multa.criarSeHouverAtraso({
        alunoId: emprestimoAtivo.alunoId,
        emprestimoId: emprestimoSalvo.id,
        dataPrevistaYmd: emprestimoSalvo.dataPrevista,
        dataDevolucaoYmd: todayYmd,
        valorDiario: Dinheiro.deCentavos(valorDiarioCentavos),
        nowIso,
      });
      if (multaOuNulo) {
        const multaSalva = await repo.inserirMulta(multaOuNulo.props);
        multaSalvaDto = paraMultaDto(multaSalva);
      }

      // O exemplar devolvido vai para a reserva mais antiga da obra, se houver (RN-07); senão volta ao acervo.
      const promovida = await promoverReservaMaisAntiga(repo, exemplarProps.obraId, exemplarProps.id, nowIso);
      const exemplarAtualizado = Exemplar.reconstituir(exemplarProps).devolver(promovida !== null, nowIso);
      const exemplarSalvo = await repo.atualizarExemplarComVersao(exemplarAtualizado.props, exemplarProps.versao);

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
        action: "exemplar.devolvido",
        resourceType: "exemplar",
        resourceId: exemplarSalvo.id,
        changes: {
          codigoDeBarras: exemplarSalvo.codigoDeBarras.valor,
          emprestimoId: emprestimoSalvo.id,
          situacaoExemplar: exemplarSalvo.situacao,
          valorMultaCentavos: multaSalvaDto?.valorCentavos ?? null,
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
        multa: multaSalvaDto,
        reservaAtendida: reservaSalvaDto,
      };
    },
  };
}
