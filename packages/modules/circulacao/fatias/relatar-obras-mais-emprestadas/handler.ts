// Caso de uso circulacao.relatar-obras-mais-emprestadas (spec 003 História 10, ADR-0036).
import type { LinhaDeObraMaisEmprestadaDto, RelatorioDeObrasMaisEmprestadasDto } from "@biblioteca/contract";
import { sumColumn, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE, type FiltroDeEmprestimosPorObra } from "../../dominio/ports.ts";
import { type CirculacaoDeps, resolveRepoFactory } from "../compartilhado.ts";

export function criarRelatarObrasMaisEmprestadasHandler(
  deps: CirculacaoDeps,
): UseCase<FiltroDeEmprestimosPorObra, RelatorioDeObrasMaisEmprestadasDto, readonly LinhaDeObraMaisEmprestadaDto[]> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "circulacao.relatar-obras-mais-emprestadas",
    scope: CIRCULACAO_SCOPE,
    readOnly: true,
    allowedRoles: ["bibliotecaria"],
    // A contagem e os títulos são lidos no prepare, um depois do outro: a fachada do Acervo abre a própria transação.
    prepare: async ({ input, read }) => {
      const contagem = await read(CIRCULACAO_SCOPE, (trx) => repositoryFor(trx).contarEmprestimosPorObra(input));
      const obras = await deps.acervo.buscarObrasPorIds(contagem.map((linha) => linha.obraId));
      return contagem
        .map((linha) => ({ ...linha, tituloObra: obras.get(linha.obraId)?.titulo ?? "Obra não identificada" }))
        .sort((a, b) => b.emprestimos - a.emprestimos || a.tituloObra.localeCompare(b.tituloObra, "pt-BR"));
    },
    handle: async ({ input, prepared: linhas }) => ({
      dataInicio: input.dataInicio,
      dataTermino: input.dataTermino,
      situacao: input.situacao ?? null,
      linhas,
      totais: {
        emprestimos: sumColumn(linhas, "emprestimos"),
        renovacoes: sumColumn(linhas, "renovacoes"),
        devolvidosComAtraso: sumColumn(linhas, "devolvidosComAtraso"),
        multasCentavos: sumColumn(linhas, "multasCentavos"),
      },
    }),
  };
}
