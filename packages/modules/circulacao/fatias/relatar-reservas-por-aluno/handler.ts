// Caso de uso circulacao.relatar-reservas-por-aluno (spec 003 História 9, ADR-0036).
import type { RelatorioDeReservasPorAlunoDto } from "@biblioteca/contract";
import { sumColumn, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE, type FiltroDeReservasPorAluno } from "../../dominio/ports.ts";
import { type CirculacaoDeps, resolveRepoFactory } from "../compartilhado.ts";

export function criarRelatarReservasPorAlunoHandler(
  deps: CirculacaoDeps,
): UseCase<FiltroDeReservasPorAluno, RelatorioDeReservasPorAlunoDto> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "circulacao.relatar-reservas-por-aluno",
    scope: CIRCULACAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria"],
    handle: async ({ input, trx }) => {
      const contagem = await repositoryFor(trx).contarReservasPorAluno(input);
      const linhas = contagem.sort((a, b) => b.reservas - a.reservas || a.nomeAluno.localeCompare(b.nomeAluno, "pt-BR"));
      return {
        dataInicio: input.dataInicio,
        dataTermino: input.dataTermino,
        situacao: input.situacao ?? null,
        linhas,
        totais: {
          reservas: sumColumn(linhas, "reservas"),
          aguardando: sumColumn(linhas, "aguardando"),
          prontas: sumColumn(linhas, "prontas"),
          concluidas: sumColumn(linhas, "concluidas"),
          expiradas: sumColumn(linhas, "expiradas"),
          canceladas: sumColumn(linhas, "canceladas"),
        },
      };
    },
  };
}
