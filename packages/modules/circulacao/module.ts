// Registro das rotas HTTP do módulo Circulação (spec 003).
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registrarAtualizarTabelaDeMultaEndpoint } from "./fatias/atualizar-tabela-de-multa/endpoint.ts";
import { registrarCadastrarExemplarEndpoint } from "./fatias/cadastrar-exemplar/endpoint.ts";
import { registrarCancelarEmprestimoEndpoint } from "./fatias/cancelar-emprestimo/endpoint.ts";
import { registrarCancelarReservaEndpoint } from "./fatias/cancelar-reserva/endpoint.ts";
import type { CirculacaoDeps } from "./fatias/compartilhado.ts";
import { registrarConsultarDisponibilidadeDaObraEndpoint } from "./fatias/consultar-disponibilidade-da-obra/endpoint.ts";
import { registrarConsultarResumoDoAlunoEndpoint } from "./fatias/consultar-resumo-do-aluno/endpoint.ts";
import { registrarConsultarTabelaDeMultaEndpoint } from "./fatias/consultar-tabela-de-multa/endpoint.ts";
import { registrarDarBaixaEmExemplarEndpoint } from "./fatias/dar-baixa-em-exemplar/endpoint.ts";
import { registrarDevolverExemplarEndpoint } from "./fatias/devolver-exemplar/endpoint.ts";
import { registrarEmprestarExemplarEndpoint } from "./fatias/emprestar-exemplar/endpoint.ts";
import { registrarExpirarReservaEndpoint } from "./fatias/expirar-reserva/endpoint.ts";
import { registrarListarExemplaresEndpoint } from "./fatias/listar-exemplares/endpoint.ts";
import { registrarQuitarMultaEndpoint } from "./fatias/quitar-multa/endpoint.ts";
import { registrarRelatarObrasMaisEmprestadasEndpoint } from "./fatias/relatar-obras-mais-emprestadas/endpoint.ts";
import { registrarRelatarReservasPorAlunoEndpoint } from "./fatias/relatar-reservas-por-aluno/endpoint.ts";
import { registrarRenovarEmprestimoEndpoint } from "./fatias/renovar-emprestimo/endpoint.ts";
import { registrarReservarObraEndpoint } from "./fatias/reservar-obra/endpoint.ts";
import { registrarRetirarExemplarReservadoEndpoint } from "./fatias/retirar-exemplar-reservado/endpoint.ts";

export type { CirculacaoDeps } from "./fatias/compartilhado.ts";

export function registrarCirculacaoModule(app: ApiRouter, mediator: Mediator, deps: CirculacaoDeps): void {
  registrarListarExemplaresEndpoint(app, mediator, deps);
  registrarCadastrarExemplarEndpoint(app, mediator, deps);
  registrarDarBaixaEmExemplarEndpoint(app, mediator, deps);
  registrarConsultarDisponibilidadeDaObraEndpoint(app, mediator, deps);
  registrarEmprestarExemplarEndpoint(app, mediator, deps);
  registrarRenovarEmprestimoEndpoint(app, mediator, deps);
  registrarDevolverExemplarEndpoint(app, mediator, deps);
  registrarCancelarEmprestimoEndpoint(app, mediator, deps);
  registrarReservarObraEndpoint(app, mediator, deps);
  registrarRetirarExemplarReservadoEndpoint(app, mediator, deps);
  registrarExpirarReservaEndpoint(app, mediator, deps);
  registrarCancelarReservaEndpoint(app, mediator, deps);
  registrarQuitarMultaEndpoint(app, mediator, deps);
  registrarConsultarTabelaDeMultaEndpoint(app, mediator, deps);
  registrarAtualizarTabelaDeMultaEndpoint(app, mediator, deps);
  registrarConsultarResumoDoAlunoEndpoint(app, mediator, deps);
  registrarRelatarReservasPorAlunoEndpoint(app, mediator, deps);
  registrarRelatarObrasMaisEmprestadasEndpoint(app, mediator, deps);
}
