// Registro das rotas HTTP do módulo Aquisição (spec 006): sete rotas sob /api/v1/aquisicao/pedidos e um relatório.
import type { ApiRouter, Mediator } from "@biblioteca/core";
import { registrarCancelarPedidoEndpoint } from "./fatias/cancelar-pedido/endpoint.ts";
import type { AquisicaoDeps } from "./fatias/compartilhado.ts";
import { registrarEncerrarPedidoEndpoint } from "./fatias/encerrar-pedido/endpoint.ts";
import { registrarEnviarPedidoEndpoint } from "./fatias/enviar-pedido/endpoint.ts";
import { registrarInserirPedidoEndpoint } from "./fatias/inserir-pedido/endpoint.ts";
import { registrarListarPedidosEndpoint } from "./fatias/listar-pedidos/endpoint.ts";
import { registrarReceberExemplaresEndpoint } from "./fatias/receber-exemplares/endpoint.ts";
import { registrarRelatarComprasPorFornecedorEndpoint } from "./fatias/relatar-compras-por-fornecedor/endpoint.ts";
import { registrarVisualizarPedidoEndpoint } from "./fatias/visualizar-pedido/endpoint.ts";

export type { AquisicaoDeps } from "./fatias/compartilhado.ts";

export function registrarAquisicaoModule(app: ApiRouter, mediator: Mediator, deps: AquisicaoDeps): void {
  registrarInserirPedidoEndpoint(app, mediator, deps);
  registrarListarPedidosEndpoint(app, mediator, deps);
  registrarVisualizarPedidoEndpoint(app, mediator, deps);
  registrarEnviarPedidoEndpoint(app, mediator, deps);
  registrarReceberExemplaresEndpoint(app, mediator, deps);
  registrarCancelarPedidoEndpoint(app, mediator, deps);
  registrarEncerrarPedidoEndpoint(app, mediator, deps);
  registrarRelatarComprasPorFornecedorEndpoint(app, mediator, deps);
}
