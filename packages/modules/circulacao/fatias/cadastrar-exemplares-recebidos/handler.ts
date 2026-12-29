// Caso de uso circulacao.cadastrar-exemplares-recebidos (spec 006 História 4, RN-12, RN-13, ADR-0031, ADR-0032).
// Sem rota HTTP: roda pela CirculacaoFacade, depois do COMMIT do recebimento na Aquisição.
import { type ExemplarDto, type ExemplaresRecebidosEventV1, ExemplaresRecebidosEventV1Schema } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { CIRCULACAO_SCOPE } from "../../dominio/ports.ts";
import { cadastrarExemplarNovo, type CirculacaoDeps, paraExemplarDto, resolveClock, resolveRepoFactory } from "../compartilhado.ts";

export interface CadastrarExemplaresRecebidosResultado {
  /** Os exemplares cadastrados agora, na ordem do evento. */
  readonly cadastrados: readonly ExemplarDto[];
  /** Os códigos ignorados porque já pertenciam a um exemplar (reentrega ou cadastro manual antes do evento). */
  readonly codigosDeBarrasIgnorados: readonly string[];
}

export interface CadastrarExemplaresRecebidosPreparado {
  readonly evento: ExemplaresRecebidosEventV1;
  readonly titulos: ReadonlyMap<string, string>;
}

export function criarCadastrarExemplaresRecebidosHandler(
  deps: CirculacaoDeps,
): UseCase<ExemplaresRecebidosEventV1, CadastrarExemplaresRecebidosResultado, CadastrarExemplaresRecebidosPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "circulacao.cadastrar-exemplares-recebidos",
    scope: CIRCULACAO_SCOPE,
    // O evento chega de outro módulo: é conferido contra o contrato v1 antes de qualquer leitura (ADR-0031).
    prepare: async ({ input }) => {
      const evento = parseInput(ExemplaresRecebidosEventV1Schema, input);
      const obras = await deps.acervo.buscarObrasPorIds(evento.exemplares.map((recebido) => recebido.obraId));
      const titulos = new Map<string, string>();
      for (const [id, resumo] of obras) {
        titulos.set(id, resumo.titulo);
      }
      return { evento, titulos };
    },
    handle: async ({ trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const nowIso = clock.nowIso();
      const { evento } = prepared;

      const cadastrados: ExemplarDto[] = [];
      const codigosDeBarrasIgnorados: string[] = [];
      // Sempre na mesma ordem: dois recebimentos com as mesmas obras não ficam um esperando o outro.
      for (const obraId of [...new Set(evento.exemplares.map((recebido) => recebido.obraId))].sort()) {
        await repo.bloquearFilaDaObra(obraId);
      }
      for (const recebido of evento.exemplares) {
        // Idempotência pelo código de barras (ADR-0006, ADR-0031): quem decide é o `INSERT … ON CONFLICT DO
        // NOTHING`, atômico no banco, então um código que já existe (reentrega, ou cadastro manual que chegou
        // antes, até em paralelo) é ignorado sem erro e sem mexer na fila.
        const tituloObra = prepared.titulos.get(recebido.obraId) ?? "Obra não identificada";
        const result = await cadastrarExemplarNovo(
          { repo, avisos: deps.avisos, afterCommit },
          { obraId: recebido.obraId, codigoDeBarras: recebido.codigoDeBarras, tituloObra },
          nowIso,
          { seAusente: true },
        );
        if (!result) {
          codigosDeBarrasIgnorados.push(recebido.codigoDeBarras);
          continue;
        }
        const { exemplar, reservaAtendida } = result;
        emit({
          action: "exemplar.cadastrado",
          resourceType: "exemplar",
          resourceId: exemplar.id,
          changes: {
            obraId: exemplar.obraId,
            codigoDeBarras: exemplar.codigoDeBarras.valor,
            situacao: exemplar.situacao,
            reservaAtendidaId: reservaAtendida?.id ?? null,
            origem: "aquisicao",
            pedidoId: evento.pedidoId,
            recebimentoId: evento.recebimentoId,
          },
        });
        cadastrados.push(paraExemplarDto(exemplar, tituloObra));
      }

      return { cadastrados, codigosDeBarrasIgnorados };
    },
  };
}
