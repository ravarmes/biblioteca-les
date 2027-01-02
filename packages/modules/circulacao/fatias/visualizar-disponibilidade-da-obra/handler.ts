// Caso de uso circulacao.visualizar-disponibilidade-da-obra (consulta disponibilidade de exemplares e fila).
import type { DisponibilidadeDaObraDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { type CirculacaoDeps, resolveRepoFactory } from "../compartilhado.ts";

export interface VisualizarDisponibilidadeDaObraQuery {
  readonly obraId: string;
}

export function criarVisualizarDisponibilidadeDaObraHandler(
  deps: CirculacaoDeps,
): UseCase<VisualizarDisponibilidadeDaObraQuery, DisponibilidadeDaObraDto> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "circulacao.visualizar-disponibilidade-da-obra",
    scope: CIRCULACAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria", "aluno"],
    prepare: async ({ input }) => {
      const obra = await deps.acervo.buscarObra(input.obraId);
      if (!obra) {
        throw new ProblemError("not-found", { detail: "Obra não encontrada no catálogo." });
      }
      return undefined;
    },
    handle: async ({ input, trx }) => {
      const contagem = await repositoryFor(trx).contarPorObra(input.obraId);
      const totalExemplares = contagem.exemplaresDisponiveis + contagem.exemplaresEmprestados + contagem.exemplaresReservados + contagem.exemplaresBaixados;
      const podeReservar = contagem.exemplaresDisponiveis === 0 && totalExemplares - contagem.exemplaresBaixados > 0;
      return {
        obraId: input.obraId,
        totalExemplares,
        exemplaresDisponiveis: contagem.exemplaresDisponiveis,
        exemplaresEmprestados: contagem.exemplaresEmprestados,
        exemplaresReservados: contagem.exemplaresReservados,
        exemplaresBaixados: contagem.exemplaresBaixados,
        reservasAguardando: contagem.reservasAguardando,
        podeReservar,
      };
    },
  };
}
