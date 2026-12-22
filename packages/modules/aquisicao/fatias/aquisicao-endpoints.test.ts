// As sete rotas da Aquisição montadas num Hono sem banco nem autenticação real: o papel vem de um cabeçalho de teste.
// Confere a borda HTTP (status, Location, validação Zod, problema RFC 9457) e que as respostas cumprem o contrato.
import {
  PaginaDePedidosSchema,
  PedidoSchema,
  ReceberExemplaresResultadoSchema,
  type ResumoInternoDaObra,
} from "@biblioteca/contract";
import { createApiRouter, installErrorHandlers, newUuidV7, requestIdMiddleware } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { InMemoryPedidoRepository } from "../infraestrutura/in-memory-pedido-repository.ts";
import { FixedClock } from "../testing/fixed-clock.ts";
import { registrarAquisicaoModule } from "../module.ts";
import { FakeCirculacaoFacade } from "../testing/fakes.ts";

function buildApp() {
  const obraA: ResumoInternoDaObra = { id: newUuidV7(), titulo: "Domain-Driven Design", autores: [], assunto: "Arquitetura", isbn: null };
  const circulacao = new FakeCirculacaoFacade();
  const { mediator } = createInMemoryMediator();
  const app = createApiRouter();
  app.use("*", requestIdMiddleware());
  app.use("*", async (c, next) => {
    const role = c.req.header("x-test-role");
    if (role === "bibliotecaria" || role === "aluno") c.set("principal", aPrincipal({ role }));
    await next();
  });
  installErrorHandlers(app);
  registrarAquisicaoModule(app, mediator, {
    acervo: {
      buscarObra: async (id) => (id === obraA.id ? obraA : null),
      buscarObrasPorIds: async (ids) => new Map(ids.filter((id) => id === obraA.id).map((id) => [id, obraA])),
    },
    circulacao,
    clock: new FixedClock("2026-12-21T10:00:00.000Z"),
    repositoryFor: (() => {
      const repo = new InMemoryPedidoRepository();
      return () => repo;
    })(),
  });

  const call = (method: string, path: string, body?: unknown, role: "bibliotecaria" | "aluno" | null = "bibliotecaria") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", ...(role ? { "x-test-role": role } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { call, obraA, circulacao };
}

const BASE = "/api/v1/aquisicao/pedidos";

describe("Rotas HTTP da Aquisição (borda: status, Location, validação, problemas e contrato)", () => {
  test("[1.1] [2.1] [3.1] [6.1] [8.1] [7.2] o ciclo pelas rotas: 201 com Location, 200, 201 com recibo e pedido, 200 e o detalhe, cada resposta cumprindo o contrato", async () => {
    const { call, obraA, circulacao } = buildApp();

    const aberto = await call("POST", BASE, { nomeFornecedor: "  Livraria Central  ", itens: [{ obraId: obraA.id, quantidade: 2, precoUnitarioCentavos: 8990 }] });
    expect(aberto.status).toBe(201);
    const pedido = PedidoSchema.parse(await aberto.json());
    expect(aberto.headers.get("Location")).toBe(`${BASE}/${pedido.id}`);
    expect(pedido).toMatchObject({ nomeFornecedor: "Livraria Central", situacao: "aberto", versao: 1, totalCentavos: 17980 });

    const enviado = await call("POST", `${BASE}/${pedido.id}/enviar`, { versao: 1 });
    expect(enviado.status).toBe(200);
    expect(PedidoSchema.parse(await enviado.json())).toMatchObject({ situacao: "enviado", versao: 2 });

    const itemId = pedido.itens[0]!.id;
    const recebido = await call("POST", `${BASE}/${pedido.id}/recebimentos`, { versao: 2, exemplares: [{ itemId, codigoDeBarras: " ab-0001 " }] });
    expect(recebido.status).toBe(201);
    const result = ReceberExemplaresResultadoSchema.parse(await recebido.json());
    expect(result.pedido).toMatchObject({ situacao: "recebido-em-parte", versao: 3 });
    expect(result.recebimento.exemplares).toMatchObject([{ codigoDeBarras: "AB-0001", obraId: obraA.id }]);
    expect(circulacao.eventosRecebidos).toHaveLength(1);

    const encerrado = await call("POST", `${BASE}/${pedido.id}/encerrar`, { versao: 3 });
    expect(encerrado.status).toBe(200);
    expect(PedidoSchema.parse(await encerrado.json())).toMatchObject({ situacao: "encerrado", versao: 4 });

    const detalhe = await call("GET", `${BASE}/${pedido.id}`);
    expect(detalhe.status).toBe(200);
    expect(PedidoSchema.parse(await detalhe.json()).itens[0]).toMatchObject({ tituloObra: "Domain-Driven Design", saldo: 1 });

    const outro = PedidoSchema.parse(
      await (await call("POST", BASE, { nomeFornecedor: "Outra", itens: [{ obraId: obraA.id, quantidade: 1, precoUnitarioCentavos: 1 }] })).json(),
    );
    const cancelado = await call("POST", `${BASE}/${outro.id}/cancelar`, { versao: 1 });
    expect(cancelado.status).toBe(200);
    expect(PedidoSchema.parse(await cancelado.json())).toMatchObject({ situacao: "cancelado" });
  });

  test("[1.2] [1.3] [3.5] corpo inválido responde 400 problem+json apontando o campo, e nada é aceito de campo desconhecido", async () => {
    const { call, obraA } = buildApp();
    const item = { obraId: obraA.id, quantidade: 1, precoUnitarioCentavos: 100 };

    const zero = await call("POST", BASE, { nomeFornecedor: "Livraria", itens: [{ ...item, quantidade: 0 }] });
    expect(zero.status).toBe(400);
    expect(zero.headers.get("content-type")).toContain("application/problem+json");
    expect(await zero.json()).toMatchObject({ type: "/problems/validation-error", errors: [{ field: "itens.0.quantidade" }] });

    const emBranco = await call("POST", BASE, { nomeFornecedor: "   ", itens: [item] });
    expect(await emBranco.json()).toMatchObject({ status: 400, errors: [{ field: "nomeFornecedor" }] });
    const semItens = await call("POST", BASE, { nomeFornecedor: "Livraria", itens: [] });
    expect(await semItens.json()).toMatchObject({ status: 400, errors: [{ field: "itens" }] });
    const extra = await call("POST", BASE, { nomeFornecedor: "Livraria", itens: [item], situacao: "enviado" });
    expect(extra.status).toBe(400);

    const pedidoId = newUuidV7();
    const repetido = await call("POST", `${BASE}/${pedidoId}/recebimentos`, {
      versao: 1,
      exemplares: [{ itemId: newUuidV7(), codigoDeBarras: "AB-0001" }, { itemId: newUuidV7(), codigoDeBarras: "ab-0001" }],
    });
    expect(await repetido.json()).toMatchObject({ status: 400, errors: [{ field: "exemplares.1.codigoDeBarras" }] });
    const vazio = await call("POST", `${BASE}/${pedidoId}/recebimentos`, { versao: 1, exemplares: [] });
    expect(vazio.status).toBe(400);
    const semVersao = await call("POST", `${BASE}/${pedidoId}/enviar`, {});
    expect(semVersao.status).toBe(400);
    const idInvalido = await call("POST", `${BASE}/nao-e-uuid/cancelar`, { versao: 1 });
    expect(idInvalido.status).toBe(400);
    const semJson = await call("POST", `${BASE}/${pedidoId}/encerrar`, undefined);
    expect(semJson.status).toBe(400);
  });

  test("[1.4] [7.1] [7.2] obra fora do Acervo e pedido inexistente respondem 404; limit fora de 1..100 e cursor inválido, 400; a lista pagina por nextCursor", async () => {
    const { call, obraA } = buildApp();

    const obraInexistente = await call("POST", BASE, { nomeFornecedor: "Livraria", itens: [{ obraId: newUuidV7(), quantidade: 1, precoUnitarioCentavos: 100 }] });
    expect(obraInexistente.status).toBe(404);
    expect((await call("GET", `${BASE}/${newUuidV7()}`)).status).toBe(404);
    expect((await call("POST", `${BASE}/${newUuidV7()}/enviar`, { versao: 1 })).status).toBe(404);

    for (const query of ["limit=0", "limit=101", "limit=x", "cursor=lixo", "situacao=draft", "foo=1"]) {
      expect((await call("GET", `${BASE}?${query}`)).status, query).toBe(400);
    }

    for (let index = 0; index < 3; index += 1) {
      await call("POST", BASE, { nomeFornecedor: `Livraria ${index}`, itens: [{ obraId: obraA.id, quantidade: 1, precoUnitarioCentavos: 100 }] });
    }
    const primeira = PaginaDePedidosSchema.parse(await (await call("GET", `${BASE}?limit=2`)).json());
    expect(primeira.items.map((pedido) => pedido.nomeFornecedor)).toEqual(["Livraria 2", "Livraria 1"]);
    const segunda = PaginaDePedidosSchema.parse(await (await call("GET", `${BASE}?limit=2&cursor=${primeira.nextCursor}`)).json());
    expect(segunda).toMatchObject({ items: [{ nomeFornecedor: "Livraria 0" }], nextCursor: null });
    const vazia = PaginaDePedidosSchema.parse(await (await call("GET", `${BASE}?situacao=enviado`)).json());
    expect(vazia.items).toEqual([]);
  });

  test("[1.5] sem sessão a rota responde 401 e o aluno, 403 problem+json, nas sete rotas, sem alterar nenhum pedido", async () => {
    const { call, obraA } = buildApp();
    const pedido = PedidoSchema.parse(
      await (await call("POST", BASE, { nomeFornecedor: "Livraria", itens: [{ obraId: obraA.id, quantidade: 1, precoUnitarioCentavos: 100 }] })).json(),
    );
    const routes: [string, string, unknown][] = [
      ["POST", BASE, { nomeFornecedor: "X", itens: [{ obraId: obraA.id, quantidade: 1, precoUnitarioCentavos: 1 }] }],
      ["GET", BASE, undefined],
      ["GET", `${BASE}/${pedido.id}`, undefined],
      ["POST", `${BASE}/${pedido.id}/enviar`, { versao: 1 }],
      ["POST", `${BASE}/${pedido.id}/recebimentos`, { versao: 1, exemplares: [{ itemId: pedido.itens[0]!.id, codigoDeBarras: "AB-0001" }] }],
      ["POST", `${BASE}/${pedido.id}/cancelar`, { versao: 1 }],
      ["POST", `${BASE}/${pedido.id}/encerrar`, { versao: 1 }],
    ];
    for (const [method, path, body] of routes) {
      const negado = await call(method, path, body, "aluno");
      expect(negado.status, `${method} ${path}`).toBe(403);
      expect(await negado.json()).toMatchObject({ type: "/problems/forbidden" });
      expect((await call(method, path, body, null)).status, `${method} ${path}`).toBe(401);
    }
    const inalterado = PedidoSchema.parse(await (await call("GET", `${BASE}/${pedido.id}`)).json());
    expect(inalterado).toMatchObject({ situacao: "aberto", versao: 1 });
    expect(PaginaDePedidosSchema.parse(await (await call("GET", BASE)).json()).items).toHaveLength(1);
  });
});
