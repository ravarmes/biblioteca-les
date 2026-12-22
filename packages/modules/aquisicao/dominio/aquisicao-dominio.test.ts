import { type ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { Dinheiro } from "./dinheiro.ts";
import { CodigoDeBarras, NomeDoFornecedor } from "./objetos-de-valor.ts";
import {
  ItemDoPedido,
  type LinhaDoRecebimento,
  Pedido,
  type SituacaoDoPedido,
  SITUACOES_DO_PEDIDO,
} from "./pedido.ts";

const OBRA_A = "0193b2c0-0000-7000-8000-00000000000a";
const OBRA_B = "0193b2c0-0000-7000-8000-00000000000b";
const NOW = "2026-12-21T10:00:00.000Z";
const LATER = "2026-12-21T11:30:00.000Z";

function problemOf(fn: () => unknown): ProblemError {
  try {
    fn();
  } catch (err) {
    return err as ProblemError;
  }
  throw new Error("Esperava um ProblemError");
}

/** Pedido `aberto` com o item A (3 exemplares a R$ 89,90) e o item B (1 exemplar a R$ 45,00): o cenário de [3.1]. */
function umPedidoAberto(): Pedido {
  return Pedido.abrir(
    {
      nomeFornecedor: "  Livraria Central  ",
      itens: [
        { obraId: OBRA_A, quantidade: 3, precoUnitarioCentavos: 8990 },
        { obraId: OBRA_B, quantidade: 1, precoUnitarioCentavos: 4500 },
      ],
    },
    NOW,
  );
}

/** O mesmo pedido já num estado qualquer, sem passar pelas transições (as transições são o que se testa). */
function naSituacao(situacao: SituacaoDoPedido): Pedido {
  return Pedido.reconstituir({ ...umPedidoAberto().props, situacao });
}

function itemIds(pedido: Pedido): { a: string; b: string } {
  return { a: pedido.props.itens[0]!.props.id, b: pedido.props.itens[1]!.props.id };
}

function linha(itemId: string, codigoDeBarras: string): LinhaDoRecebimento {
  return { itemId, codigoDeBarras: CodigoDeBarras.de(codigoDeBarras) };
}

describe("Objetos de valor da Aquisição (sem identidade, iguais pelo valor, nascem válidos)", () => {
  test("Dinheiro guarda centavos inteiros, soma, multiplica e recusa negativo, decimal e valor fora do inteiro seguro", () => {
    expect(Dinheiro.deCentavos(0).centavos).toBe(0);
    expect(Dinheiro.zero().ehIgualA(Dinheiro.deCentavos(0))).toBe(true);
    expect(Dinheiro.deCentavos(8990).somar(Dinheiro.deCentavos(13500)).centavos).toBe(22490);
    expect(Dinheiro.deCentavos(4500).multiplicarPor(3).centavos).toBe(13500);
    expect(Dinheiro.deCentavos(4500).multiplicarPor(0).ehIgualA(Dinheiro.zero())).toBe(true);
    expect(Dinheiro.deCentavos(150).ehIgualA(Dinheiro.deCentavos(150))).toBe(true);
    expect(Dinheiro.deCentavos(150).ehIgualA(Dinheiro.deCentavos(151))).toBe(false);
    expect(Dinheiro.deCentavos(Number.MAX_SAFE_INTEGER).centavos).toBe(Number.MAX_SAFE_INTEGER);

    for (const invalido of [-1, 0.5, 89.9, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const problem = problemOf(() => Dinheiro.deCentavos(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Valor em dinheiro inválido: use centavos inteiros, sem valor negativo.");
    }
    // Soma e produto também recusam o total que estoura o inteiro seguro (nada de ponto flutuante impreciso)
    expect(problemOf(() => Dinheiro.deCentavos(Number.MAX_SAFE_INTEGER).somar(Dinheiro.deCentavos(1))).code).toBe("validation-error");
    expect(problemOf(() => Dinheiro.deCentavos(Number.MAX_SAFE_INTEGER).multiplicarPor(2)).code).toBe("validation-error");
    expect(problemOf(() => Dinheiro.deCentavos(100).multiplicarPor(-1)).code).toBe("validation-error");
    expect(problemOf(() => Dinheiro.deCentavos(3).multiplicarPor(0.5)).code).toBe("validation-error");
  });

  test("[1.3] NomeDoFornecedor nasce sem espaços nas pontas, aceita 200 caracteres, recusa vazio e 201 e compara pelo valor", () => {
    expect(NomeDoFornecedor.de("  Livraria Central  ").valor).toBe("Livraria Central");
    expect(NomeDoFornecedor.de(" Livraria Central ").ehIgualA(NomeDoFornecedor.de("Livraria Central"))).toBe(true);
    expect(NomeDoFornecedor.de("Livraria Central").ehIgualA(NomeDoFornecedor.de("Livraria Norte"))).toBe(false);
    expect(NomeDoFornecedor.de("F".repeat(200)).valor).toHaveLength(200);
    expect(NomeDoFornecedor.de(`  ${"F".repeat(200)}  `).valor).toHaveLength(200);

    for (const invalido of ["", "   ", "F".repeat(201)]) {
      const problem = problemOf(() => NomeDoFornecedor.de(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.errors?.map((e) => e.field)).toEqual(["nomeFornecedor"]);
    }
    expect(problemOf(() => NomeDoFornecedor.de("")).detail).toBe("Fornecedor inválido.");
    expect(problemOf(() => NomeDoFornecedor.de("")).errors?.[0]?.message).toBe("fornecedor não pode ficar vazio");
    expect(problemOf(() => NomeDoFornecedor.de("F".repeat(201))).detail).toBe("Fornecedor excede o limite.");
    expect(problemOf(() => NomeDoFornecedor.de("F".repeat(201))).errors?.[0]?.message).toBe(
      "fornecedor deve ter no máximo 200 caracteres",
    );
  });

  test("[3.1] CodigoDeBarras normaliza como a ADR-0006 (sem espaços nas pontas, maiúsculas), aceita 4 e 32 caracteres e recusa o resto", () => {
    expect(CodigoDeBarras.de(" ab-0001 ").valor).toBe("AB-0001");
    expect(CodigoDeBarras.de(" ab-0001 ").ehIgualA(CodigoDeBarras.de("AB-0001"))).toBe(true);
    expect(CodigoDeBarras.de("AB-0001").ehIgualA(CodigoDeBarras.de("AB-0002"))).toBe(false);
    expect(CodigoDeBarras.de("AB-1").valor).toBe("AB-1");
    expect(CodigoDeBarras.de("A".repeat(32)).valor).toHaveLength(32);

    for (const invalido of ["AB1", "A".repeat(33), "AB 0001", "AB_0001", "AB-0001!", ""]) {
      const problem = problemOf(() => CodigoDeBarras.de(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Código de barras inválido.");
      expect(problem.errors).toEqual([
        { field: "codigoDeBarras", message: "deve ter entre 4 e 32 caracteres alfanuméricos ou hífen" },
      ]);
    }
  });
});

describe("Agregado Pedido — abrir o pedido (spec 006, RN-09)", () => {
  test("[1.1] abre o pedido aberto, versão 1, fornecedor sem espaços, itens sem recebimento e totais 8990 + 13500 = 22490", () => {
    const pedido = Pedido.abrir(
      {
        nomeFornecedor: "  Livraria Central  ",
        itens: [
          { obraId: OBRA_A, quantidade: 1, precoUnitarioCentavos: 8990 },
          { obraId: OBRA_B, quantidade: 3, precoUnitarioCentavos: 4500 },
        ],
      },
      NOW,
    );

    expect(pedido.props).toMatchObject({
      situacao: "aberto",
      versao: 1,
      criadoEm: NOW,
      atualizadoEm: NOW,
      enviadoEm: null,
      canceladoEm: null,
      encerradoEm: null,
      recebimentos: [],
    });
    expect(pedido.props.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(pedido.props.nomeFornecedor.valor).toBe("Livraria Central");

    const [primeiro, segundo] = pedido.props.itens;
    expect(primeiro!.props).toMatchObject({ obraId: OBRA_A, quantidade: 1, quantidadeRecebida: 0 });
    expect(primeiro!.props.precoUnitario.centavos).toBe(8990);
    expect(primeiro!.total.centavos).toBe(8990);
    expect(primeiro!.saldo).toBe(1);
    expect(segundo!.props).toMatchObject({ obraId: OBRA_B, quantidade: 3, quantidadeRecebida: 0 });
    expect(segundo!.total.centavos).toBe(13500);
    expect(segundo!.saldo).toBe(3);
    expect(primeiro!.props.id).not.toBe(segundo!.props.id);
    expect(pedido.total.centavos).toBe(22490);
  });

  test("[1.2] quantidade e preço: 0, negativo e decimal são recusados apontando o campo; 1 e 1 (limite inferior) abrem o pedido", () => {
    const abrir = (item: { quantidade: number; precoUnitarioCentavos: number }) =>
      Pedido.abrir({ nomeFornecedor: "Livraria Central", itens: [{ obraId: OBRA_A, ...item }] }, NOW);

    const noLimite = abrir({ quantidade: 1, precoUnitarioCentavos: 1 });
    expect(noLimite.props.situacao).toBe("aberto");
    expect(noLimite.total.centavos).toBe(1);

    for (const quantidade of [0, -1, 1.5]) {
      const problem = problemOf(() => abrir({ quantidade, precoUnitarioCentavos: 100 }));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Item do pedido inválido.");
      expect(problem.errors).toEqual([{ field: "itens.0.quantidade", message: "quantidade deve ser um inteiro >= 1" }]);
    }
    for (const precoUnitarioCentavos of [0, -1, 89.9]) {
      const problem = problemOf(() => abrir({ quantidade: 1, precoUnitarioCentavos }));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Item do pedido inválido.");
      expect(problem.errors).toEqual([
        { field: "itens.0.precoUnitarioCentavos", message: "preço unitário deve ser um inteiro de centavos >= 1" },
      ]);
    }

    // O índice do item inválido aparece no campo
    const segundo = problemOf(() =>
      Pedido.abrir(
        {
          nomeFornecedor: "Livraria Central",
          itens: [
            { obraId: OBRA_A, quantidade: 1, precoUnitarioCentavos: 100 },
            { obraId: OBRA_B, quantidade: 0, precoUnitarioCentavos: 100 },
          ],
        },
        NOW,
      ),
    );
    expect(segundo.errors?.[0]?.field).toBe("itens.1.quantidade");
  });

  test("[1.2] teto numérico: quantidade e preço de 2147483647 (limite do integer do banco) abrem o pedido; 2147483648 é recusado apontando o campo", () => {
    const TETO = 2_147_483_647;
    const abrir = (item: { quantidade: number; precoUnitarioCentavos: number }) =>
      Pedido.abrir({ nomeFornecedor: "Livraria Central", itens: [{ obraId: OBRA_A, ...item }] }, NOW);

    // No teto da quantidade (com preço baixo) e no teto do preço (com quantidade baixa) o total ainda cabe
    expect(abrir({ quantidade: TETO, precoUnitarioCentavos: 1 }).total.centavos).toBe(TETO);
    expect(abrir({ quantidade: 1, precoUnitarioCentavos: TETO }).total.centavos).toBe(TETO);

    const quantidadeAcimaDoTeto = problemOf(() => abrir({ quantidade: TETO + 1, precoUnitarioCentavos: 1 }));
    expect(quantidadeAcimaDoTeto.code).toBe("validation-error");
    expect(quantidadeAcimaDoTeto.detail).toBe("Item do pedido inválido.");
    expect(quantidadeAcimaDoTeto.errors).toEqual([{ field: "itens.0.quantidade", message: "quantidade deve ser no máximo 2147483647" }]);

    const precoAcimaDoTeto = problemOf(() => abrir({ quantidade: 1, precoUnitarioCentavos: TETO + 1 }));
    expect(precoAcimaDoTeto.code).toBe("validation-error");
    expect(precoAcimaDoTeto.errors).toEqual([
      { field: "itens.0.precoUnitarioCentavos", message: "preço unitário deve ser no máximo 2147483647 centavos" },
    ]);
  });

  test("[1.2] total fora do inteiro seguro é recusado na abertura (400), no item e na soma do pedido, e nada chega a ser gravado", () => {
    const TETO = 2_147_483_647;
    // Cada campo cabe no integer do banco, mas 2147483647 x 2147483647 passa de Number.MAX_SAFE_INTEGER
    const item = problemOf(() =>
      Pedido.abrir(
        { nomeFornecedor: "Livraria Central", itens: [{ obraId: OBRA_A, quantidade: TETO, precoUnitarioCentavos: TETO }] },
        NOW,
      ),
    );
    expect(item.code).toBe("validation-error");
    expect(item.status).toBe(400);
    expect(item.errors).toEqual([
      { field: "itens.0.precoUnitarioCentavos", message: "total do item (quantidade x preço) passa do limite de dinheiro" },
    ]);

    // Cada item cabe sozinho (4,5e15 < 9,007e15), mas os três juntos passam de MAX_SAFE_INTEGER
    const grande = { quantidade: 2_000_000_000, precoUnitarioCentavos: 2_000_000 };
    expect(Pedido.abrir({ nomeFornecedor: "Livraria Central", itens: [{ obraId: OBRA_A, ...grande }] }, NOW).total.centavos).toBe(
      4_000_000_000_000_000,
    );
    const soma = problemOf(() =>
      Pedido.abrir(
        {
          nomeFornecedor: "Livraria Central",
          itens: [
            { obraId: OBRA_A, ...grande },
            { obraId: OBRA_B, ...grande },
            { obraId: OBRA_A, ...grande },
          ],
        },
        NOW,
      ),
    );
    expect(soma.code).toBe("validation-error");
    expect(soma.detail).toBe("O total do pedido passa do limite de dinheiro.");
    expect(soma.errors).toEqual([{ field: "itens", message: "total do pedido passa do limite de dinheiro" }]);
  });

  test("[1.3] fornecedor vazio ou só com espaços e lista de itens vazia são recusados apontando o campo", () => {
    const item = { obraId: OBRA_A, quantidade: 1, precoUnitarioCentavos: 100 };
    for (const nomeFornecedor of ["", "   "]) {
      const problem = problemOf(() => Pedido.abrir({ nomeFornecedor, itens: [item] }, NOW));
      expect(problem.code).toBe("validation-error");
      expect(problem.errors?.map((e) => e.field)).toEqual(["nomeFornecedor"]);
    }
    const semItens = problemOf(() => Pedido.abrir({ nomeFornecedor: "Livraria Central", itens: [] }, NOW));
    expect(semItens.code).toBe("validation-error");
    expect(semItens.detail).toBe("O pedido precisa de ao menos um item.");
    expect(semItens.errors).toEqual([{ field: "itens", message: "informe ao menos um item" }]);
  });

  test("reconstitui o item e o pedido a partir do que veio do banco, sem revalidar nem mudar a versão", () => {
    const original = umPedidoAberto();
    const item = ItemDoPedido.reconstituir(original.props.itens[0]!.props);
    expect(item.props).toEqual(original.props.itens[0]!.props);
    expect(item.saldo).toBe(3);
    expect(Pedido.reconstituir(original.props).props).toBe(original.props);
  });

  test("a mesma obra em dois itens do mesmo pedido é aceita: cada item é independente", () => {
    const pedido = Pedido.abrir(
      {
        nomeFornecedor: "Livraria Central",
        itens: [
          { obraId: OBRA_A, quantidade: 1, precoUnitarioCentavos: 100 },
          { obraId: OBRA_A, quantidade: 2, precoUnitarioCentavos: 90 },
        ],
      },
      NOW,
    );
    expect(pedido.props.itens).toHaveLength(2);
    expect(pedido.total.centavos).toBe(280);
  });
});

describe("Agregado Pedido — enviar, cancelar e encerrar (spec 006, RN-10, RN-14)", () => {
  const OUTRAS_SITUACOES = (permitidas: readonly SituacaoDoPedido[]) =>
    SITUACOES_DO_PEDIDO.filter((situacao) => !permitidas.includes(situacao));

  test("a máquina do pedido tem os seis estados da spec", () => {
    expect(SITUACOES_DO_PEDIDO).toEqual(["aberto", "enviado", "recebido-em-parte", "recebido", "cancelado", "encerrado"]);
  });

  test("[2.1] envia o pedido aberto: enviado, enviadoEm preenchido pelo relógio, versão 2, e o original não muda", () => {
    const aberto = umPedidoAberto();
    const enviado = aberto.enviar(1, LATER);

    expect(enviado.props).toMatchObject({ situacao: "enviado", enviadoEm: LATER, versao: 2, atualizadoEm: LATER, canceladoEm: null });
    expect(enviado.props.id).toBe(aberto.props.id);
    expect(enviado.props.itens).toBe(aberto.props.itens);
    expect(aberto.props).toMatchObject({ situacao: "aberto", enviadoEm: null, versao: 1, atualizadoEm: NOW });
  });

  test("[2.2] enviar fora de aberto (enviado, recebido-em-parte, recebido, cancelado, encerrado) é situacao-do-pedido-invalida e nada muda", () => {
    for (const situacao of OUTRAS_SITUACOES(["aberto"])) {
      const pedido = naSituacao(situacao);
      const problem = problemOf(() => pedido.enviar(1, LATER));
      expect(problem.code).toBe("situacao-do-pedido-invalida");
      expect(problem.status).toBe(409);
      expect(problem.detail).toBe(`O pedido está em estado '${situacao}' e não pode ser enviado ao fornecedor.`);
      expect(pedido.props.situacao).toBe(situacao);
      expect(pedido.props.versao).toBe(1);
    }
  });

  test("[2.3] versão defasada no envio é version-conflict com currentVersion, antes de conferir o estado", () => {
    const aberto = umPedidoAberto();
    const versaoAntiga = problemOf(() => aberto.enviar(2, LATER));
    expect(versaoAntiga.code).toBe("version-conflict");
    expect(versaoAntiga.status).toBe(409);
    expect(versaoAntiga.currentVersion).toBe(1);
    expect(versaoAntiga.detail).toBe("O pedido foi alterado por outra operação; recarregue antes de continuar.");

    // A versão é a primeira conferência: pedido já cancelado e versão errada -> version-conflict, não situacao-do-pedido-invalida
    const cancelado = naSituacao("cancelado");
    expect(problemOf(() => cancelado.enviar(7, LATER)).code).toBe("version-conflict");
  });

  test("[6.1] cancela o pedido aberto e o enviado: cancelado, canceladoEm do relógio e versão + 1", () => {
    for (const situacao of ["aberto", "enviado"] as const) {
      const cancelado = naSituacao(situacao).cancelar(1, LATER);
      expect(cancelado.props).toMatchObject({ situacao: "cancelado", canceladoEm: LATER, versao: 2, atualizadoEm: LATER });
      expect(cancelado.props.encerradoEm).toBeNull();
    }
  });

  test("[6.2] [6.3] cancelar fora de aberto e enviado (recebido-em-parte, recebido, cancelado, encerrado) é situacao-do-pedido-invalida", () => {
    for (const situacao of OUTRAS_SITUACOES(["aberto", "enviado"])) {
      const pedido = naSituacao(situacao);
      const problem = problemOf(() => pedido.cancelar(1, LATER));
      expect(problem.code).toBe("situacao-do-pedido-invalida");
      expect(problem.detail).toBe(`O pedido está em estado '${situacao}' e não pode ser cancelado.`);
      expect(pedido.props.situacao).toBe(situacao);
    }
  });

  test("[6.3] versão defasada num pedido cancelável é version-conflict com currentVersion", () => {
    const problem = problemOf(() => naSituacao("enviado").cancelar(5, LATER));
    expect(problem.code).toBe("version-conflict");
    expect(problem.currentVersion).toBe(1);
  });

  test("[8.1] encerra o pedido recebido-em-parte: encerrado, encerradoEm, versão + 1, mantém quantidadeRecebida e o saldo como não entregue", () => {
    const enviado = umPedidoAberto().enviar(1, NOW);
    const ids = itemIds(enviado);
    const recebidoEmParte = enviado.receber(2, [linha(ids.a, "AB-0001"), linha(ids.a, "AB-0002")], NOW).pedido;
    expect(recebidoEmParte.props.situacao).toBe("recebido-em-parte");

    const encerrado = recebidoEmParte.encerrar(recebidoEmParte.props.versao, LATER);

    expect(encerrado.props).toMatchObject({ situacao: "encerrado", encerradoEm: LATER, versao: recebidoEmParte.props.versao + 1 });
    expect(encerrado.props.canceladoEm).toBeNull();
    const [itemA, itemB] = encerrado.props.itens;
    expect(itemA!.props.quantidadeRecebida).toBe(2);
    expect(itemA!.saldo).toBe(1); // o saldo que o fornecedor não entregou
    expect(itemB!.props.quantidadeRecebida).toBe(0);
    expect(itemB!.saldo).toBe(1);
    expect(encerrado.props.recebimentos).toEqual(recebidoEmParte.props.recebimentos);
  });

  test("[8.2] encerrar fora de recebido-em-parte (aberto, enviado, recebido, cancelado) é situacao-do-pedido-invalida e nada muda", () => {
    for (const situacao of OUTRAS_SITUACOES(["recebido-em-parte"]).filter((s) => s !== "encerrado")) {
      const pedido = naSituacao(situacao);
      const problem = problemOf(() => pedido.encerrar(1, LATER));
      expect(problem.code).toBe("situacao-do-pedido-invalida");
      expect(problem.detail).toBe(`O pedido está em estado '${situacao}' e não pode ser encerrado.`);
      expect(pedido.props.situacao).toBe(situacao);
    }
  });

  test("[8.2] versão defasada num pedido recebido-em-parte é version-conflict com currentVersion", () => {
    const recebidoEmParte = naSituacao("recebido-em-parte");
    const problem = problemOf(() => recebidoEmParte.encerrar(4, LATER));
    expect(problem.code).toBe("version-conflict");
    expect(problem.currentVersion).toBe(1);
  });

  test("[8.3] pedido encerrado não recebe, não envia, não cancela e não encerra de novo: tudo situacao-do-pedido-invalida", () => {
    const encerrado = naSituacao("encerrado");
    const { a } = itemIds(encerrado);
    expect(problemOf(() => encerrado.enviar(1, LATER)).code).toBe("situacao-do-pedido-invalida");
    expect(problemOf(() => encerrado.cancelar(1, LATER)).code).toBe("situacao-do-pedido-invalida");
    expect(problemOf(() => encerrado.encerrar(1, LATER)).code).toBe("situacao-do-pedido-invalida");
    const receber = problemOf(() => encerrado.receber(1, [linha(a, "AB-0001")], LATER));
    expect(receber.code).toBe("situacao-do-pedido-invalida");
    expect(receber.detail).toBe("O pedido está em estado 'encerrado' e não recebe exemplares.");
  });

  test("[6.3] pedido cancelado não cancela de novo, não envia, não encerra e não recebe", () => {
    const cancelado = naSituacao("cancelado");
    const { a } = itemIds(cancelado);
    expect(problemOf(() => cancelado.cancelar(1, LATER)).code).toBe("situacao-do-pedido-invalida");
    expect(problemOf(() => cancelado.enviar(1, LATER)).code).toBe("situacao-do-pedido-invalida");
    expect(problemOf(() => cancelado.encerrar(1, LATER)).code).toBe("situacao-do-pedido-invalida");
    expect(problemOf(() => cancelado.receber(1, [linha(a, "AB-0001")], LATER)).code).toBe("situacao-do-pedido-invalida");
  });
});

describe("Agregado Pedido — receber exemplares (spec 006, RN-11, RN-12)", () => {
  const umPedidoEnviado = () => umPedidoAberto().enviar(1, NOW);

  test("[3.1] recebe 2 de A: A fica com 2 recebidos e saldo 1, B intacto, recebido-em-parte, versão + 1, códigos normalizados e evento ExemplaresRecebidos", () => {
    const enviado = umPedidoEnviado();
    const { a } = itemIds(enviado);

    const { pedido, recebimento, evento } = enviado.receber(
      enviado.props.versao,
      [linha(a, " ab-0001 "), linha(a, "AB-0002")],
      LATER,
    );

    expect(pedido.props).toMatchObject({ situacao: "recebido-em-parte", versao: enviado.props.versao + 1, atualizadoEm: LATER });
    const [itemA, itemB] = pedido.props.itens;
    expect(itemA!.props.quantidadeRecebida).toBe(2);
    expect(itemA!.saldo).toBe(1);
    expect(itemB!.props.quantidadeRecebida).toBe(0);
    expect(itemB!.saldo).toBe(1);
    expect(enviado.props.itens[0]!.props.quantidadeRecebida).toBe(0); // o agregado lido não muda

    expect(recebimento.recebidoEm).toBe(LATER);
    expect(recebimento.exemplares.map((exemplar) => [exemplar.itemId, exemplar.obraId, exemplar.codigoDeBarras.valor])).toEqual([
      [a, OBRA_A, "AB-0001"],
      [a, OBRA_A, "AB-0002"],
    ]);
    expect(pedido.props.recebimentos).toEqual([recebimento]);

    expect(evento).toMatchObject({
      type: "ExemplaresRecebidos",
      ocorridoEm: LATER,
      pedidoId: pedido.props.id,
      recebimentoId: recebimento.id,
      exemplares: [
        { obraId: OBRA_A, codigoDeBarras: "AB-0001" },
        { obraId: OBRA_A, codigoDeBarras: "AB-0002" },
      ],
    });
    expect(evento.eventoId).toMatch(/^[0-9a-f-]{36}$/);
    expect(evento.eventoId).not.toBe(recebimento.id);
  });

  test("[3.1] os recebimentos se acumulam: cada confirmação é um Recebimento e o saldo vem da soma", () => {
    const enviado = umPedidoEnviado();
    const { a } = itemIds(enviado);
    const primeiro = enviado.receber(2, [linha(a, "AB-0001")], NOW);
    const segundo = primeiro.pedido.receber(primeiro.pedido.props.versao, [linha(a, "AB-0002")], LATER);

    expect(segundo.pedido.props.itens[0]!.props.quantidadeRecebida).toBe(2);
    expect(segundo.pedido.props.itens[0]!.saldo).toBe(1);
    expect(segundo.pedido.props.situacao).toBe("recebido-em-parte");
    expect(segundo.pedido.props.recebimentos.map((recebimento) => recebimento.id)).toEqual([primeiro.recebimento.id, segundo.recebimento.id]);
    expect(primeiro.recebimento.id).not.toBe(segundo.recebimento.id);
  });

  test("[3.2] receber exatamente o que falta (um de cada) fecha os dois itens e o pedido vira recebido", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);
    const primeiro = enviado.receber(2, [linha(a, "AB-0001"), linha(a, "AB-0002")], NOW).pedido;
    expect(primeiro.props.situacao).toBe("recebido-em-parte");

    const { pedido } = primeiro.receber(primeiro.props.versao, [linha(a, "AB-0003"), linha(b, "BB-0001")], LATER);

    expect(pedido.props.situacao).toBe("recebido");
    expect(pedido.props.itens.map((item) => item.saldo)).toEqual([0, 0]);
    expect(pedido.props.itens.map((item) => item.props.quantidadeRecebida)).toEqual([3, 1]);

    // Cada exemplar do evento leva a obra do item dele, não a do primeiro item do pedido
    const ultimoRecebimento = pedido.props.recebimentos[1]!;
    expect(ultimoRecebimento.exemplares.map((exemplar) => [exemplar.itemId, exemplar.obraId])).toEqual([
      [a, OBRA_A],
      [b, OBRA_B],
    ]);
  });

  test("[3.1] o evento ExemplaresRecebidos leva o obraId de cada item do lote misto", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);
    const { evento } = enviado.receber(2, [linha(b, "BB-0001"), linha(a, "AB-0001")], LATER);
    expect(evento.exemplares).toEqual([
      { obraId: OBRA_B, codigoDeBarras: "BB-0001" },
      { obraId: OBRA_A, codigoDeBarras: "AB-0001" },
    ]);
  });

  test("[3.2] recebe tudo de uma vez a partir de enviado: vai direto para recebido", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);
    const { pedido } = enviado.receber(
      2,
      [linha(a, "AB-0001"), linha(a, "AB-0002"), linha(a, "AB-0003"), linha(b, "BB-0001")],
      LATER,
    );
    expect(pedido.props.situacao).toBe("recebido");
  });

  test("[3.3] um exemplar a mais do que falta recusa o recebimento inteiro (recebimento-excede-pedido), inclusive o que caberia", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);
    const recebidoEmParte = enviado.receber(2, [linha(a, "AB-0001"), linha(a, "AB-0002")], NOW).pedido; // falta 1 de A

    // Falta 1 de A e o lote traz 2 de A: passa de 1, e o BB-0001 (que caberia) também não é recebido
    const problem = problemOf(() =>
      recebidoEmParte.receber(recebidoEmParte.props.versao, [linha(b, "BB-0001"), linha(a, "AB-0003"), linha(a, "AB-0004")], LATER),
    );
    expect(problem.code).toBe("recebimento-excede-pedido");
    expect(problem.status).toBe(409);
    expect(problem.detail).toBe(`O recebimento passa do encomendado: faltam 1 exemplar(es) do item ${a}, mas vieram 2.`);

    // O agregado lido não mudou: nem quantidades, nem versão, nem recebimentos
    expect(recebidoEmParte.props.itens.map((item) => item.props.quantidadeRecebida)).toEqual([2, 0]);
    expect(recebidoEmParte.props.versao).toBe(3);
    expect(recebidoEmParte.props.recebimentos).toHaveLength(1);
  });

  test("[3.3] o limite é exato: faltando 1, receber 1 passa e receber 2 recusa; a soma das linhas do mesmo item conta", () => {
    const enviado = umPedidoEnviado();
    const { b } = itemIds(enviado);
    expect(enviado.receber(2, [linha(b, "BB-0001")], LATER).pedido.props.situacao).toBe("recebido-em-parte");
    expect(problemOf(() => enviado.receber(2, [linha(b, "BB-0001"), linha(b, "BB-0002")], LATER)).code).toBe(
      "recebimento-excede-pedido",
    );

    // Várias linhas do mesmo item somam: 4 de A num item de 3
    const { a } = itemIds(enviado);
    const quatro = [linha(a, "AB-0001"), linha(a, "AB-0002"), linha(a, "AB-0003"), linha(a, "AB-0004")];
    expect(problemOf(() => enviado.receber(2, quatro, LATER)).code).toBe("recebimento-excede-pedido");
    expect(enviado.receber(2, quatro.slice(0, 3), LATER).pedido.props.itens[0]!.props.quantidadeRecebida).toBe(3);
  });

  test("[3.3] pedido recebido: qualquer exemplar novo recebe recebimento-excede-pedido, porque nada falta", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);
    const tudo = [linha(a, "AB-0001"), linha(a, "AB-0002"), linha(a, "AB-0003"), linha(b, "BB-0001")];
    const recebido = enviado.receber(2, tudo, NOW).pedido;
    expect(recebido.props.situacao).toBe("recebido");

    for (const itemId of [a, b]) {
      const problem = problemOf(() => recebido.receber(recebido.props.versao, [linha(itemId, "ZZ-0001")], LATER));
      expect(problem.code).toBe("recebimento-excede-pedido");
      expect(problem.status).toBe(409);
    }
  });

  test("[3.4] pedido aberto (ainda não enviado) e cancelado não recebem exemplares: situacao-do-pedido-invalida", () => {
    for (const situacao of ["aberto", "cancelado"] as const) {
      const pedido = naSituacao(situacao);
      const { a } = itemIds(pedido);
      const problem = problemOf(() => pedido.receber(1, [linha(a, "AB-0001")], LATER));
      expect(problem.code).toBe("situacao-do-pedido-invalida");
      expect(problem.detail).toBe(`O pedido está em estado '${situacao}' e não recebe exemplares.`);
      expect(pedido.props.itens[0]!.props.quantidadeRecebida).toBe(0);
    }
  });

  test("[3.6] versão defasada no recebimento é version-conflict com currentVersion e é a primeira conferência", () => {
    const enviado = umPedidoEnviado();
    const { a } = itemIds(enviado);
    const versaoAntiga = problemOf(() => enviado.receber(1, [linha(a, "AB-0001")], LATER));
    expect(versaoAntiga.code).toBe("version-conflict");
    expect(versaoAntiga.currentVersion).toBe(2);

    // Versão errada vence o estado inválido e o item desconhecido: ela é conferida antes de tudo
    const aberto = naSituacao("aberto");
    expect(problemOf(() => aberto.receber(9, [linha(a, "AB-0001")], LATER)).code).toBe("version-conflict");
  });

  test("itemId fora do pedido é not-found e é conferido antes do saldo, mesmo com outro item estourando", () => {
    const enviado = umPedidoEnviado();
    const { a } = itemIds(enviado);
    const itemAlheio = "0193b2c0-0000-7000-8000-0000000000ff";
    const problem = problemOf(() => enviado.receber(2, [linha(a, "AB-0001"), linha(itemAlheio, "AB-0002")], LATER));
    expect(problem.code).toBe("not-found");
    expect(problem.status).toBe(404);
    expect(problem.detail).toBe(`O item ${itemAlheio} não pertence a este pedido.`);

    const acimaDoSaldoEAlheio = [linha(a, "AB-0001"), linha(a, "AB-0002"), linha(a, "AB-0003"), linha(a, "AB-0004"), linha(itemAlheio, "ZZ-0001")];
    expect(problemOf(() => enviado.receber(2, acimaDoSaldoEAlheio, LATER)).code).toBe("not-found");
  });

  test("estado é conferido antes do item: pedido aberto com item desconhecido é situacao-do-pedido-invalida", () => {
    const aberto = naSituacao("aberto");
    const itemAlheio = "0193b2c0-0000-7000-8000-0000000000ff";
    expect(problemOf(() => aberto.receber(1, [linha(itemAlheio, "AB-0001")], LATER)).code).toBe("situacao-do-pedido-invalida");
  });

  test("confirmação sem exemplares ou com o mesmo código duas vezes é validation-error (o Recebimento não repete código)", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);

    const vazio = problemOf(() => enviado.receber(2, [], LATER));
    expect(vazio.code).toBe("validation-error");
    expect(vazio.detail).toBe("A confirmação de recebimento precisa de ao menos um exemplar.");
    expect(vazio.errors).toEqual([{ field: "exemplares", message: "informe ao menos um exemplar" }]);

    const repetido = problemOf(() => enviado.receber(2, [linha(a, "ab-0001"), linha(b, " AB-0001 ")], LATER));
    expect(repetido.code).toBe("validation-error");
    expect(repetido.detail).toBe("O código AB-0001 foi lido duas vezes na mesma confirmação.");
    expect(repetido.errors).toEqual([
      { field: "exemplares.1.codigoDeBarras", message: "código de barras repetido na mesma confirmação" },
    ]);
  });

  test("o estado derivado olha todos os itens: faltando só um deles o pedido segue recebido-em-parte", () => {
    const enviado = umPedidoEnviado();
    const { a, b } = itemIds(enviado);
    const soB = enviado.receber(2, [linha(b, "BB-0001")], LATER).pedido;
    expect(soB.props.situacao).toBe("recebido-em-parte");
    const todoA = soB.receber(3, [linha(a, "AB-0001"), linha(a, "AB-0002"), linha(a, "AB-0003")], LATER).pedido;
    expect(todoA.props.situacao).toBe("recebido");
  });

  test("o total do pedido não muda ao receber: é o encomendado, não o recebido", () => {
    const enviado = umPedidoEnviado();
    const { a } = itemIds(enviado);
    const { pedido } = enviado.receber(2, [linha(a, "AB-0001")], LATER);
    expect(pedido.total.centavos).toBe(31470); // 3 x 8990 + 1 x 4500
    expect(pedido.total.centavos).toBe(enviado.total.centavos);
  });
});
