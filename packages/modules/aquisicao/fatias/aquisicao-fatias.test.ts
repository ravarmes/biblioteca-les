import type { PedidoDto, ResumoInternoDaObra } from "@biblioteca/contract";
import { newUuidV7, type UseCase } from "@biblioteca/core";
import { aPrincipal, createInMemoryMediator } from "@biblioteca/core/testing";
import { describe, expect, test } from "vitest";
import { Pedido, type SituacaoDoPedido } from "../dominio/pedido.ts";
import { CodigoDeBarras } from "../dominio/objetos-de-valor.ts";
import { FixedClock } from "../testing/fixed-clock.ts";
import { InMemoryPedidoRepository } from "../infraestrutura/in-memory-pedido-repository.ts";
import { criarCancelarPedidoHandler } from "./cancelar-pedido/handler.ts";
import { criarEncerrarPedidoHandler } from "./encerrar-pedido/handler.ts";
import { criarInserirPedidoHandler } from "./inserir-pedido/handler.ts";
import { criarVisualizarPedidoHandler } from "./visualizar-pedido/handler.ts";
import { criarListarPedidosHandler } from "./listar-pedidos/handler.ts";
import { criarReceberExemplaresHandler } from "./receber-exemplares/handler.ts";
import { criarRelatarComprasPorFornecedorHandler } from "./relatar-compras-por-fornecedor/handler.ts";
import { criarEnviarPedidoHandler } from "./enviar-pedido/handler.ts";
import { FakeCirculacaoFacade } from "../testing/fakes.ts";
import type { AquisicaoDeps } from "./compartilhado.ts";

const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T15:30:00.000Z";

function buildHarness() {
  const repo = new InMemoryPedidoRepository();
  const clock = new FixedClock(NOW);
  const circulacao = new FakeCirculacaoFacade();
  const obraA: ResumoInternoDaObra = {
    id: newUuidV7(),
    titulo: "Domain-Driven Design",
    autores: ["Eric Evans"],
    assunto: "Arquitetura de Software",
    isbn: null,
  };
  const obraB: ResumoInternoDaObra = {
    id: newUuidV7(),
    titulo: "Clean Architecture",
    autores: ["Robert C. Martin"],
    assunto: "Engenharia de Software",
    isbn: null,
  };
  const obras = new Map([obraA, obraB].map((obra) => [obra.id, obra]));
  const consultasAoAcervo: (readonly string[])[] = [];

  const deps: AquisicaoDeps = {
    acervo: {
      buscarObra: async (id) => obras.get(id) ?? null,
      buscarObrasPorIds: async (ids) => {
        consultasAoAcervo.push(ids);
        return new Map(ids.flatMap((id) => (obras.has(id) ? [[id, obras.get(id)!] as const] : [])));
      },
    },
    circulacao,
    clock,
    repositoryFor: () => repo,
  };
  const { mediator, audit } = createInMemoryMediator();
  return { deps, mediator, audit, repo, clock, circulacao, obraA, obraB, consultasAoAcervo };
}

type Harness = ReturnType<typeof buildHarness>;

/**
 * Grava um pedido no estado pedido, montado pelo domínio (sem passar pelas fatias): o item A (3 exemplares a
 * R$ 89,90) e o item B (1 exemplar a R$ 45,00), como em [3.1]. `recebido-em-parte` já recebeu 2 de A.
 */
async function semearPedido(h: Harness, situacao: SituacaoDoPedido): Promise<Pedido> {
  const aberto = Pedido.abrir(
    {
      nomeFornecedor: "Livraria Central",
      itens: [
        { obraId: h.obraA.id, quantidade: 3, precoUnitarioCentavos: 8990 },
        { obraId: h.obraB.id, quantidade: 1, precoUnitarioCentavos: 4500 },
      ],
    },
    NOW,
  );
  const [itemA, itemB] = aberto.props.itens.map((item) => item.props.id) as [string, string];
  const linha = (itemId: string, codigo: string) => ({ itemId, codigoDeBarras: CodigoDeBarras.de(codigo) });
  const porSituacao: Record<SituacaoDoPedido, () => Pedido> = {
    aberto: () => aberto,
    enviado: () => aberto.enviar(1, NOW),
    cancelado: () => aberto.cancelar(1, NOW),
    "recebido-em-parte": () => aberto.enviar(1, NOW).receber(2, [linha(itemA, "SEED-0001"), linha(itemA, "SEED-0002")], NOW).pedido,
    recebido: () =>
      aberto
        .enviar(1, NOW)
        .receber(2, [linha(itemA, "SEED-0001"), linha(itemA, "SEED-0002"), linha(itemA, "SEED-0003"), linha(itemB, "SEED-0004")], NOW)
        .pedido,
    encerrado: () =>
      aberto.enviar(1, NOW).receber(2, [linha(itemA, "SEED-0001"), linha(itemA, "SEED-0002")], NOW).pedido.encerrar(3, NOW),
  };
  const pedido = porSituacao[situacao]();
  await h.repo.inserir(pedido);
  return pedido;
}

const bibliotecaria = aPrincipal({ role: "bibliotecaria" });
const aluno = aPrincipal({ role: "aluno" });

describe("Fatias da Aquisição: inserir, enviar, cancelar e encerrar pedido de compra (spec 006)", () => {
  test("[1.1] abre o pedido com o fornecedor aparado, totais em centavos, versão 1 e auditoria pedido.aberto", async () => {
    const h = buildHarness();
    const abrir = criarInserirPedidoHandler(h.deps);
    expect(abrir.name).toBe("aquisicao.inserir-pedido");

    const pedido = await h.mediator.send(
      abrir,
      {
        nomeFornecedor: "  Livraria Central  ",
        itens: [
          { obraId: h.obraA.id, quantidade: 1, precoUnitarioCentavos: 8990 },
          { obraId: h.obraB.id, quantidade: 3, precoUnitarioCentavos: 4500 },
        ],
      },
      { principal: bibliotecaria },
    );

    expect(pedido).toMatchObject({
      situacao: "aberto",
      versao: 1,
      nomeFornecedor: "Livraria Central",
      totalCentavos: 22490,
      criadoEm: NOW,
      enviadoEm: null,
      canceladoEm: null,
      encerradoEm: null,
      recebimentos: [],
    });
    expect(pedido.itens).toMatchObject([
      { obraId: h.obraA.id, tituloObra: "Domain-Driven Design", quantidade: 1, quantidadeRecebida: 0, saldo: 1, precoUnitarioCentavos: 8990, totalCentavos: 8990 },
      { obraId: h.obraB.id, tituloObra: "Clean Architecture", quantidade: 3, quantidadeRecebida: 0, saldo: 3, precoUnitarioCentavos: 4500, totalCentavos: 13500 },
    ]);
    // O que a resposta devolve é o que ficou gravado
    expect((await h.repo.buscarPorId(pedido.id))?.props.situacao).toBe("aberto");
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "pedido.aberto",
      resourceType: "pedido",
      resourceId: pedido.id,
      actorId: bibliotecaria.userId,
      changes: { situacao: "aberto", quantidadeItens: 2, totalCentavos: 22490 },
    });
    expect(JSON.stringify(h.audit.events)).not.toContain("Livraria Central");
  });

  test("[1.2] quantidade 0, negativa ou decimal e preço 0 são recusados apontando o campo e nada é gravado; 1 e 1 é o limite aceito", async () => {
    const h = buildHarness();
    const abrir = criarInserirPedidoHandler(h.deps);
    const item = (overrides: object) => ({ obraId: h.obraA.id, quantidade: 1, precoUnitarioCentavos: 1, ...overrides });
    const tentar = (itens: object[]) => h.mediator.send(abrir, { nomeFornecedor: "Livraria", itens } as never, { principal: bibliotecaria });

    for (const invalida of [0, -1, 1.5]) {
      await expect(tentar([item({}), item({ quantidade: invalida })])).rejects.toMatchObject({
        code: "validation-error",
        errors: [{ field: "itens.1.quantidade" }],
      });
    }
    await expect(tentar([item({ precoUnitarioCentavos: 0 })])).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "itens.0.precoUnitarioCentavos" }],
    });
    expect(h.repo.pedidos.size).toBe(0);

    const aceito = await tentar([item({})]);
    expect(aceito).toMatchObject({ situacao: "aberto", totalCentavos: 1 });
    expect(h.repo.pedidos.size).toBe(1);
  });

  test("[1.3] fornecedor vazio ou só com espaços e lista de itens vazia são recusados apontando nomeFornecedor ou itens", async () => {
    const h = buildHarness();
    const abrir = criarInserirPedidoHandler(h.deps);
    const itens = [{ obraId: h.obraA.id, quantidade: 1, precoUnitarioCentavos: 100 }];

    for (const nomeFornecedor of ["", "   "]) {
      await expect(h.mediator.send(abrir, { nomeFornecedor, itens }, { principal: bibliotecaria })).rejects.toMatchObject({
        code: "validation-error",
        errors: [{ field: "nomeFornecedor" }],
      });
    }
    await expect(h.mediator.send(abrir, { nomeFornecedor: "Livraria", itens: [] }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "itens" }],
    });
    expect(h.repo.pedidos.size).toBe(0);
  });

  test("[1.4] obra fora do Acervo (sozinha ou junto de obras existentes) responde not-found e nenhum pedido é gravado", async () => {
    const h = buildHarness();
    const abrir = criarInserirPedidoHandler(h.deps);
    const obraInexistenteId = newUuidV7();
    const itemSemObra = { obraId: obraInexistenteId, quantidade: 1, precoUnitarioCentavos: 100 };
    const existente = { obraId: h.obraA.id, quantidade: 2, precoUnitarioCentavos: 100 };

    for (const itens of [[itemSemObra], [existente, itemSemObra]]) {
      await expect(h.mediator.send(abrir, { nomeFornecedor: "Livraria", itens }, { principal: bibliotecaria })).rejects.toMatchObject({
        code: "not-found",
        detail: expect.stringContaining(obraInexistenteId),
      });
    }
    expect(h.repo.pedidos.size).toBe(0);
    // A conferência acontece no prepare, com uma só consulta ao Acervo por pedido
    expect(h.consultasAoAcervo).toHaveLength(2);
  });

  test("[2.1] envia o pedido aberto: situação enviado, enviadoEm do relógio, versão 2 e auditoria pedido.enviado", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "aberto");
    h.clock.setNow(LATER);
    const enviar = criarEnviarPedidoHandler(h.deps);
    expect(enviar.name).toBe("aquisicao.enviar-pedido");

    const enviado = await h.mediator.send(enviar, { pedidoId: pedido.props.id, versao: 1 }, { principal: bibliotecaria });

    expect(enviado).toMatchObject({ id: pedido.props.id, situacao: "enviado", enviadoEm: LATER, versao: 2, atualizadoEm: LATER });
    expect(enviado.itens[0]).toMatchObject({ tituloObra: "Domain-Driven Design" });
    expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao: "enviado", versao: 2 });
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "pedido.enviado",
      resourceType: "pedido",
      resourceId: pedido.props.id,
      changes: { situacao: "enviado", versao: 2 },
    });
  });

  test("[2.2] pedido enviado, recebido-em-parte, recebido, cancelado ou encerrado não é enviado: situacao-do-pedido-invalida e o pedido não muda", async () => {
    const h = buildHarness();
    const enviar = criarEnviarPedidoHandler(h.deps);
    for (const situacao of ["enviado", "recebido-em-parte", "recebido", "cancelado", "encerrado"] as const) {
      const pedido = await semearPedido(h, situacao);
      await expect(
        h.mediator.send(enviar, { pedidoId: pedido.props.id, versao: pedido.props.versao }, { principal: bibliotecaria }),
      ).rejects.toMatchObject({ code: "situacao-do-pedido-invalida" });
      expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao, versao: pedido.props.versao });
    }
    expect(h.audit.events).toEqual([]);
  });

  test("[2.3] versão defasada ou dois envios ao mesmo tempo: só um vence e o outro recebe version-conflict com currentVersion", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "aberto");
    const enviar = criarEnviarPedidoHandler(h.deps);

    const results = await Promise.allSettled([
      h.mediator.send(enviar, { pedidoId: pedido.props.id, versao: 1 }, { principal: bibliotecaria }),
      h.mediator.send(enviar, { pedidoId: pedido.props.id, versao: 1 }, { principal: bibliotecaria }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict", currentVersion: 2 });

    // E a versão defasada num pedido que ainda estava cancelável
    const outro = await semearPedido(h, "aberto");
    await expect(
      h.mediator.send(enviar, { pedidoId: outro.props.id, versao: 7 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 1 });
  });

  test("[6.1] cancela o pedido aberto ou enviado: situação cancelado, canceladoEm do relógio, versão + 1 e auditoria pedido.cancelado", async () => {
    const h = buildHarness();
    const cancelar = criarCancelarPedidoHandler(h.deps);
    expect(cancelar.name).toBe("aquisicao.cancelar-pedido");
    h.clock.setNow(LATER);

    for (const situacao of ["aberto", "enviado"] as const) {
      const pedido = await semearPedido(h, situacao);
      const cancelado = await h.mediator.send(
        cancelar,
        { pedidoId: pedido.props.id, versao: pedido.props.versao },
        { principal: bibliotecaria },
      );
      expect(cancelado).toMatchObject({
        situacao: "cancelado",
        canceladoEm: LATER,
        versao: pedido.props.versao + 1,
      });
      expect(h.audit.events.at(-1)).toMatchObject({
        action: "pedido.cancelado",
        resourceType: "pedido",
        resourceId: pedido.props.id,
        changes: { situacao: "cancelado", versao: pedido.props.versao + 1 },
      });
    }
  });

  test("[6.2] pedido já recebido em parte ou por inteiro não é cancelado: situacao-do-pedido-invalida e o pedido não muda", async () => {
    const h = buildHarness();
    const cancelar = criarCancelarPedidoHandler(h.deps);
    for (const situacao of ["recebido-em-parte", "recebido"] as const) {
      const pedido = await semearPedido(h, situacao);
      await expect(
        h.mediator.send(cancelar, { pedidoId: pedido.props.id, versao: pedido.props.versao }, { principal: bibliotecaria }),
      ).rejects.toMatchObject({ code: "situacao-do-pedido-invalida" });
      expect((await h.repo.buscarPorId(pedido.props.id))?.props.situacao).toBe(situacao);
    }
  });

  test("[6.3] pedido cancelado não é cancelado nem enviado de novo, e versão defasada num pedido cancelável é version-conflict", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "cancelado");
    const input = { pedidoId: pedido.props.id, versao: pedido.props.versao };

    await expect(h.mediator.send(criarCancelarPedidoHandler(h.deps), input, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "situacao-do-pedido-invalida",
    });
    await expect(h.mediator.send(criarEnviarPedidoHandler(h.deps), input, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "situacao-do-pedido-invalida",
    });

    const cancelavel = await semearPedido(h, "enviado");
    await expect(
      h.mediator.send(criarCancelarPedidoHandler(h.deps), { pedidoId: cancelavel.props.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: 2 });
    expect((await h.repo.buscarPorId(cancelavel.props.id))?.props.situacao).toBe("enviado");
  });

  test("[8.1] encerra o pedido recebido-em-parte: encerrado, encerradoEm, versão + 1, o recebido e o saldo ficam, nenhum evento sai e pedido.encerrado é auditado", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "recebido-em-parte");
    h.clock.setNow(LATER);
    const encerrar = criarEncerrarPedidoHandler(h.deps);
    expect(encerrar.name).toBe("aquisicao.encerrar-pedido");

    const encerrado = await h.mediator.send(
      encerrar,
      { pedidoId: pedido.props.id, versao: pedido.props.versao },
      { principal: bibliotecaria },
    );

    expect(encerrado).toMatchObject({ situacao: "encerrado", encerradoEm: LATER, versao: pedido.props.versao + 1 });
    // O item A recebeu 2 de 3 e o saldo de 1 fica como não entregue; o B não chegou
    expect(encerrado.itens.map((item) => [item.quantidadeRecebida, item.saldo])).toEqual([
      [2, 1],
      [0, 1],
    ]);
    expect(encerrado.recebimentos).toHaveLength(1);
    expect(h.circulacao.eventosRecebidos).toEqual([]);
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "pedido.encerrado",
      resourceType: "pedido",
      resourceId: pedido.props.id,
      changes: { situacao: "encerrado", versao: pedido.props.versao + 1 },
    });
  });

  test("[8.2] pedido aberto, enviado, recebido ou cancelado não é encerrado, e versão defasada em recebido-em-parte é version-conflict", async () => {
    const h = buildHarness();
    const encerrar = criarEncerrarPedidoHandler(h.deps);
    for (const situacao of ["aberto", "enviado", "recebido", "cancelado"] as const) {
      const pedido = await semearPedido(h, situacao);
      await expect(
        h.mediator.send(encerrar, { pedidoId: pedido.props.id, versao: pedido.props.versao }, { principal: bibliotecaria }),
      ).rejects.toMatchObject({ code: "situacao-do-pedido-invalida" });
      expect((await h.repo.buscarPorId(pedido.props.id))?.props.situacao).toBe(situacao);
    }

    const recebidoEmParte = await semearPedido(h, "recebido-em-parte");
    await expect(
      h.mediator.send(encerrar, { pedidoId: recebidoEmParte.props.id, versao: 1 }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "version-conflict", currentVersion: recebidoEmParte.props.versao });
  });

  test("[8.3] pedido encerrado não é enviado, cancelado nem encerrado de novo: situacao-do-pedido-invalida e nada é gravado", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "encerrado");
    const input = { pedidoId: pedido.props.id, versao: pedido.props.versao };
    for (const criar of [criarEnviarPedidoHandler, criarCancelarPedidoHandler, criarEncerrarPedidoHandler]) {
      await expect(h.mediator.send(criar(h.deps), input, { principal: bibliotecaria })).rejects.toMatchObject({
        code: "situacao-do-pedido-invalida",
      });
    }
    expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao: "encerrado", versao: pedido.props.versao });
    expect(h.audit.events).toEqual([]);
  });

  test("pedido que não existe: enviar, cancelar e encerrar respondem not-found", async () => {
    const h = buildHarness();
    for (const criar of [criarEnviarPedidoHandler, criarCancelarPedidoHandler, criarEncerrarPedidoHandler]) {
      await expect(
        h.mediator.send(criar(h.deps), { pedidoId: newUuidV7(), versao: 1 }, { principal: bibliotecaria }),
      ).rejects.toMatchObject({ code: "not-found" });
    }
  });

  test("[1.5] aluno recebe forbidden em abrir, enviar, cancelar e encerrar, authz.denied é auditado e nenhum pedido muda", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "aberto");
    const casos: [string, UseCase<never, PedidoDto, never>, unknown][] = [
      ["aquisicao.inserir-pedido", criarInserirPedidoHandler(h.deps) as never, { nomeFornecedor: "X", itens: [] }],
      ["aquisicao.enviar-pedido", criarEnviarPedidoHandler(h.deps) as never, { pedidoId: pedido.props.id, versao: 1 }],
      ["aquisicao.cancelar-pedido", criarCancelarPedidoHandler(h.deps) as never, { pedidoId: pedido.props.id, versao: 1 }],
      ["aquisicao.encerrar-pedido", criarEncerrarPedidoHandler(h.deps) as never, { pedidoId: pedido.props.id, versao: 1 }],
    ];
    for (const [name, handler, input] of casos) {
      await expect(h.mediator.send(handler, input as never, { principal: aluno })).rejects.toMatchObject({ code: "forbidden" });
      expect(h.audit.events.at(-1)).toMatchObject({ action: "authz.denied", resourceId: name, result: "negado" });
    }
    expect(h.audit.events).toHaveLength(4);
    expect(h.repo.pedidos.size).toBe(1);
    expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao: "aberto", versao: 1 });
  });
});

describe("Fatia da Aquisição: receber exemplares lendo o código de barras (spec 006 História 3)", () => {
  /** O item `index` (0 = A, 1 = B) do pedido semeado, e um exemplar lido dele. */
  const exemplarDe = (pedido: Pedido, index: number, codigoDeBarras: string) => ({
    itemId: pedido.props.itens[index]!.props.id,
    codigoDeBarras,
  });

  test("[3.1] recebe 2 exemplares de A: saldo 1, pedido recebido-em-parte, códigos normalizados, auditoria e ExemplaresRecebidos v1 só depois do COMMIT", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const receber = criarReceberExemplaresHandler(h.deps);
    expect(receber.name).toBe("aquisicao.receber-exemplares");

    const result = await h.mediator.send(
      receber,
      { pedidoId: pedido.props.id, versao: 2, exemplares: [exemplarDe(pedido, 0, " ab-0001 "), exemplarDe(pedido, 0, "AB-0002")] },
      { principal: bibliotecaria },
    );

    expect(result.pedido).toMatchObject({ situacao: "recebido-em-parte", versao: 3 });
    expect(result.pedido.itens.map((item) => [item.quantidadeRecebida, item.saldo])).toEqual([
      [2, 1],
      [0, 1],
    ]);
    expect(result.recebimento).toMatchObject({ recebidoEm: NOW });
    expect(result.recebimento.exemplares).toEqual([
      { itemId: pedido.props.itens[0]!.props.id, obraId: h.obraA.id, codigoDeBarras: "AB-0001" },
      { itemId: pedido.props.itens[0]!.props.id, obraId: h.obraA.id, codigoDeBarras: "AB-0002" },
    ]);
    expect(result.pedido.recebimentos).toEqual([result.recebimento]);
    // Gravado normalizado
    const gravado = await h.repo.buscarPorId(pedido.props.id);
    expect(gravado?.props.recebimentos[0]?.exemplares.map((exemplar) => exemplar.codigoDeBarras.valor)).toEqual(["AB-0001", "AB-0002"]);
    expect(h.audit.events.at(-1)).toMatchObject({
      action: "pedido.exemplares_recebidos",
      resourceType: "pedido",
      resourceId: pedido.props.id,
      changes: { recebimentoId: result.recebimento.id, quantidadeExemplares: 2, situacao: "recebido-em-parte", versao: 3 },
    });
    // O contrato entregue à Circulação: v1, o recibo, a obra de A e os dois códigos
    expect(h.circulacao.eventosRecebidos).toEqual([
      {
        eventoId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        versaoEsquema: 1,
        ocorridoEm: NOW,
        pedidoId: pedido.props.id,
        recebimentoId: result.recebimento.id,
        exemplares: [
          { obraId: h.obraA.id, codigoDeBarras: "AB-0001" },
          { obraId: h.obraA.id, codigoDeBarras: "AB-0002" },
        ],
      },
    ]);
    // A consulta à Circulação aconteceu uma vez, no prepare, já com os códigos normalizados
    expect(h.circulacao.consultas).toEqual([["AB-0001", "AB-0002"]]);
  });

  test("[3.2] recebe exatamente o que falta, um de A e um de B: os dois itens zeram o saldo e o pedido vira recebido", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "recebido-em-parte");
    const receber = criarReceberExemplaresHandler(h.deps);

    const result = await h.mediator.send(
      receber,
      { pedidoId: pedido.props.id, versao: pedido.props.versao, exemplares: [exemplarDe(pedido, 0, "AB-0003"), exemplarDe(pedido, 1, "BB-0001")] },
      { principal: bibliotecaria },
    );

    expect(result.pedido.situacao).toBe("recebido");
    expect(result.pedido.itens.map((item) => item.saldo)).toEqual([0, 0]);
    expect(result.pedido.recebimentos).toHaveLength(2);
    expect(h.circulacao.eventosRecebidos).toHaveLength(1);
  });

  test("[3.3] um exemplar a mais do que falta recusa o lote inteiro com recebimento-excede-pedido, sem gravar nada nem publicar; em pedido recebido, qualquer exemplar", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "recebido-em-parte");
    const receber = criarReceberExemplaresHandler(h.deps);
    const antes = (await h.repo.buscarPorId(pedido.props.id))!.props;

    // Falta 1 de A: o primeiro exemplar caberia, o segundo não, e o lote cai inteiro
    await expect(
      h.mediator.send(
        receber,
        { pedidoId: pedido.props.id, versao: antes.versao, exemplares: [exemplarDe(pedido, 0, "AB-0003"), exemplarDe(pedido, 0, "AB-0004")] },
        { principal: bibliotecaria },
      ),
    ).rejects.toMatchObject({ code: "recebimento-excede-pedido" });

    const depois = (await h.repo.buscarPorId(pedido.props.id))!.props;
    expect(depois.versao).toBe(antes.versao);
    expect(depois.itens.map((item) => item.props.quantidadeRecebida)).toEqual([2, 0]);
    expect(depois.recebimentos).toHaveLength(1);
    await expect(h.repo.buscarCodigosDeBarrasRecebidos([CodigoDeBarras.de("AB-0003"), CodigoDeBarras.de("AB-0004")])).resolves.toEqual([]);
    expect(h.circulacao.eventosRecebidos).toEqual([]);
    expect(h.audit.events).toEqual([]);

    const recebido = await semearPedido(h, "recebido");
    await expect(
      h.mediator.send(
        receber,
        { pedidoId: recebido.props.id, versao: recebido.props.versao, exemplares: [exemplarDe(recebido, 1, "BB-0009")] },
        { principal: bibliotecaria },
      ),
    ).rejects.toMatchObject({ code: "recebimento-excede-pedido" });
  });

  test("[3.4] [6.3] [8.3] pedido aberto, cancelado ou encerrado não recebe exemplar: situacao-do-pedido-invalida e nada é gravado", async () => {
    const h = buildHarness();
    const receber = criarReceberExemplaresHandler(h.deps);
    for (const situacao of ["aberto", "cancelado", "encerrado"] as const) {
      const pedido = await semearPedido(h, situacao);
      await expect(
        h.mediator.send(
          receber,
          { pedidoId: pedido.props.id, versao: pedido.props.versao, exemplares: [exemplarDe(pedido, 0, "AB-0001")] },
          { principal: bibliotecaria },
        ),
      ).rejects.toMatchObject({ code: "situacao-do-pedido-invalida" });
      expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao, versao: pedido.props.versao });
    }
    expect(h.circulacao.eventosRecebidos).toEqual([]);
    expect(h.audit.events).toEqual([]);
  });

  test("[3.5] código já recebido (neste ou em outro pedido) ou já cadastrado na Circulação é codigo-de-barras-ja-cadastrado; o mesmo código duas vezes na confirmação é validation-error", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const outro = await semearPedido(h, "enviado");
    const receber = criarReceberExemplaresHandler(h.deps);
    const enviar = (pedidoAlvo: Pedido, versao: number, exemplares: { itemId: string; codigoDeBarras: string }[]) =>
      h.mediator.send(receber, { pedidoId: pedidoAlvo.props.id, versao, exemplares }, { principal: bibliotecaria });

    await enviar(pedido, 2, [exemplarDe(pedido, 0, "DUP-0001"), exemplarDe(pedido, 0, "DUP-0002")]);
    h.circulacao.eventosRecebidos.length = 0;

    // Já recebido neste pedido e em outro: a recusa diz quais códigos são
    await expect(enviar(pedido, 3, [exemplarDe(pedido, 0, "dup-0001"), exemplarDe(pedido, 0, "dup-0002")])).rejects.toMatchObject({
      code: "codigo-de-barras-ja-cadastrado",
      detail: expect.stringContaining("DUP-0001, DUP-0002"),
    });
    await expect(enviar(outro, 2, [exemplarDe(outro, 0, "DUP-0001")])).rejects.toMatchObject({
      code: "codigo-de-barras-ja-cadastrado",
      detail: expect.stringContaining("DUP-0001"),
    });

    // Já cadastrado como exemplar na Circulação: a conferência acontece no prepare
    h.circulacao.codigosDeBarrasCadastrados.add("CIRC-0001").add("CIRC-0002");
    await expect(
      enviar(outro, 2, [exemplarDe(outro, 0, "circ-0001"), exemplarDe(outro, 0, "NEW-0001"), exemplarDe(outro, 0, "circ-0002")]),
    ).rejects.toMatchObject({
      code: "codigo-de-barras-ja-cadastrado",
      detail: expect.stringContaining("CIRC-0001, CIRC-0002"),
    });

    // O mesmo código lido duas vezes na mesma confirmação
    await expect(enviar(outro, 2, [exemplarDe(outro, 0, "TWICE-01"), exemplarDe(outro, 0, "twice-01")])).rejects.toMatchObject({
      code: "validation-error",
      errors: [{ field: "exemplares.1.codigoDeBarras" }],
    });
    // Código fora do padrão da ADR-0006
    await expect(enviar(outro, 2, [exemplarDe(outro, 0, "x")])).rejects.toMatchObject({ code: "validation-error" });

    // Nada foi gravado nem publicado pelas tentativas recusadas
    expect((await h.repo.buscarPorId(outro.props.id))?.props).toMatchObject({ situacao: "enviado", versao: 2 });
    expect((await h.repo.buscarPorId(pedido.props.id))?.props.versao).toBe(3);
    expect(h.circulacao.eventosRecebidos).toEqual([]);
  });

  test("[3.6] duas confirmações do último exemplar com a mesma versão: só uma vence, a outra é version-conflict e o recebido nunca passa do encomendado", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const receber = criarReceberExemplaresHandler(h.deps);

    const results = await Promise.allSettled([
      h.mediator.send(receber, { pedidoId: pedido.props.id, versao: 2, exemplares: [exemplarDe(pedido, 1, "ANA-0001")] }, { principal: bibliotecaria }),
      h.mediator.send(receber, { pedidoId: pedido.props.id, versao: 2, exemplares: [exemplarDe(pedido, 1, "BIA-0001")] }, { principal: bibliotecaria }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict", currentVersion: 3 });
    const final = (await h.repo.buscarPorId(pedido.props.id))!.props;
    expect(final.itens[1]?.props.quantidadeRecebida).toBe(1);
    expect(final.recebimentos).toHaveLength(1);
    expect(h.circulacao.eventosRecebidos).toHaveLength(1);
  });

  test("[3.7] falha ao gravar os códigos antes do COMMIT: o pedido não muda, a trilha não é escrita e a Circulação não é chamada", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const depsComFalha: AquisicaoDeps = {
      ...h.deps,
      repositoryFor: () => ({
        inserir: (pedidoNovo) => h.repo.inserir(pedidoNovo),
        buscarPorId: (id) => h.repo.buscarPorId(id),
        buscarCodigosDeBarrasRecebidos: (codigosDeBarras) => h.repo.buscarCodigosDeBarrasRecebidos(codigosDeBarras),
        listar: (filter) => h.repo.listar(filter),
        somarComprasPorFornecedor: (filtro) => h.repo.somarComprasPorFornecedor(filtro),
        salvar: async () => {
          throw new Error("falha simulada ao gravar os códigos");
        },
      }),
    };

    await expect(
      h.mediator.send(
        criarReceberExemplaresHandler(depsComFalha),
        { pedidoId: pedido.props.id, versao: 2, exemplares: [exemplarDe(pedido, 0, "AB-0001")] },
        { principal: bibliotecaria },
      ),
    ).rejects.toThrow("falha simulada");

    expect(h.circulacao.eventosRecebidos).toEqual([]);
    expect(h.audit.events).toEqual([]);
    expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao: "enviado", versao: 2 });
  });

  test("[3.1] [RN-12] falha ao entregar o evento depois do COMMIT não desfaz o recebimento: o pedido fica gravado e a resposta é de sucesso", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    h.circulacao.erroNaEntrega = new Error("Circulação fora do ar");

    const result = await h.mediator.send(
      criarReceberExemplaresHandler(h.deps),
      { pedidoId: pedido.props.id, versao: 2, exemplares: [exemplarDe(pedido, 1, "BB-0001")] },
      { principal: bibliotecaria },
    );

    expect(h.circulacao.tentativasDeEntrega).toBe(1);
    expect(result.pedido.situacao).toBe("recebido-em-parte");
    expect((await h.repo.buscarPorId(pedido.props.id))?.props.versao).toBe(3);
    expect(h.audit.events.at(-1)).toMatchObject({ action: "pedido.exemplares_recebidos" });
  });

  test("pedido que não existe, ou item de outro pedido: not-found, sem consultar a Circulação nem gravar", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const receber = criarReceberExemplaresHandler(h.deps);

    await expect(
      h.mediator.send(receber, { pedidoId: newUuidV7(), versao: 1, exemplares: [{ itemId: newUuidV7(), codigoDeBarras: "AB-0001" }] }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(h.circulacao.consultas).toEqual([]);

    await expect(
      h.mediator.send(receber, { pedidoId: pedido.props.id, versao: 2, exemplares: [{ itemId: newUuidV7(), codigoDeBarras: "AB-0001" }] }, { principal: bibliotecaria }),
    ).rejects.toMatchObject({ code: "not-found" });
    expect((await h.repo.buscarPorId(pedido.props.id))?.props.versao).toBe(2);
  });
});

describe("Fatias da Aquisição: visualizar pedidos de compra (spec 006 História 7)", () => {
  test("[7.1] lista só os pedidos da situação pedida, em id DESC, e o cursor percorre cada pedido uma única vez com a última página sem nextCursor", async () => {
    const h = buildHarness();
    const listar = criarListarPedidosHandler(h.deps);
    expect(listar.name).toBe("aquisicao.listar-pedidos");
    expect(listar.readOnly).toBe(true);
    const ids: Record<string, string[]> = { aberto: [], enviado: [] };
    for (const situacao of ["aberto", "enviado", "aberto", "enviado", "enviado", "aberto", "enviado"] as const) {
      ids[situacao]!.push((await semearPedido(h, situacao)).props.id);
    }

    const enviados = await h.mediator.send(listar, { situacao: "enviado", limit: 20 }, { principal: bibliotecaria });
    expect(enviados.items.map((pedido) => pedido.id)).toEqual([...ids.enviado!].reverse());
    expect(enviados.items.every((pedido) => pedido.situacao === "enviado")).toBe(true);
    expect(enviados.nextCursor).toBeNull();

    const vistos: string[] = [];
    let cursor: string | undefined;
    const tamanhosDasPaginas: number[] = [];
    do {
      const page = await h.mediator.send(listar, { situacao: "enviado", limit: 3, ...(cursor ? { cursor } : {}) }, { principal: bibliotecaria });
      vistos.push(...page.items.map((pedido) => pedido.id));
      tamanhosDasPaginas.push(page.items.length);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(vistos).toEqual([...ids.enviado!].reverse());
    expect(tamanhosDasPaginas).toEqual([3, 1]);

    // Sem filtro, vêm os sete
    const todos = await h.mediator.send(listar, { limit: 20 }, { principal: bibliotecaria });
    expect(todos.items).toHaveLength(7);
  });

  test("[7.1] os títulos da página vêm do Acervo, numa consulta só com as obras dela; obra sumida do Acervo aparece como não identificada; cursor inválido é validation-error", async () => {
    const h = buildHarness();
    const listar = criarListarPedidosHandler(h.deps);
    const pedido = await semearPedido(h, "aberto");
    h.consultasAoAcervo.length = 0;

    const page = await h.mediator.send(listar, { limit: 20 }, { principal: bibliotecaria });
    expect(page.items[0]?.itens.map((item) => item.tituloObra)).toEqual(["Domain-Driven Design", "Clean Architecture"]);
    expect(h.consultasAoAcervo).toEqual([[h.obraA.id, h.obraB.id]]);

    h.deps.acervo.buscarObrasPorIds = async () => new Map();
    const semTitulo = await h.mediator.send(listar, { limit: 20 }, { principal: bibliotecaria });
    expect(semTitulo.items.find((listado) => listado.id === pedido.props.id)?.itens[0]?.tituloObra).toBe("Obra não identificada");

    await expect(h.mediator.send(listar, { limit: 20, cursor: "lixo" }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "validation-error",
    });
  });

  test("[7.2] detalha o pedido com dois recebimentos: títulos do Acervo, saldos, preços e os códigos lidos de cada recebimento; id inexistente é not-found", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const receber = criarReceberExemplaresHandler(h.deps);
    const itemA = pedido.props.itens[0]!.props.id;
    const itemB = pedido.props.itens[1]!.props.id;
    h.clock.setNow("2026-12-21T11:00:00.000Z");
    await h.mediator.send(receber, { pedidoId: pedido.props.id, versao: 2, exemplares: [{ itemId: itemA, codigoDeBarras: "AB-0001" }] }, { principal: bibliotecaria });
    h.clock.setNow("2026-12-22T09:30:00.000Z");
    await h.mediator.send(
      receber,
      { pedidoId: pedido.props.id, versao: 3, exemplares: [{ itemId: itemA, codigoDeBarras: "AB-0002" }, { itemId: itemB, codigoDeBarras: "BB-0001" }] },
      { principal: bibliotecaria },
    );
    const consultar = criarVisualizarPedidoHandler(h.deps);
    expect(consultar.name).toBe("aquisicao.visualizar-pedido");
    expect(consultar.readOnly).toBe(true);

    const detalhe = await h.mediator.send(consultar, { pedidoId: pedido.props.id }, { principal: bibliotecaria });

    expect(detalhe).toMatchObject({ id: pedido.props.id, situacao: "recebido-em-parte", versao: 4, totalCentavos: 31470 });
    expect(detalhe.itens).toMatchObject([
      { tituloObra: "Domain-Driven Design", quantidade: 3, quantidadeRecebida: 2, saldo: 1, precoUnitarioCentavos: 8990, totalCentavos: 26970 },
      { tituloObra: "Clean Architecture", quantidade: 1, quantidadeRecebida: 1, saldo: 0, precoUnitarioCentavos: 4500, totalCentavos: 4500 },
    ]);
    expect(detalhe.recebimentos.map((recebimento) => [recebimento.recebidoEm, recebimento.exemplares.map((exemplar) => exemplar.codigoDeBarras)])).toEqual([
      ["2026-12-21T11:00:00.000Z", ["AB-0001"]],
      ["2026-12-22T09:30:00.000Z", ["AB-0002", "BB-0001"]],
    ]);

    await expect(h.mediator.send(consultar, { pedidoId: newUuidV7() }, { principal: bibliotecaria })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  test("[1.5] aluno recebe forbidden em receber, listar e detalhar, e o authz.denied é auditado", async () => {
    const h = buildHarness();
    const pedido = await semearPedido(h, "enviado");
    const casos: [UseCase<never, unknown, never>, unknown][] = [
      [criarReceberExemplaresHandler(h.deps) as never, { pedidoId: pedido.props.id, versao: 2, exemplares: [] }],
      [criarListarPedidosHandler(h.deps) as never, { limit: 20 }],
      [criarVisualizarPedidoHandler(h.deps) as never, { pedidoId: pedido.props.id }],
    ];
    for (const [handler, input] of casos) {
      await expect(h.mediator.send(handler, input as never, { principal: aluno })).rejects.toMatchObject({ code: "forbidden" });
      expect(h.audit.events.at(-1)).toMatchObject({ action: "authz.denied", resourceId: handler.name, result: "negado" });
    }
    expect(h.audit.events).toHaveLength(3);
    expect(h.circulacao.consultas).toEqual([]);
    expect((await h.repo.buscarPorId(pedido.props.id))?.props).toMatchObject({ situacao: "enviado", versao: 2 });
  });
});

describe("Relatório: compras por fornecedor (spec 006 História 10, ADR-0036)", () => {
  const DEZEMBRO = { dataInicio: "2026-12-01", dataTermino: "2026-12-31" };

  async function comCompras() {
    const h = buildHarness();
    await semearPedido(h, "recebido-em-parte"); // Livraria Central: 4 exemplares, 2 recebidos, R$ 314,70
    await semearPedido(h, "aberto"); // Livraria Central de novo, ainda sem receber nada
    await semearPedido(h, "cancelado");
    const comprar = async (nomeFornecedor: string, precoUnitarioCentavos: number, quando: string) =>
      h.repo.inserir(Pedido.abrir({ nomeFornecedor, itens: [{ obraId: h.obraA.id, quantidade: 1, precoUnitarioCentavos }] }, quando));
    await comprar("Editora Beta", 5000, "2026-12-01T00:00:00.000Z");
    await comprar("Editora Alfa", 5000, "2026-12-31T23:59:59.999Z");
    await comprar("Editora Alfa", 7000, "2026-11-30T23:59:59.999Z");
    await comprar("Editora Alfa", 7000, "2027-01-01T00:00:00.000Z");
    const handler = criarRelatarComprasPorFornecedorHandler(h.deps);
    const relatar = (filtro: Parameters<typeof h.repo.somarComprasPorFornecedor>[0], principal = bibliotecaria) =>
      h.mediator.send(handler, filtro, { principal });
    return { handler, relatar };
  }

  test("[10.1] [10.3] uma linha por fornecedor, do maior ao menor valor, com exemplares, valores e totais do período", async () => {
    const { handler, relatar } = await comCompras();
    expect(handler).toMatchObject({ name: "aquisicao.relatar-compras-por-fornecedor", readOnly: true });
    const umPedido = { pedidos: 1, exemplaresEncomendados: 1, exemplaresRecebidos: 0, valorEncomendadoCentavos: 5000, valorRecebidoCentavos: 0 };
    expect(await relatar(DEZEMBRO)).toEqual({
      ...DEZEMBRO,
      situacao: null,
      linhas: [
        {
          nomeFornecedor: "Livraria Central",
          pedidos: 2,
          exemplaresEncomendados: 8,
          exemplaresRecebidos: 2,
          valorEncomendadoCentavos: 62_940,
          valorRecebidoCentavos: 17_980,
        },
        { nomeFornecedor: "Editora Alfa", ...umPedido },
        { nomeFornecedor: "Editora Beta", ...umPedido },
      ],
      totais: { pedidos: 4, exemplaresEncomendados: 10, exemplaresRecebidos: 2, valorEncomendadoCentavos: 72_940, valorRecebidoCentavos: 17_980 },
    });
  });

  test("[10.2] com situação no filtro, só ela conta, e o fornecedor sem nenhum pedido nela não aparece", async () => {
    const { relatar } = await comCompras();
    const relatorio = await relatar({ ...DEZEMBRO, situacao: "recebido-em-parte" });
    expect(relatorio.situacao).toBe("recebido-em-parte");
    expect(relatorio.linhas.map((linha) => [linha.nomeFornecedor, linha.pedidos])).toEqual([["Livraria Central", 1]]);
    expect(relatorio.totais).toMatchObject({ pedidos: 1, valorEncomendadoCentavos: 31_470, valorRecebidoCentavos: 17_980 });
  });

  test("[10.3] aluno não gera o relatório de compras", async () => {
    const { relatar } = await comCompras();
    await expect(relatar(DEZEMBRO, aluno)).rejects.toMatchObject({ code: "forbidden" });
  });
});
