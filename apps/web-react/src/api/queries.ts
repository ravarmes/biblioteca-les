// Chaves de cache e hooks TanStack Query para toda a API HTTP da Biblioteca.
import type {
  PaginaDeEventosDeAuditoriaDto,
  ExemplarDto,
  PaginaDeExemplaresDto,
  SituacaoDoExemplar,
  CatalogarObraRequest,
  DevAccountList,
  CancelarReservaResultadoDto,
  ExpirarReservaResultadoDto,
  MultaDto,
  TabelaDeMultaDto,
  ReservaDto,
  EmprestarExemplarRequest,
  EmprestimoDto,
  LoginResult,
  PaginaDeAvisosDto,
  ReservarObraRequest,
  AbrirPedidoRequest,
  Principal,
  PedidoDto,
  PaginaDePedidosDto,
  SituacaoDoPedido,
  ReceberExemplaresRequest,
  ReceberExemplaresResultadoDto,
  CadastrarExemplarRequest,
  DevolverExemplarResultadoDto,
  ResumoDoAlunoDto,
  AtualizarTabelaDeMultaRequest,
  AtualizarObraRequest,
  CancelarEmprestimoRequest,
  CancelarEmprestimoResultadoDto,
  RelatorioDeComprasPorFornecedorDto,
  RelatorioDeObrasMaisEmprestadasDto,
  RelatorioDeReservasPorAlunoDto,
  RetirarExemplarReservadoResultadoDto,
  DisponibilidadeDaObraDto,
  ObraDto,
  PaginaDeObrasDto,
} from "@biblioteca/contract";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiProblemError, apiRequest, buildQueryString } from "./http.ts";

/** O que cada relatório devolve (ADR-0036); a chave é o fim da rota dele. */
export interface RelatorioGerado {
  readonly "reservas-por-aluno": RelatorioDeReservasPorAlunoDto;
  readonly "obras-mais-emprestadas": RelatorioDeObrasMaisEmprestadasDto;
  readonly "compras-por-fornecedor": RelatorioDeComprasPorFornecedorDto;
}
export type NomeDoRelatorio = keyof RelatorioGerado;
export const NOMES_DOS_RELATORIOS = ["reservas-por-aluno", "obras-mais-emprestadas", "compras-por-fornecedor"] as const;

export interface FiltroDoRelatorio {
  readonly dataInicio: string;
  readonly dataTermino: string;
  /** Vazio é todas as situações. */
  readonly situacao: string;
}

export const queryKeys = {
  me: ["auth", "me"] as const,
  devAccounts: ["auth", "dev-accounts"] as const,
  obras: (q?: string, assunto?: string, cursor?: string) => ["acervo", "obras", { q, assunto, cursor }] as const,
  disponibilidadeDaObra: (obraId: string) => ["circulacao", "disponibilidade", obraId] as const,
  exemplares: (obraId?: string, situacao?: SituacaoDoExemplar, cursor?: string) => ["circulacao", "exemplares", { obraId, situacao, cursor }] as const,
  resumoDoAluno: (matricula: string) => ["circulacao", "resumo-do-aluno", matricula] as const,
  avisos: (matriculaAluno?: string, cursor?: string) => ["avisos", { matriculaAluno, cursor }] as const,
  tabelaDeMulta: ["circulacao", "tabela-de-multa"] as const,
  pedidos: (situacao?: SituacaoDoPedido) => ["aquisicao", "pedidos", { situacao }] as const,
  relatorio: (nome: NomeDoRelatorio, filtro: FiltroDoRelatorio | null) => ["relatorios", nome, filtro] as const,
  eventosDeAuditoria: (filters: Record<string, string | undefined>) => ["auditoria", "eventos", filters] as const,
};

export function useCurrentUser() {
  return useQuery<Principal | null>({
    queryKey: queryKeys.me,
    queryFn: async () => {
      try {
        return await apiRequest<Principal>("/api/v1/auth/me");
      } catch (err) {
        if (err instanceof ApiProblemError && err.isUnauthenticated) {
          return null;
        }
        throw err;
      }
    },
    retry: (count, error) => !(error instanceof ApiProblemError && error.isUnauthenticated) && count < 1,
  });
}

export function useDevAccounts() {
  return useQuery({
    queryKey: queryKeys.devAccounts,
    queryFn: () => apiRequest<DevAccountList>("/api/v1/auth/dev-accounts"),
    retry: false,
  });
}

export function useLoginMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) =>
      apiRequest<LoginResult>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),
    onSuccess: (res) => {
      qc.removeQueries({
        predicate: (query) => !(query.queryKey[0] === "auth" && query.queryKey[1] === "me"),
      });
      qc.setQueryData<Principal | null>(queryKeys.me, res.principal);
      void qc.invalidateQueries({
        predicate: (query) => !(query.queryKey[0] === "auth" && query.queryKey[1] === "me"),
      });
    },
  });
}

export function useLogoutMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        return await apiRequest<{ ok: boolean }>("/api/v1/auth/logout", { method: "POST" });
      } catch (err) {
        if (err instanceof ApiProblemError && err.isUnauthenticated) {
          return { ok: true };
        }
        throw err;
      }
    },
    onSuccess: async () => {
      await qc.cancelQueries();
      qc.setQueryData<Principal | null>(queryKeys.me, null);
      qc.removeQueries({
        predicate: (query) => !(query.queryKey[0] === "auth" && query.queryKey[1] === "me"),
      });
    },
  });
}

export function useBuscarObras(params: { q?: string; assunto?: string; limit?: number; cursor?: string }) {
  return useQuery({
    queryKey: queryKeys.obras(params.q, params.assunto, params.cursor),
    queryFn: () =>
      apiRequest<PaginaDeObrasDto>(
        `/api/v1/acervo/obras${buildQueryString({
          q: params.q,
          assunto: params.assunto,
          limit: params.limit ?? 20,
          cursor: params.cursor,
        })}`,
      ),
  });
}

export function useDisponibilidadeDaObra(obraId: string) {
  return useQuery({
    queryKey: queryKeys.disponibilidadeDaObra(obraId),
    queryFn: () => apiRequest<DisponibilidadeDaObraDto>(`/api/v1/circulacao/obras/${obraId}/disponibilidade`),
    enabled: Boolean(obraId),
  });
}

export function useCatalogarObraMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CatalogarObraRequest) =>
      apiRequest<ObraDto>("/api/v1/acervo/obras", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["acervo", "obras"] });
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useAtualizarObraMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ obraId, ...body }: AtualizarObraRequest & { obraId: string }) =>
      apiRequest<ObraDto>(`/api/v1/acervo/obras/${obraId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["acervo", "obras"] });
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useListarExemplares(params: { obraId?: string; situacao?: SituacaoDoExemplar; limit?: number; cursor?: string }) {
  return useQuery({
    queryKey: queryKeys.exemplares(params.obraId, params.situacao, params.cursor),
    queryFn: () =>
      apiRequest<PaginaDeExemplaresDto>(
        `/api/v1/circulacao/exemplares${buildQueryString({
          obraId: params.obraId,
          situacao: params.situacao,
          limit: params.limit ?? 30,
          cursor: params.cursor,
        })}`,
      ),
  });
}

export function useCadastrarExemplarMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CadastrarExemplarRequest) =>
      apiRequest<ExemplarDto>("/api/v1/circulacao/exemplares", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (_, vars) => {
      void qc.invalidateQueries({ queryKey: ["circulacao", "exemplares"] });
      void qc.invalidateQueries({ queryKey: queryKeys.disponibilidadeDaObra(vars.obraId) });
    },
  });
}

export function useDarBaixaEmExemplarMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ exemplarId, versao }: { exemplarId: string; versao: number }) =>
      apiRequest<ExemplarDto>(`/api/v1/circulacao/exemplares/${exemplarId}/dar-baixa`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useEmprestarExemplarMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: EmprestarExemplarRequest) =>
      apiRequest<EmprestimoDto>("/api/v1/circulacao/emprestimos", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useDevolverExemplarMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (codigoDeBarras: string) =>
      apiRequest<DevolverExemplarResultadoDto>("/api/v1/circulacao/devolucoes", {
        method: "POST",
        body: JSON.stringify({ codigoDeBarras }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
      void qc.invalidateQueries({ queryKey: ["avisos"] });
      void qc.invalidateQueries({ queryKey: ["auditoria"] });
    },
  });
}

export function useRenovarEmprestimoMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ emprestimoId, versao }: { emprestimoId: string; versao: number }) =>
      apiRequest<EmprestimoDto>(`/api/v1/circulacao/emprestimos/${emprestimoId}/renovar`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useCancelarEmprestimoMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ emprestimoId, ...body }: CancelarEmprestimoRequest & { emprestimoId: string }) =>
      apiRequest<CancelarEmprestimoResultadoDto>(`/api/v1/circulacao/emprestimos/${emprestimoId}/cancelar`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
      void qc.invalidateQueries({ queryKey: ["avisos"] });
      void qc.invalidateQueries({ queryKey: ["auditoria"] });
    },
    // Outro balcão já encerrou o empréstimo: a lista na tela está velha. No conflito de versão, quem recarrega é a bibliotecária.
    onError: (error) => {
      if (error instanceof ApiProblemError && error.code === "sem-emprestimo-ativo") {
        void qc.invalidateQueries({ queryKey: ["circulacao"] });
      }
    },
  });
}

export function useReservarObraMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ReservarObraRequest) =>
      apiRequest<ReservaDto>("/api/v1/circulacao/reservas", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (_, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.disponibilidadeDaObra(vars.obraId) });
      void qc.invalidateQueries({ queryKey: ["circulacao", "resumo-do-aluno"] });
    },
  });
}

export function useRetirarExemplarReservadoMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reservaId, versao }: { reservaId: string; versao: number }) =>
      apiRequest<RetirarExemplarReservadoResultadoDto>(`/api/v1/circulacao/reservas/${reservaId}/retirar`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useExpirarReservaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reservaId, versao }: { reservaId: string; versao: number }) =>
      apiRequest<ExpirarReservaResultadoDto>(`/api/v1/circulacao/reservas/${reservaId}/expirar`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
      void qc.invalidateQueries({ queryKey: ["avisos"] });
    },
  });
}

export function useCancelarReservaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reservaId, versao }: { reservaId: string; versao: number }) =>
      apiRequest<CancelarReservaResultadoDto>(`/api/v1/circulacao/reservas/${reservaId}/cancelar`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
      void qc.invalidateQueries({ queryKey: ["avisos"] });
    },
    // A reserva já foi encerrada em outra tela: a lista está velha.
    onError: (error) => {
      if (error instanceof ApiProblemError && error.code === "situacao-do-exemplar-invalida") {
        void qc.invalidateQueries({ queryKey: ["circulacao"] });
      }
    },
  });
}

export function useQuitarMultaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ multaId, versao }: { multaId: string; versao: number }) =>
      apiRequest<MultaDto>(`/api/v1/circulacao/multas/${multaId}/quitar`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
    },
  });
}

export function useResumoDoAluno(matricula: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.resumoDoAluno(matricula ?? ""),
    queryFn: () =>
      apiRequest<ResumoDoAlunoDto>(
        `/api/v1/circulacao/alunos/${encodeURIComponent(matricula!)}/resumo`,
      ),
    enabled: Boolean(matricula && matricula.trim().length >= 3),
    retry: false,
  });
}

export function useListarAvisos(params: { matriculaAluno?: string; limit?: number; cursor?: string }) {
  return useQuery({
    queryKey: queryKeys.avisos(params.matriculaAluno, params.cursor),
    queryFn: () =>
      apiRequest<PaginaDeAvisosDto>(
        `/api/v1/avisos${buildQueryString({
          matriculaAluno: params.matriculaAluno,
          limit: params.limit ?? 20,
          cursor: params.cursor,
        })}`,
      ),
  });
}

export function useTabelaDeMulta() {
  return useQuery({
    queryKey: queryKeys.tabelaDeMulta,
    queryFn: () => apiRequest<TabelaDeMultaDto>("/api/v1/circulacao/tabela-de-multa"),
  });
}

export function useAtualizarTabelaDeMultaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AtualizarTabelaDeMultaRequest) =>
      apiRequest<TabelaDeMultaDto>("/api/v1/circulacao/tabela-de-multa", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: (atualizado) => {
      qc.setQueryData(queryKeys.tabelaDeMulta, atualizado);
      void qc.invalidateQueries({ queryKey: ["auditoria"] });
    },
  });
}

export function useEventosDeAuditoria(filters: { acao?: string; resultado?: string; cursor?: string; limit?: number }) {
  return useQuery({
    queryKey: queryKeys.eventosDeAuditoria({ acao: filters.acao, resultado: filters.resultado, cursor: filters.cursor }),
    queryFn: () =>
      apiRequest<PaginaDeEventosDeAuditoriaDto>(
        `/api/v1/eventos-de-auditoria${buildQueryString({
          acao: filters.acao,
          resultado: filters.resultado,
          limit: filters.limit ?? 20,
          cursor: filters.cursor,
        })}`,
      ),
  });
}

// --- Aquisição (spec 006): pedidos de compra e recebimento de exemplares ---

const PEDIDOS_URL = "/api/v1/aquisicao/pedidos";

/** Lista paginada por cursor: cada página nova é acrescentada às anteriores (`data.pages`), não as substitui. */
export function useListarPedidos(params: { situacao?: SituacaoDoPedido; limit?: number }) {
  return useInfiniteQuery({
    queryKey: queryKeys.pedidos(params.situacao),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      apiRequest<PaginaDePedidosDto>(
        `${PEDIDOS_URL}${buildQueryString({
          situacao: params.situacao,
          limit: params.limit ?? 20,
          cursor: pageParam,
        })}`,
      ),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export function useAbrirPedidoMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AbrirPedidoRequest) =>
      apiRequest<PedidoDto>(PEDIDOS_URL, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["aquisicao"] });
    },
  });
}

/** `enviar`, `cancelar` e `encerrar` têm o mesmo corpo (`{ versao }`) e a mesma resposta: o pedido atualizado. */
function useAcaoDoPedidoMutation(acao: "enviar" | "cancelar" | "encerrar") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ pedidoId, versao }: { pedidoId: string; versao: number }) =>
      apiRequest<PedidoDto>(`${PEDIDOS_URL}/${pedidoId}/${acao}`, {
        method: "POST",
        body: JSON.stringify({ versao }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["aquisicao"] });
    },
  });
}

export const useEnviarPedidoMutation = () => useAcaoDoPedidoMutation("enviar");
export const useCancelarPedidoMutation = () => useAcaoDoPedidoMutation("cancelar");
export const useEncerrarPedidoMutation = () => useAcaoDoPedidoMutation("encerrar");

export function useReceberExemplaresMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ pedidoId, ...body }: ReceberExemplaresRequest & { pedidoId: string }) =>
      apiRequest<ReceberExemplaresResultadoDto>(`${PEDIDOS_URL}/${pedidoId}/recebimentos`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      // O recebimento cadastra exemplares na Circulação, atende a fila de reservas e dispara avisos.
      void qc.invalidateQueries({ queryKey: ["aquisicao"] });
      void qc.invalidateQueries({ queryKey: ["circulacao"] });
      void qc.invalidateQueries({ queryKey: ["avisos"] });
    },
  });
}

/** Só busca depois do primeiro "Gerar" (`filtro` nulo até lá), e cada "Gerar" lê os dados de agora. */
export function useRelatorio<Nome extends NomeDoRelatorio>(nome: Nome, filtro: FiltroDoRelatorio | null) {
  const modulo = nome === "compras-por-fornecedor" ? "aquisicao" : "circulacao";
  return useQuery<RelatorioGerado[Nome]>({
    queryKey: queryKeys.relatorio(nome, filtro),
    enabled: filtro !== null,
    staleTime: 0,
    queryFn: () => apiRequest(`/api/v1/${modulo}/relatorios/${nome}${buildQueryString({ ...filtro })}`),
  });
}
