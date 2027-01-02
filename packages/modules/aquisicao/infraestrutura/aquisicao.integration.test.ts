import { resolve } from "node:path";
import { createManagedDatabase, type ManagedDatabase, Mediator, newUuidV7, runInUnitOfWork } from "@biblioteca/core";
import { aPrincipal } from "@biblioteca/core/testing";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ItemDoPedido, Pedido } from "../dominio/pedido.ts";
import { CodigoDeBarras } from "../dominio/objetos-de-valor.ts";
import type { PedidoRepository } from "../dominio/ports.ts";
import { criarInserirPedidoHandler } from "../fatias/inserir-pedido/handler.ts";
import { criarReceberExemplaresHandler } from "../fatias/receber-exemplares/handler.ts";
import { criarEnviarPedidoHandler } from "../fatias/enviar-pedido/handler.ts";
import type { AquisicaoDeps } from "../fatias/compartilhado.ts";
import { FakeCirculacaoFacade } from "../testing/fakes.ts";
import { AQUISICAO_SCOPE } from "./aquisicao-scope.ts";
import { InMemoryPedidoRepository } from "./in-memory-pedido-repository.ts";
import { kyselyPedidoRepository } from "./kysely-pedido-repository.ts";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../../../contracts/db/migrations");

describe("Banco da Aquisição: migration 0007, CHECKs, UNIQUE e privilégios da role (PostgreSQL / PGlite)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  // Cada comando roda na própria unidade de trabalho: um erro de SQL aborta a transação inteira.
  const comoAquisicao = <T>(fn: (trx: Parameters<Parameters<typeof runInUnitOfWork>[2]>[0]) => Promise<T>) =>
    runInUnitOfWork(managed.db, AQUISICAO_SCOPE, fn);

  async function inserirPedido(overrides: { situacao?: string; nomeFornecedor?: string } = {}): Promise<string> {
    const id = newUuidV7();
    await comoAquisicao(async (trx) => {
      await sql`
        INSERT INTO pedidos (id, nome_fornecedor, situacao)
        VALUES (${id}::uuid, ${overrides.nomeFornecedor ?? "Livraria Central"}, ${overrides.situacao ?? "aberto"})
      `.execute(trx);
    });
    return id;
  }

  async function inserirItem(
    pedidoId: string,
    values: { quantidade: number; precoUnitarioCentavos: number; quantidadeRecebida: number },
  ): Promise<string> {
    const id = newUuidV7();
    await comoAquisicao(async (trx) => {
      await sql`
        INSERT INTO itens_do_pedido (id, pedido_id, obra_id, quantidade, preco_unitario_centavos, quantidade_recebida)
        VALUES (${id}::uuid, ${pedidoId}::uuid, ${newUuidV7()}::uuid, ${values.quantidade}, ${values.precoUnitarioCentavos}, ${values.quantidadeRecebida})
      `.execute(trx);
    });
    return id;
  }

  test("[1.1] [1.3] pedido nasce aberto com versão 1 e o CHECK recusa estado fora dos 6 valores e fornecedor vazio ou com 201 caracteres", async () => {
    const pedidoId = await inserirPedido();
    const row = await comoAquisicao(async (trx) => {
      const result = await sql<{ situacao: string; versao: number }>`
        SELECT situacao, versao FROM pedidos WHERE id = ${pedidoId}::uuid
      `.execute(trx);
      return result.rows[0];
    });
    expect(row).toEqual({ situacao: "aberto", versao: 1 });

    for (const situacao of ["aberto", "enviado", "recebido-em-parte", "recebido", "cancelado", "encerrado"]) {
      await expect(inserirPedido({ situacao })).resolves.toBeTruthy();
    }
    await expect(inserirPedido({ situacao: "draft" })).rejects.toThrow(/pedidos_situacao_check/);
    await expect(inserirPedido({ nomeFornecedor: "" })).rejects.toThrow(/pedidos_nome_fornecedor_tamanho/);
    await expect(inserirPedido({ nomeFornecedor: "F".repeat(201) })).rejects.toThrow(/pedidos_nome_fornecedor_tamanho/);
    await expect(inserirPedido({ nomeFornecedor: "F".repeat(200) })).resolves.toBeTruthy();
  });

  test("[1.2] [3.3] [3.6] [CS-002] CHECK do item: quantidade e preço >= 1 e quantidade_recebida entre 0 e quantidade (a segunda barreira da invariante)", async () => {
    const pedidoId = await inserirPedido();

    // Limites aceitos: 1 e 1, e recebido igual à quantidade
    await expect(inserirItem(pedidoId, { quantidade: 1, precoUnitarioCentavos: 1, quantidadeRecebida: 0 })).resolves.toBeTruthy();
    await expect(inserirItem(pedidoId, { quantidade: 3, precoUnitarioCentavos: 4500, quantidadeRecebida: 3 })).resolves.toBeTruthy();

    await expect(inserirItem(pedidoId, { quantidade: 0, precoUnitarioCentavos: 1, quantidadeRecebida: 0 })).rejects.toThrow(
      /itens_do_pedido_quantidade_check/,
    );
    await expect(inserirItem(pedidoId, { quantidade: 1, precoUnitarioCentavos: 0, quantidadeRecebida: 0 })).rejects.toThrow(
      /itens_do_pedido_preco_unitario_centavos_check/,
    );
    await expect(inserirItem(pedidoId, { quantidade: 3, precoUnitarioCentavos: 100, quantidadeRecebida: 4 })).rejects.toThrow(
      /itens_do_pedido_recebida_ate_quantidade/,
    );
    await expect(inserirItem(pedidoId, { quantidade: 3, precoUnitarioCentavos: 100, quantidadeRecebida: -1 })).rejects.toThrow(
      /itens_do_pedido_recebida_ate_quantidade/,
    );

    // O teto do contrato (2147483647) é o maior valor que as colunas `integer` guardam; um a mais o banco recusa
    await expect(inserirItem(pedidoId, { quantidade: 2_147_483_647, precoUnitarioCentavos: 2_147_483_647, quantidadeRecebida: 0 })).resolves.toBeTruthy();
    await expect(inserirItem(pedidoId, { quantidade: 2_147_483_648, precoUnitarioCentavos: 1, quantidadeRecebida: 0 })).rejects.toThrow(
      /out of range/i,
    );

    // A mesma barreira vale no UPDATE: receber além do encomendado falha mesmo que o domínio deixasse passar
    const itemId = await inserirItem(pedidoId, { quantidade: 2, precoUnitarioCentavos: 100, quantidadeRecebida: 1 });
    await expect(
      comoAquisicao(async (trx) => {
        await sql`UPDATE itens_do_pedido SET quantidade_recebida = 3 WHERE id = ${itemId}::uuid`.execute(trx);
      }),
    ).rejects.toThrow(/itens_do_pedido_recebida_ate_quantidade/);
  });

  test("[3.5] UNIQUE (codigo_de_barras) em exemplares_recebidos recusa o mesmo código em dois recebimentos, deste ou de outro pedido", async () => {
    const pedidoId = await inserirPedido({ situacao: "enviado" });
    const itemId = await inserirItem(pedidoId, { quantidade: 5, precoUnitarioCentavos: 100, quantidadeRecebida: 0 });
    const outroPedidoId = await inserirPedido({ situacao: "enviado" });
    const outroItemId = await inserirItem(outroPedidoId, { quantidade: 5, precoUnitarioCentavos: 100, quantidadeRecebida: 0 });

    const receber = (pedidoDoRecebimentoId: string, itemDoPedidoId: string, codigoDeBarras: string) =>
      comoAquisicao(async (trx) => {
        const recebimentoId = newUuidV7();
        await sql`INSERT INTO recebimentos (id, pedido_id) VALUES (${recebimentoId}::uuid, ${pedidoDoRecebimentoId}::uuid)`.execute(
          trx,
        );
        await sql`
          INSERT INTO exemplares_recebidos (id, recebimento_id, item_do_pedido_id, codigo_de_barras)
          VALUES (${newUuidV7()}::uuid, ${recebimentoId}::uuid, ${itemDoPedidoId}::uuid, ${codigoDeBarras})
        `.execute(trx);
      });

    await receber(pedidoId, itemId, "AB-0001");
    await expect(receber(pedidoId, itemId, "AB-0001")).rejects.toThrow(/exemplares_recebidos_codigo_de_barras_key/);
    await expect(receber(outroPedidoId, outroItemId, "AB-0001")).rejects.toThrow(/exemplares_recebidos_codigo_de_barras_key/);
    await expect(receber(outroPedidoId, outroItemId, "AB-0002")).resolves.toBeUndefined();
  });

  test("[CS-004] mod_aquisicao grava a trilha, mas recebe permission denied em circulacao.exemplares e acervo.obras", async () => {
    await expect(
      comoAquisicao(async (trx) => {
        await sql`SELECT count(*) FROM circulacao.exemplares`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      comoAquisicao(async (trx) => {
        await sql`SELECT count(*) FROM acervo.obras`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    // A trilha de auditoria aceita INSERT (RN de auditoria na mesma transação), mas não leitura
    await comoAquisicao(async (trx) => {
      await sql`
        INSERT INTO auditoria.eventos (id, request_id, acao, tipo_recurso, resultado)
        VALUES (${newUuidV7()}::uuid, 'req-acq', 'pedido.aberto', 'pedido', 'sucesso')
      `.execute(trx);
    });
    await expect(
      comoAquisicao(async (trx) => {
        await sql`SELECT count(*) FROM auditoria.eventos`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  test("[CS-004] a outra direção também fecha: Circulação e Acervo não leem o schema aquisicao", async () => {
    for (const scope of [
      { role: "mod_circulacao", searchPath: "circulacao" },
      { role: "mod_acervo", searchPath: "acervo" },
    ]) {
      await expect(
        runInUnitOfWork(managed.db, scope, async (trx) => {
          await sql`SELECT count(*) FROM aquisicao.pedidos`.execute(trx);
        }),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  test("recebimentos só acrescentam: a role não atualiza nem apaga recebimentos e exemplares_recebidos, e não apaga pedidos", async () => {
    const pedidoId = await inserirPedido({ situacao: "enviado" });
    const itemId = await inserirItem(pedidoId, { quantidade: 2, precoUnitarioCentavos: 100, quantidadeRecebida: 0 });
    const recebimentoId = newUuidV7();
    await comoAquisicao(async (trx) => {
      await sql`INSERT INTO recebimentos (id, pedido_id) VALUES (${recebimentoId}::uuid, ${pedidoId}::uuid)`.execute(trx);
      await sql`
        INSERT INTO exemplares_recebidos (id, recebimento_id, item_do_pedido_id, codigo_de_barras)
        VALUES (${newUuidV7()}::uuid, ${recebimentoId}::uuid, ${itemId}::uuid, 'ZZ-0001')
      `.execute(trx);
    });

    const forbidden = [
      sql`UPDATE recebimentos SET recebido_em = now()`,
      sql`DELETE FROM recebimentos`,
      sql`UPDATE exemplares_recebidos SET codigo_de_barras = 'ZZ-9999'`,
      sql`DELETE FROM exemplares_recebidos`,
      sql`DELETE FROM itens_do_pedido`,
      sql`DELETE FROM pedidos`,
    ];
    for (const statement of forbidden) {
      await expect(
        comoAquisicao(async (trx) => {
          await statement.execute(trx);
        }),
      ).rejects.toThrow(/permission denied/i);
    }

    // Pedido e item, ao contrário, se atualizam (estado, versão e saldo recebido)
    await comoAquisicao(async (trx) => {
      await sql`UPDATE pedidos SET situacao = 'enviado', versao = versao + 1 WHERE id = ${pedidoId}::uuid`.execute(trx);
      await sql`UPDATE itens_do_pedido SET quantidade_recebida = 1 WHERE id = ${itemId}::uuid`.execute(trx);
    });
  });
});

const OBRA_A = "0193b2c0-0000-7000-8000-00000000000a";
const OBRA_B = "0193b2c0-0000-7000-8000-00000000000b";
const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T11:30:00.000Z";

/** Pedido `aberto` com o item A (3 exemplares a R$ 89,90) e o item B (1 exemplar a R$ 45,00): o cenário de [3.1]. */
function umPedidoAberto(): Pedido {
  return Pedido.abrir(
    {
      nomeFornecedor: "Livraria Central",
      itens: [
        { obraId: OBRA_A, quantidade: 3, precoUnitarioCentavos: 8990 },
        { obraId: OBRA_B, quantidade: 1, precoUnitarioCentavos: 4500 },
      ],
    },
    NOW,
  );
}

describe("KyselyPedidoRepository: gravação do agregado, versão, códigos e rollback (PostgreSQL / PGlite)", () => {
  let managed: ManagedDatabase;

  beforeAll(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await managed.close();
  });

  const inUnitOfWork = <T>(fn: (repo: ReturnType<typeof kyselyPedidoRepository>) => Promise<T>) =>
    runInUnitOfWork(managed.db, AQUISICAO_SCOPE, (trx) => fn(kyselyPedidoRepository(trx)));

  /** Grava um pedido `enviado` e devolve o que o banco guardou. */
  async function umPedidoEnviado(): Promise<Pedido> {
    const aberto = umPedidoAberto();
    await inUnitOfWork((repo) => repo.inserir(aberto));
    const enviado = aberto.enviar(1, NOW);
    await inUnitOfWork((repo) => repo.salvar(enviado, 1));
    return enviado;
  }

  const linhaDe = (pedido: Pedido, indiceDoItem: number, codigo: string) => ({
    itemId: pedido.props.itens[indiceDoItem]!.props.id,
    codigoDeBarras: CodigoDeBarras.de(codigo),
  });

  test("[1.1] inserir grava o pedido com os itens e buscarPorId devolve o mesmo agregado; id inexistente devolve null", async () => {
    const pedido = umPedidoAberto();
    await inUnitOfWork((repo) => repo.inserir(pedido));

    const encontrado = await inUnitOfWork((repo) => repo.buscarPorId(pedido.props.id));
    expect(encontrado?.props.nomeFornecedor.valor).toBe("Livraria Central");
    expect(encontrado?.props.situacao).toBe("aberto");
    expect(encontrado?.props.versao).toBe(1);
    expect(encontrado?.props.criadoEm).toBe(NOW);
    expect(encontrado?.props.enviadoEm).toBeNull();
    expect(encontrado?.props.recebimentos).toEqual([]);
    // Os itens voltam na ordem em que o pedido os abriu, com os totais recalculados
    expect(encontrado?.props.itens.map((item) => item.props.obraId)).toEqual([OBRA_A, OBRA_B]);
    expect(encontrado?.props.itens.map((item) => item.total.centavos)).toEqual([26970, 4500]);
    expect(encontrado?.total.centavos).toBe(31470);

    await expect(inUnitOfWork((repo) => repo.buscarPorId(newUuidV7()))).resolves.toBeNull();
  });

  test("[2.1] [2.3] salvar grava só se a versão do banco for a esperada; a defasada vira version-conflict com currentVersion", async () => {
    const pedido = umPedidoAberto();
    await inUnitOfWork((repo) => repo.inserir(pedido));

    const enviado = pedido.enviar(1, LATER);
    await inUnitOfWork((repo) => repo.salvar(enviado, 1));
    const salvo = await inUnitOfWork((repo) => repo.buscarPorId(pedido.props.id));
    expect(salvo?.props).toMatchObject({ situacao: "enviado", versao: 2, enviadoEm: LATER, atualizadoEm: LATER });

    // Segunda gravação com a versão antiga: o banco já está na 2
    await expect(inUnitOfWork((repo) => repo.salvar(pedido.cancelar(1, LATER), 1))).rejects.toMatchObject({
      code: "version-conflict",
      currentVersion: 2,
    });
    const inalterado = await inUnitOfWork((repo) => repo.buscarPorId(pedido.props.id));
    expect(inalterado?.props.situacao).toBe("enviado");

    // Pedido que não existe mais: not-found, não conflito
    const inexistente = umPedidoAberto();
    await expect(inUnitOfWork((repo) => repo.salvar(inexistente.enviar(1, LATER), 1))).rejects.toMatchObject({ code: "not-found" });
  });

  test("[3.1] [7.2] salvar com recebimento novo grava o recebimento, os códigos e o saldo do item, e buscarPorId devolve os recebimentos em ordem", async () => {
    const enviado = await umPedidoEnviado();
    const primeiro = enviado.receber(2, [linhaDe(enviado, 0, "ab-0001"), linhaDe(enviado, 0, "AB-0002")], LATER);
    await inUnitOfWork((repo) => repo.salvar(primeiro.pedido, 2, primeiro.recebimento));
    const segundo = primeiro.pedido.receber(3, [linhaDe(enviado, 1, "BB-0001")], LATER);
    await inUnitOfWork((repo) => repo.salvar(segundo.pedido, 3, segundo.recebimento));

    const encontrado = await inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id));
    expect(encontrado?.props).toMatchObject({ situacao: "recebido-em-parte", versao: 4 });
    expect(encontrado?.props.itens.map((item) => [item.props.quantidadeRecebida, item.saldo])).toEqual([
      [2, 1],
      [1, 0],
    ]);
    expect(encontrado?.props.recebimentos.map((recebimento) => recebimento.id)).toEqual([primeiro.recebimento.id, segundo.recebimento.id]);
    expect(encontrado?.props.recebimentos[0]?.recebidoEm).toBe(LATER);
    expect(encontrado?.props.recebimentos[0]?.exemplares.map((exemplar) => [exemplar.codigoDeBarras.valor, exemplar.obraId])).toEqual([
      ["AB-0001", OBRA_A],
      ["AB-0002", OBRA_A],
    ]);
    expect(encontrado?.props.recebimentos[1]?.exemplares.map((exemplar) => exemplar.itemId)).toEqual([enviado.props.itens[1]?.props.id]);
  });

  test("[3.5] buscarCodigosDeBarrasRecebidos devolve só os códigos já recebidos, e o mesmo código em outro recebimento vira codigo-de-barras-ja-cadastrado sem gravar nada", async () => {
    const enviado = await umPedidoEnviado();
    const primeiro = enviado.receber(2, [linhaDe(enviado, 0, "DUP-0001")], LATER);
    await inUnitOfWork((repo) => repo.salvar(primeiro.pedido, 2, primeiro.recebimento));

    await expect(
      inUnitOfWork((repo) => repo.buscarCodigosDeBarrasRecebidos([CodigoDeBarras.de("DUP-0001"), CodigoDeBarras.de("NEW-0001")])),
    ).resolves.toEqual([CodigoDeBarras.de("DUP-0001")]);
    await expect(inUnitOfWork((repo) => repo.buscarCodigosDeBarrasRecebidos([]))).resolves.toEqual([]);

    // O mesmo código lido de novo (neste ou em outro pedido) esbarra no UNIQUE (codigo_de_barras)
    const deNovo = primeiro.pedido.receber(3, [linhaDe(enviado, 0, "dup-0001")], LATER);
    await expect(inUnitOfWork((repo) => repo.salvar(deNovo.pedido, 3, deNovo.recebimento))).rejects.toMatchObject({
      code: "codigo-de-barras-ja-cadastrado",
    });
    const outro = await umPedidoEnviado();
    const codigoAlheio = outro.receber(2, [linhaDe(outro, 0, "DUP-0001")], LATER);
    await expect(inUnitOfWork((repo) => repo.salvar(codigoAlheio.pedido, 2, codigoAlheio.recebimento))).rejects.toMatchObject({
      code: "codigo-de-barras-ja-cadastrado",
    });

    // A transação do recebimento recusado voltou inteira: pedido, saldo e recebimentos como estavam
    const inalterado = await inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id));
    expect(inalterado?.props.versao).toBe(3);
    expect(inalterado?.props.itens[0]?.props.quantidadeRecebida).toBe(1);
    expect(inalterado?.props.recebimentos).toHaveLength(1);
    const intacto = await inUnitOfWork((repo) => repo.buscarPorId(outro.props.id));
    expect(intacto?.props).toMatchObject({ situacao: "enviado", versao: 2 });
    expect(intacto?.props.recebimentos).toEqual([]);
  });

  test("[3.5] outra violação de unicidade (o mesmo id de recebimento) não vira codigo-de-barras-ja-cadastrado: o erro do banco sobe como está", async () => {
    const enviado = await umPedidoEnviado();
    const primeiro = enviado.receber(2, [linhaDe(enviado, 0, "ID-0001")], LATER);
    await inUnitOfWork((repo) => repo.salvar(primeiro.pedido, 2, primeiro.recebimento));

    // Mesmo recebimento (mesmo id) gravado de novo, com um código novo: esbarra no PK de recebimentos, não no UNIQUE (codigo_de_barras)
    const segundo = primeiro.pedido.receber(3, [linhaDe(enviado, 1, "ID-0002")], LATER);
    const falha = await inUnitOfWork((repo) => repo.salvar(segundo.pedido, 3, primeiro.recebimento)).then(
      () => null,
      (error: unknown) => error,
    );

    expect(falha).toMatchObject({ code: "23505", constraint: "recebimentos_pkey" });
    expect(falha).not.toMatchObject({ code: "codigo-de-barras-ja-cadastrado" });
  });

  test("[3.3] [CS-002] se o domínio deixasse passar, o CHECK do banco recusa o saldo acima do encomendado e vira recebimento-excede-pedido", async () => {
    const enviado = await umPedidoEnviado();
    // Agregado montado à mão, fora das regras do domínio: o item B (1 encomendado) com 2 recebidos
    const recebidoAlem = Pedido.reconstituir({
      ...enviado.props,
      versao: 3,
      itens: [
        enviado.props.itens[0]!,
        ItemDoPedido.reconstituir({ ...enviado.props.itens[1]!.props, quantidadeRecebida: 2 }),
      ],
    });
    const recebimento = {
      id: newUuidV7(),
      recebidoEm: LATER,
      exemplares: [
        { itemId: enviado.props.itens[1]!.props.id, obraId: OBRA_B, codigoDeBarras: CodigoDeBarras.de("CHK-0001") },
        { itemId: enviado.props.itens[1]!.props.id, obraId: OBRA_B, codigoDeBarras: CodigoDeBarras.de("CHK-0002") },
      ],
    };
    const forjado = Pedido.reconstituir({ ...recebidoAlem.props, recebimentos: [recebimento] });

    await expect(inUnitOfWork((repo) => repo.salvar(forjado, 2, recebimento))).rejects.toMatchObject({
      code: "recebimento-excede-pedido",
    });
    const inalterado = await inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id));
    expect(inalterado?.props).toMatchObject({ situacao: "enviado", versao: 2 });
    expect(inalterado?.props.itens[1]?.props.quantidadeRecebida).toBe(0);
  });

  test("[3.6] [CS-002] duas confirmações em paralelo com a mesma versão: só uma grava, a outra recebe version-conflict e o saldo não passa do encomendado", async () => {
    const enviado = await umPedidoEnviado();
    // Cada bibliotecária leu o pedido na versão 2 e confirma o único exemplar que falta do item B (códigos diferentes)
    const [lidoPorAna, lidoPorBia] = await Promise.all([
      inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id)),
      inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id)),
    ]);
    const porAna = lidoPorAna!.receber(2, [linhaDe(enviado, 1, "ANA-0001")], LATER);
    const porBia = lidoPorBia!.receber(2, [linhaDe(enviado, 1, "BIA-0001")], LATER);

    const results = await Promise.allSettled([
      inUnitOfWork((repo) => repo.salvar(porAna.pedido, 2, porAna.recebimento)),
      inUnitOfWork((repo) => repo.salvar(porBia.pedido, 2, porBia.recebimento)),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict", currentVersion: 3 });
    const final = await inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id));
    expect(final?.props.itens[1]?.props.quantidadeRecebida).toBe(1);
    expect(final?.props.recebimentos).toHaveLength(1);
  });

  test("[3.7] falha depois de gravar os códigos, antes do COMMIT: pedido, itens e códigos ficam como estavam", async () => {
    const enviado = await umPedidoEnviado();
    const recebido = enviado.receber(2, [linhaDe(enviado, 0, "ROLL-0001"), linhaDe(enviado, 0, "ROLL-0002")], LATER);

    await expect(
      inUnitOfWork(async (repo) => {
        await repo.salvar(recebido.pedido, 2, recebido.recebimento);
        throw new Error("falha injetada antes do COMMIT");
      }),
    ).rejects.toThrow("falha injetada");

    const inalterado = await inUnitOfWork((repo) => repo.buscarPorId(enviado.props.id));
    expect(inalterado?.props).toMatchObject({ situacao: "enviado", versao: 2 });
    expect(inalterado?.props.itens.map((item) => item.props.quantidadeRecebida)).toEqual([0, 0]);
    expect(inalterado?.props.recebimentos).toEqual([]);
    await expect(
      inUnitOfWork((repo) => repo.buscarCodigosDeBarrasRecebidos([CodigoDeBarras.de("ROLL-0001"), CodigoDeBarras.de("ROLL-0002")])),
    ).resolves.toEqual([]);
  });

  test("[10.1]-[10.3] somarComprasPorFornecedor soma igual no repositório em memória e no PostgreSQL", async () => {
    // Um período só deste teste: os outros gravam em dezembro.
    const janeiro = { dataInicio: "2025-01-01", dataTermino: "2025-01-31" };
    const exercise = async (repo: PedidoRepository) => {
      const comprar = async (nomeFornecedor: string, quando: string): Promise<Pedido> => {
        const pedido = Pedido.abrir(
          {
            nomeFornecedor,
            itens: [
              { obraId: OBRA_A, quantidade: 3, precoUnitarioCentavos: 8990 },
              { obraId: OBRA_B, quantidade: 1, precoUnitarioCentavos: 2_147_483_647 },
            ],
          },
          quando,
        );
        await repo.inserir(pedido);
        return pedido;
      };
      await comprar("Alfa", "2024-12-31T23:59:59.999Z");
      const enviado = (await comprar("Alfa", "2025-01-01T00:00:00.000Z")).enviar(1, LATER);
      await repo.salvar(enviado, 1);
      const { pedido, recebimento } = enviado.receber(2, [linhaDe(enviado, 0, `REL-${newUuidV7().slice(-8)}`)], LATER);
      await repo.salvar(pedido, 2, recebimento);
      await comprar("Alfa", "2025-01-31T23:59:59.999Z");
      await repo.salvar((await comprar("Alfa", "2025-01-15T10:00:00.000Z")).cancelar(1, LATER), 1);
      await comprar("Beta", "2025-02-01T00:00:00.000Z");
      return {
        todos: await repo.somarComprasPorFornecedor(janeiro),
        abertos: await repo.somarComprasPorFornecedor({ ...janeiro, situacao: "aberto" }),
        vazio: await repo.somarComprasPorFornecedor({ dataInicio: "2020-01-01", dataTermino: "2020-01-31" }),
      };
    };

    const valorDoPedido = 3 * 8990 + 2_147_483_647;
    const expected = {
      todos: [
        {
          nomeFornecedor: "Alfa",
          pedidos: 2,
          exemplaresEncomendados: 8,
          exemplaresRecebidos: 1,
          valorEncomendadoCentavos: 2 * valorDoPedido,
          valorRecebidoCentavos: 8990,
        },
      ],
      abertos: [
        {
          nomeFornecedor: "Alfa",
          pedidos: 1,
          exemplaresEncomendados: 4,
          exemplaresRecebidos: 0,
          valorEncomendadoCentavos: valorDoPedido,
          valorRecebidoCentavos: 0,
        },
      ],
      vazio: [],
    };
    expect(await exercise(new InMemoryPedidoRepository())).toEqual(expected);
    expect(await inUnitOfWork(exercise)).toEqual(expected);
  });

  test("[7.1] listar filtra por situação, ordena por id DESC e o cursor percorre cada pedido uma única vez", async () => {
    const isolado = createManagedDatabase({ databaseUrl: "pglite://memory" });
    try {
      await migrateDatabase(isolado, MIGRATIONS_DIR);
      const noIsolado = <T>(fn: (repo: ReturnType<typeof kyselyPedidoRepository>) => Promise<T>) =>
        runInUnitOfWork(isolado.db, AQUISICAO_SCOPE, (trx) => fn(kyselyPedidoRepository(trx)));

      const ids: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        const pedido = umPedidoAberto();
        await noIsolado((repo) => repo.inserir(pedido));
        // pedidos 1 e 3 são enviados; os outros ficam abertos
        if (index % 2 === 1) await noIsolado((repo) => repo.salvar(pedido.enviar(1, LATER), 1));
        ids.push(pedido.props.id);
      }

      const enviado = await noIsolado((repo) => repo.listar({ situacao: "enviado", limit: 20 }));
      expect(enviado.items.map((pedido) => pedido.props.id)).toEqual([ids[3], ids[1]]);
      expect(enviado.items.every((pedido) => pedido.props.situacao === "enviado")).toBe(true);
      expect(enviado.nextCursor).toBeNull();
      // Cada página já traz os itens do pedido
      expect(enviado.items[0]?.props.itens).toHaveLength(2);

      const vistos: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await noIsolado((repo) => repo.listar({ limit: 2, ...(cursor ? { cursor } : {}) }));
        vistos.push(...page.items.map((pedido) => pedido.props.id));
        cursor = page.nextCursor ?? undefined;
        pages += 1;
      } while (cursor);
      expect(pages).toBe(3);
      expect(vistos).toEqual([...ids].reverse());

      await expect(noIsolado((repo) => repo.listar({ limit: 2, cursor: "lixo" }))).rejects.toMatchObject({
        code: "validation-error",
      });
    } finally {
      await isolado.close();
    }
  });
});

describe("Fatias da Aquisição sobre o PostgreSQL (PGlite): pipeline completo do mediador, atomicidade e concorrência", () => {
  let managed: ManagedDatabase;
  let circulacao: FakeCirculacaoFacade;
  let deps: AquisicaoDeps;
  let mediator: Mediator;
  const bibliotecaria = aPrincipal({ role: "bibliotecaria" });

  beforeEach(async () => {
    managed = createManagedDatabase({ databaseUrl: "pglite://memory" });
    await migrateDatabase(managed, MIGRATIONS_DIR);
    circulacao = new FakeCirculacaoFacade();
    deps = {
      acervo: {
        buscarObra: async (id) => ({ id, titulo: "Obra do Acervo", autores: [], assunto: "Teste", isbn: null }),
        buscarObrasPorIds: async (ids) =>
          new Map(ids.map((id) => [id, { id, titulo: "Obra do Acervo", autores: [], assunto: "Teste", isbn: null }])),
      },
      circulacao,
    };
    mediator = new Mediator({ db: managed.db });
  });

  afterEach(async () => {
    await managed.close();
  });

  /** Abre e envia um pedido de 1 exemplar pelas fatias reais; devolve o pedido `enviado` (versão 2). */
  async function umPedidoEnviadoDeUmExemplar() {
    const aberto = await mediator.send(
      criarInserirPedidoHandler(deps),
      { nomeFornecedor: "Livraria Central", itens: [{ obraId: OBRA_A, quantidade: 1, precoUnitarioCentavos: 8990 }] },
      { principal: bibliotecaria },
    );
    return mediator.send(criarEnviarPedidoHandler(deps), { pedidoId: aberto.id, versao: 1 }, { principal: bibliotecaria });
  }

  const acoesAuditadas = () =>
    runInUnitOfWork(managed.db, { role: "auditoria_reader", searchPath: "auditoria" }, async (trx) => {
      const result = await sql<{ acao: string }>`SELECT acao FROM auditoria.eventos ORDER BY id`.execute(trx);
      return result.rows.map((row) => row.acao);
    });

  test("[3.1] [1.1] abre, envia e recebe pelo mediador: o pedido e o recebimento ficam no banco e a auditoria entra na mesma transação", async () => {
    const enviado = await umPedidoEnviadoDeUmExemplar();
    const result = await mediator.send(
      criarReceberExemplaresHandler(deps),
      { pedidoId: enviado.id, versao: 2, exemplares: [{ itemId: enviado.itens[0]!.id, codigoDeBarras: "AB-0001" }] },
      { principal: bibliotecaria },
    );

    expect(result.pedido).toMatchObject({ situacao: "recebido", versao: 3 });
    const gravado = await runInUnitOfWork(managed.db, AQUISICAO_SCOPE, (trx) =>
      kyselyPedidoRepository(trx).buscarPorId(enviado.id),
    );
    expect(gravado?.props.recebimentos[0]?.exemplares.map((exemplar) => exemplar.codigoDeBarras.valor)).toEqual(["AB-0001"]);
    await expect(acoesAuditadas()).resolves.toEqual([
      "pedido.aberto",
      "pedido.enviado",
      "pedido.exemplares_recebidos",
    ]);
    expect(circulacao.eventosRecebidos).toHaveLength(1);
  });

  test("[3.6] [CS-002] duas bibliotecárias confirmam o último exemplar ao mesmo tempo: só uma vence, a outra recebe version-conflict e o saldo fica em 1 de 1", async () => {
    const enviado = await umPedidoEnviadoDeUmExemplar();
    const receber = criarReceberExemplaresHandler(deps);
    const porExemplar = (codigoDeBarras: string) => ({ pedidoId: enviado.id, versao: 2, exemplares: [{ itemId: enviado.itens[0]!.id, codigoDeBarras }] });

    const results = await Promise.allSettled([
      mediator.send(receber, porExemplar("ANA-0001"), { principal: bibliotecaria }),
      mediator.send(receber, porExemplar("BIA-0001"), { principal: bibliotecaria }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "version-conflict" });
    const gravado = await runInUnitOfWork(managed.db, AQUISICAO_SCOPE, (trx) =>
      kyselyPedidoRepository(trx).buscarPorId(enviado.id),
    );
    expect(gravado?.props.itens[0]?.props.quantidadeRecebida).toBe(1);
    expect(gravado?.props.recebimentos).toHaveLength(1);
    expect(circulacao.eventosRecebidos).toHaveLength(1);
  });

  test("[3.7] falha ao gravar os códigos, depois do UPDATE do pedido: nada fica no banco, a auditoria do recebimento não entra e a Circulação não é chamada", async () => {
    const enviado = await umPedidoEnviadoDeUmExemplar();
    const depsComFalha: AquisicaoDeps = {
      ...deps,
      repositoryFor: (trx) => {
        const real = kyselyPedidoRepository(trx);
        return {
          inserir: (pedido) => real.inserir(pedido),
          buscarPorId: (id) => real.buscarPorId(id),
          buscarCodigosDeBarrasRecebidos: (codigosDeBarras) => real.buscarCodigosDeBarrasRecebidos(codigosDeBarras),
          listar: (filter) => real.listar(filter),
          somarComprasPorFornecedor: (filtro) => real.somarComprasPorFornecedor(filtro),
          salvar: async (pedido, versaoEsperada, recebimento) => {
            await real.salvar(pedido, versaoEsperada, recebimento);
            throw new Error("falha simulada depois de gravar os códigos");
          },
        };
      },
    };

    await expect(
      mediator.send(
        criarReceberExemplaresHandler(depsComFalha),
        { pedidoId: enviado.id, versao: 2, exemplares: [{ itemId: enviado.itens[0]!.id, codigoDeBarras: "ROLL-0001" }] },
        { principal: bibliotecaria },
      ),
    ).rejects.toThrow("falha simulada");

    const gravado = await runInUnitOfWork(managed.db, AQUISICAO_SCOPE, (trx) =>
      kyselyPedidoRepository(trx).buscarPorId(enviado.id),
    );
    expect(gravado?.props).toMatchObject({ situacao: "enviado", versao: 2 });
    expect(gravado?.props.recebimentos).toEqual([]);
    await expect(acoesAuditadas()).resolves.not.toContain("pedido.exemplares_recebidos");
    expect(circulacao.eventosRecebidos).toEqual([]);

    // A mesma confirmação, sem a falha, passa: o rollback não deixou o código preso
    await expect(
      mediator.send(
        criarReceberExemplaresHandler(deps),
        { pedidoId: enviado.id, versao: 2, exemplares: [{ itemId: enviado.itens[0]!.id, codigoDeBarras: "ROLL-0001" }] },
        { principal: bibliotecaria },
      ),
    ).resolves.toMatchObject({ pedido: { situacao: "recebido" } });
  });
});
