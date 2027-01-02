// Registro das rotas HTTP do módulo Circulação (spec 003).
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registrarAtualizarTabelaDeMultaEndpoint } from "./fatias/atualizar-tabela-de-multa/endpoint.ts";
import { registrarCancelarReservaEndpoint } from "./fatias/cancelar-reserva/endpoint.ts";
import type { CirculacaoDeps } from "./fatias/compartilhado.ts";
import { registrarExcluirEmprestimoEndpoint } from "./fatias/excluir-emprestimo/endpoint.ts";
import { registrarExcluirExemplarEndpoint } from "./fatias/excluir-exemplar/endpoint.ts";
import { registrarExpirarReservaEndpoint } from "./fatias/expirar-reserva/endpoint.ts";
import { registrarIncluirDevolucaoEndpoint } from "./fatias/incluir-devolucao/endpoint.ts";
import { registrarIncluirEmprestimoEndpoint } from "./fatias/incluir-emprestimo/endpoint.ts";
import { registrarIncluirExemplarEndpoint } from "./fatias/incluir-exemplar/endpoint.ts";
import { registrarIncluirReservaEndpoint } from "./fatias/incluir-reserva/endpoint.ts";
import { registrarListarExemplaresEndpoint } from "./fatias/listar-exemplares/endpoint.ts";
import { registrarQuitarMultaEndpoint } from "./fatias/quitar-multa/endpoint.ts";
import { registrarRelatarObrasMaisEmprestadasEndpoint } from "./fatias/relatar-obras-mais-emprestadas/endpoint.ts";
import { registrarRelatarReservasPorAlunoEndpoint } from "./fatias/relatar-reservas-por-aluno/endpoint.ts";
import { registrarRenovarEmprestimoEndpoint } from "./fatias/renovar-emprestimo/endpoint.ts";
import { registrarRetirarExemplarReservadoEndpoint } from "./fatias/retirar-exemplar-reservado/endpoint.ts";
import { registrarVisualizarDisponibilidadeDaObraEndpoint } from "./fatias/visualizar-disponibilidade-da-obra/endpoint.ts";
import { registrarVisualizarResumoDoAlunoEndpoint } from "./fatias/visualizar-resumo-do-aluno/endpoint.ts";
import { registrarVisualizarTabelaDeMultaEndpoint } from "./fatias/visualizar-tabela-de-multa/endpoint.ts";

export type { CirculacaoDeps } from "./fatias/compartilhado.ts";

export function registrarCirculacaoModule(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  registrarListarExemplaresEndpoint(app, mediator, deps);
  registrarIncluirExemplarEndpoint(app, mediator, deps);
  registrarExcluirExemplarEndpoint(app, mediator, deps);
  registrarVisualizarDisponibilidadeDaObraEndpoint(app, mediator, deps);
  registrarIncluirEmprestimoEndpoint(app, mediator, deps);
  registrarRenovarEmprestimoEndpoint(app, mediator, deps);
  registrarIncluirDevolucaoEndpoint(app, mediator, deps);
  registrarExcluirEmprestimoEndpoint(app, mediator, deps);
  registrarIncluirReservaEndpoint(app, mediator, deps);
  registrarRetirarExemplarReservadoEndpoint(app, mediator, deps);
  registrarExpirarReservaEndpoint(app, mediator, deps);
  registrarCancelarReservaEndpoint(app, mediator, deps);
  registrarQuitarMultaEndpoint(app, mediator, deps);
  registrarVisualizarTabelaDeMultaEndpoint(app, mediator, deps);
  registrarAtualizarTabelaDeMultaEndpoint(app, mediator, deps);
  registrarVisualizarResumoDoAlunoEndpoint(app, mediator, deps);
  registrarRelatarReservasPorAlunoEndpoint(app, mediator, deps);
  registrarRelatarObrasMaisEmprestadasEndpoint(app, mediator, deps);
}
