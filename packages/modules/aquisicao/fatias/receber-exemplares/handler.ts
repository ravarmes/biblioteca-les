// Caso de uso aquisicao.receber-exemplares (spec 006 História 3 [3.1]-[3.7], RN-10 a RN-12, ADR-0031).
// Nenhuma fachada de outro módulo é chamada dentro da transação (plano 2.3): a consulta à Circulação fica no
// `prepare` e a entrega do evento, no `afterCommit`.
import type { ReceberExemplaresRequest, ReceberExemplaresResultadoDto } from "@biblioteca/contract";
import { ProblemError, type UseCase } from "@biblioteca/core";
import { CodigoDeBarras } from "../../dominio/objetos-de-valor.ts";
import type { LinhaDoRecebimento } from "../../dominio/pedido.ts";
import { AQUISICAO_SCOPE } from "../../infraestrutura/aquisicao-scope.ts";
import {
  type AquisicaoDeps,
  exigirPedido,
  montarExemplaresRecebidosEventV1,
  paraPedidoDto,
  paraRecebimentoDto,
  prepararTitulosDasObras,
  resolveClock,
  resolveRepoFactory,
  type TitulosDasObras,
} from "../compartilhado.ts";

export interface ReceberExemplaresInput extends ReceberExemplaresRequest {
  readonly pedidoId: string;
}

export interface ReceberExemplaresPreparado {
  readonly titulos: TitulosDasObras;
  /** Os exemplares lidos, com o código já normalizado (ADR-0006). */
  readonly linhas: readonly LinhaDoRecebimento[];
}

export function criarReceberExemplaresHandler(
  deps: AquisicaoDeps,
): UseCase<ReceberExemplaresInput, ReceberExemplaresResultadoDto, ReceberExemplaresPreparado> {
  const repositoryFor = resolveRepoFactory(deps);
  const clock = resolveClock(deps);

  return {
    name: "aquisicao.receber-exemplares",
    scope: AQUISICAO_SCOPE,
    allowedRoles: ["bibliotecaria"],
    prepare: async ({ input, read }) => {
      const titulos = await prepararTitulosDasObras(deps, read, input.pedidoId);
      const linhas = input.exemplares.map((exemplar) => ({ itemId: exemplar.itemId, codigoDeBarras: CodigoDeBarras.de(exemplar.codigoDeBarras) }));
      const registrados = await deps.circulacao.buscarCodigosDeBarrasRegistrados(linhas.map((linha) => linha.codigoDeBarras.valor));
      if (registrados.length > 0) {
        throw new ProblemError("codigo-de-barras-ja-cadastrado", {
          detail: `Código(s) de barras já registrado(s) como exemplar na Circulação: ${registrados.join(", ")}.`,
        });
      }
      return { titulos, linhas };
    },
    handle: async ({ input, trx, emit, afterCommit, prepared }) => {
      const repo = repositoryFor(trx);
      const pedido = await exigirPedido(repo, input.pedidoId);
      const jaRecebidos = await repo.buscarCodigosDeBarrasRecebidos(prepared.linhas.map((linha) => linha.codigoDeBarras));
      if (jaRecebidos.length > 0) {
        throw new ProblemError("codigo-de-barras-ja-cadastrado", {
          detail: `Código(s) de barras já recebido(s): ${jaRecebidos.map((codigoDeBarras) => codigoDeBarras.valor).join(", ")}.`,
        });
      }

      const { pedido: recebido, recebimento, evento } = pedido.receber(input.versao, prepared.linhas, clock.nowIso());
      await repo.salvar(recebido, input.versao, recebimento);
      emit({
        action: "pedido.exemplares_recebidos",
        resourceType: "pedido",
        resourceId: recebido.props.id,
        changes: {
          recebimentoId: recebimento.id,
          quantidadeExemplares: recebimento.exemplares.length,
          situacao: recebido.props.situacao,
          versao: recebido.props.versao,
        },
      });
      // Depois do COMMIT a Circulação registra os exemplares e atende a fila (RN-12); se ela falhar, o recebimento fica.
      afterCommit(() => deps.circulacao.tratarExemplaresRecebidos(montarExemplaresRecebidosEventV1(evento)));
      return { recebimento: paraRecebimentoDto(recebimento), pedido: paraPedidoDto(recebido, prepared.titulos) };
    },
  };
}
