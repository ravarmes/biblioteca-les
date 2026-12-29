import { describe, expect, test } from "vitest";
import {
  AbrirPedidoRequestSchema,
  AtualizarTabelaDeMultaRequestSchema,
  CancelarEmprestimoRequestSchema,
  CatalogarObraRequestSchema,
  CodigoDeBarrasSchema,
  ExemplarDevolvidoEventV1Schema,
  ExemplaresRecebidosEventV1Schema,
  ExemplarNovoReservadoEventV1Schema,
  ListarEventosDeAuditoriaQuerySchema,
  ListarPedidosQuerySchema,
  PROBLEM_CODES,
  ReceberExemplaresRequestSchema,
  RelatorioDeComprasPorFornecedorQuerySchema,
  RelatorioDeObrasMaisEmprestadasQuerySchema,
  RelatorioDeReservasPorAlunoQuerySchema,
  SituacaoDoEmprestimoSchema,
  SituacaoDoPedidoSchema,
} from "./index.ts";

describe("Contratos Zod compartilhados (@biblioteca/contract)", () => {
  test("normaliza código de barras e rejeita campos extras (strict)", () => {
    expect(CodigoDeBarrasSchema.parse("  lib-001  ")).toBe("LIB-001");
    expect(() =>
      CatalogarObraRequestSchema.parse({
        titulo: "Clean Architecture",
        autores: ["Robert C. Martin"],
        assunto: "Engenharia de Software",
        extraField: true,
      }),
    ).toThrow();
  });

  test("valida faixa inteira da multa diária e janela temporal de auditoria", () => {
    expect(AtualizarTabelaDeMultaRequestSchema.parse({ valorDiarioCentavos: 100, versao: 1 })).toEqual({
      valorDiarioCentavos: 100,
      versao: 1,
    });
    expect(() => AtualizarTabelaDeMultaRequestSchema.parse({ valorDiarioCentavos: 0, versao: 1 })).toThrow();
    expect(() =>
      ListarEventosDeAuditoriaQuerySchema.parse({
        de: "2026-11-10T12:00:00Z",
        ate: "2026-11-10T11:00:00Z",
      }),
    ).toThrow();
  });

  test("valida payload de evento ExemplarDevolvido v1", () => {
    const parsed = ExemplarDevolvidoEventV1Schema.parse({
      eventoId: "0193b2c0-0000-7000-8000-000000000001",
      versaoEsquema: 1,
      ocorridoEm: "2026-11-10T14:00:00Z",
      exemplarId: "0193b2c0-0000-7000-8000-000000000002",
      codigoDeBarras: "lib-101",
      obraId: "0193b2c0-0000-7000-8000-000000000003",
      tituloObra: "Domain-Driven Design",
      reservaAtendida: null,
    });
    expect(parsed.codigoDeBarras).toBe("LIB-101");
  });

  test("[6.5] cancelar empréstimo exige motivo escrito, com até 200 caracteres, e a versão lida", () => {
    expect(CancelarEmprestimoRequestSchema.parse({ motivo: "  matrícula errada  ", versao: 1 })).toEqual({
      motivo: "matrícula errada",
      versao: 1,
    });
    expect(CancelarEmprestimoRequestSchema.parse({ motivo: "m".repeat(200), versao: 1 }).motivo).toHaveLength(200);
    for (const invalido of [
      { versao: 1 },
      { motivo: "", versao: 1 },
      { motivo: "   ", versao: 1 },
      { motivo: "m".repeat(201), versao: 1 },
      { motivo: "matrícula errada" },
      { motivo: "matrícula errada", versao: 0 },
      { motivo: "matrícula errada", versao: 1, canceladoPor: "outra pessoa" },
    ]) {
      expect(() => CancelarEmprestimoRequestSchema.parse(invalido)).toThrow();
    }
    expect(SituacaoDoEmprestimoSchema.options).toEqual(["ativo", "devolvido", "cancelado"]);
  });

  describe("Relatórios (ADR-0036)", () => {
    const RELATORIOS = [
      { nome: "reservas por aluno", schema: RelatorioDeReservasPorAlunoQuerySchema, aceita: "cancelada", recusa: "ativo" },
      { nome: "obras mais emprestadas", schema: RelatorioDeObrasMaisEmprestadasQuerySchema, aceita: "devolvido", recusa: "cancelado" },
      { nome: "compras por fornecedor", schema: RelatorioDeComprasPorFornecedorQuerySchema, aceita: "recebido-em-parte", recusa: "cancelado" },
    ];

    test.each(RELATORIOS)("[9.4] $nome: exige o período inteiro, com datas que existem, em ordem e de até 366 dias", ({ schema, aceita, recusa }) => {
      const camposRecusados = (filtro: Record<string, unknown>) =>
        schema.safeParse(filtro).error?.issues.map((issue) => issue.path.join(".")) ?? [];
      const novembro = { dataInicio: "2026-11-01", dataTermino: "2026-11-30" };

      expect(schema.parse(novembro)).toEqual(novembro);
      expect(schema.parse({ ...novembro, situacao: aceita })).toEqual({ ...novembro, situacao: aceita });
      expect(camposRecusados({ ...novembro, situacao: recusa })).toEqual(["situacao"]);
      expect(camposRecusados({})).toEqual(["dataInicio", "dataTermino"]);
      expect(() => schema.parse({ ...novembro, extra: "1" })).toThrow();

      expect(camposRecusados({ ...novembro, dataTermino: "30/11/2026" })).toEqual(["dataTermino", "dataTermino"]);
      expect(camposRecusados({ dataInicio: "2026-11-01", dataTermino: "2026-11-31" })).toEqual(["dataTermino"]);
      expect(camposRecusados({ dataInicio: "2027-02-29", dataTermino: "2027-03-01" })).toEqual(["dataInicio"]);
      expect(camposRecusados({ dataInicio: "0000-01-01", dataTermino: "0000-01-31" })).toEqual(["dataInicio", "dataTermino"]);
      expect(camposRecusados({ dataInicio: "0001-01-01", dataTermino: "0001-01-31" })).toEqual([]);

      expect(camposRecusados({ dataInicio: "2026-11-01", dataTermino: "2026-11-01" })).toEqual([]);
      expect(camposRecusados({ dataInicio: "2026-11-02", dataTermino: "2026-11-01" })).toEqual(["dataTermino"]);
      expect(camposRecusados({ dataInicio: "2028-01-01", dataTermino: "2028-12-31" })).toEqual([]);
      expect(camposRecusados({ dataInicio: "2028-01-01", dataTermino: "2029-01-01" })).toEqual(["dataTermino"]);
    });
  });

  describe("Aquisição (spec 006)", () => {
    const OBRA_A = "0193b2c0-0000-7000-8000-00000000000a";
    const OBRA_B = "0193b2c0-0000-7000-8000-00000000000b";
    const ITEM_A = "0193b2c0-0000-7000-8000-0000000000a1";
    const ITEM_B = "0193b2c0-0000-7000-8000-0000000000b1";

    const item = (overrides: Record<string, unknown> = {}) => ({
      obraId: OBRA_A,
      quantidade: 1,
      precoUnitarioCentavos: 8990,
      ...overrides,
    });

    function fieldsOf(parse: () => unknown): string[] {
      try {
        parse();
      } catch (err) {
        return (err as { issues: { path: (string | number)[] }[] }).issues.map((issue) => issue.path.join("."));
      }
      return [];
    }

    test("[1.1] abre pedido com fornecedor sem espaços nas pontas e itens inteiros em centavos", () => {
      const parsed = AbrirPedidoRequestSchema.parse({
        nomeFornecedor: "  Livraria Central  ",
        itens: [item(), item({ obraId: OBRA_B, quantidade: 3, precoUnitarioCentavos: 4500 })],
      });
      expect(parsed.nomeFornecedor).toBe("Livraria Central");
      expect(parsed.itens.map((i) => [i.quantidade, i.precoUnitarioCentavos])).toEqual([
        [1, 8990],
        [3, 4500],
      ]);
    });

    test("[1.2] quantidade e preço: 0, negativo e decimal são recusados com o campo apontado; 1 e 1 (limite) passam", () => {
      const abrir = (overrides: Record<string, unknown>) =>
        AbrirPedidoRequestSchema.parse({ nomeFornecedor: "Livraria Central", itens: [item(overrides)] });

      expect(abrir({ quantidade: 1, precoUnitarioCentavos: 1 }).itens[0]).toMatchObject({ quantidade: 1, precoUnitarioCentavos: 1 });

      for (const quantidade of [0, -1, 1.5]) {
        expect(fieldsOf(() => abrir({ quantidade }))).toEqual(["itens.0.quantidade"]);
      }
      for (const precoUnitarioCentavos of [0, -1, 89.9]) {
        expect(fieldsOf(() => abrir({ precoUnitarioCentavos }))).toEqual(["itens.0.precoUnitarioCentavos"]);
      }
    });

    test("[1.2] teto numérico: quantidade e preço aceitam 2147483647 (integer do banco) e recusam 2147483648 apontando o campo", () => {
      const abrir = (overrides: Record<string, unknown>) =>
        AbrirPedidoRequestSchema.parse({ nomeFornecedor: "Livraria Central", itens: [item(overrides)] });

      expect(abrir({ quantidade: 2_147_483_647 }).itens[0]?.quantidade).toBe(2_147_483_647);
      expect(abrir({ precoUnitarioCentavos: 2_147_483_647 }).itens[0]?.precoUnitarioCentavos).toBe(2_147_483_647);
      expect(fieldsOf(() => abrir({ quantidade: 2_147_483_648 }))).toEqual(["itens.0.quantidade"]);
      expect(fieldsOf(() => abrir({ precoUnitarioCentavos: 2_147_483_648 }))).toEqual(["itens.0.precoUnitarioCentavos"]);
    });

    test("[1.3] fornecedor vazio ou só com espaços, lista de itens vazia ou com 101 e campo desconhecido são recusados", () => {
      const abrir = (body: Record<string, unknown>) =>
        AbrirPedidoRequestSchema.parse({ nomeFornecedor: "Livraria Central", itens: [item()], ...body });

      expect(fieldsOf(() => abrir({ nomeFornecedor: "" }))).toEqual(["nomeFornecedor"]);
      expect(fieldsOf(() => abrir({ nomeFornecedor: "    " }))).toEqual(["nomeFornecedor"]);
      expect(abrir({ nomeFornecedor: "F".repeat(200) }).nomeFornecedor).toHaveLength(200);
      expect(fieldsOf(() => abrir({ nomeFornecedor: "F".repeat(201) }))).toEqual(["nomeFornecedor"]);

      expect(fieldsOf(() => abrir({ itens: [] }))).toEqual(["itens"]);
      expect(abrir({ itens: Array.from({ length: 100 }, () => item()) }).itens).toHaveLength(100);
      expect(fieldsOf(() => abrir({ itens: Array.from({ length: 101 }, () => item()) }))).toEqual(["itens"]);

      expect(() => abrir({ extra: true })).toThrow();
      expect(() => abrir({ itens: [item({ extra: true })] })).toThrow();
      expect(() => abrir({ itens: [item({ obraId: "não-é-uuid" })] })).toThrow();
    });

    test("[3.1] [3.5] recebimento normaliza os códigos e recusa lista vazia, com 101, código fora do padrão e código repetido no corpo", () => {
      const receber = (exemplares: unknown[], versao: number = 1) =>
        ReceberExemplaresRequestSchema.parse({ versao, exemplares });
      const exemplar = (codigoDeBarras: string, itemId: string = ITEM_A) => ({ itemId, codigoDeBarras });

      expect(receber([exemplar(" ab-0001 "), exemplar("AB-0002")]).exemplares.map((recebido) => recebido.codigoDeBarras)).toEqual(["AB-0001", "AB-0002"]);

      expect(fieldsOf(() => receber([]))).toEqual(["exemplares"]);
      const hundred = Array.from({ length: 100 }, (_, i) => exemplar(`LIB-${String(i).padStart(4, "0")}`));
      expect(receber(hundred).exemplares).toHaveLength(100);
      expect(fieldsOf(() => receber([...hundred, exemplar("LIB-9999")]))).toEqual(["exemplares"]);

      expect(fieldsOf(() => receber([exemplar("ab 01")]))).toEqual(["exemplares.0.codigoDeBarras"]);
      expect(fieldsOf(() => receber([exemplar("AB-0001")], 0))).toEqual(["versao"]);

      // O mesmo código lido duas vezes na mesma confirmação, ainda que com caixa e itens diferentes
      expect(fieldsOf(() => receber([exemplar("AB-0001"), exemplar("ab-0001", ITEM_B)]))).toEqual(["exemplares.1.codigoDeBarras"]);
      expect(() => receber([{ itemId: ITEM_A, codigoDeBarras: "AB-0001", extra: 1 }])).toThrow();
    });

    test("[7.1] filtro por estado aceita só os 6 estados do pedido e a paginação segue ADR-0020", () => {
      for (const situacao of ["aberto", "enviado", "recebido-em-parte", "recebido", "cancelado", "encerrado"]) {
        expect(SituacaoDoPedidoSchema.parse(situacao)).toBe(situacao);
        expect(ListarPedidosQuerySchema.parse({ situacao }).situacao).toBe(situacao);
      }
      expect(() => SituacaoDoPedidoSchema.parse("draft")).toThrow();
      expect(ListarPedidosQuerySchema.parse({})).toEqual({ limit: 20 });
      expect(() => ListarPedidosQuerySchema.parse({ limit: 0 })).toThrow();
      expect(() => ListarPedidosQuerySchema.parse({ limit: 101 })).toThrow();
    });

    test("[4.5] evento ExemplaresRecebidos v1 normaliza os códigos e recusa versaoEsquema 2 e campo extra", () => {
      const evento = {
        eventoId: "0193b2c0-0000-7000-8000-000000000001",
        versaoEsquema: 1,
        ocorridoEm: "2026-12-21T14:00:00Z",
        pedidoId: "0193b2c0-0000-7000-8000-000000000002",
        recebimentoId: "0193b2c0-0000-7000-8000-000000000003",
        exemplares: [{ obraId: OBRA_A, codigoDeBarras: "ab-0001" }],
      };
      expect(ExemplaresRecebidosEventV1Schema.parse(evento).exemplares[0]?.codigoDeBarras).toBe("AB-0001");
      expect(() => ExemplaresRecebidosEventV1Schema.parse({ ...evento, versaoEsquema: 2 })).toThrow();
      expect(() => ExemplaresRecebidosEventV1Schema.parse({ ...evento, extra: true })).toThrow();
      expect(() => ExemplaresRecebidosEventV1Schema.parse({ ...evento, exemplares: [{ ...evento.exemplares[0], extra: 1 }] })).toThrow();
      expect(() => ExemplaresRecebidosEventV1Schema.parse({ ...evento, exemplares: [] })).toThrow();
    });

    test("[4.5] [5.1] evento ExemplarNovoReservado v1 exige a reserva atendida e recusa versaoEsquema 2 e campo extra", () => {
      const evento = {
        eventoId: "0193b2c0-0000-7000-8000-000000000001",
        versaoEsquema: 1,
        ocorridoEm: "2026-12-21T14:00:00Z",
        exemplarId: "0193b2c0-0000-7000-8000-000000000002",
        codigoDeBarras: "ab-0001",
        obraId: OBRA_A,
        tituloObra: "Domain-Driven Design",
        reservaAtendida: {
          reservaId: "0193b2c0-0000-7000-8000-000000000004",
          alunoId: "0193b2c0-0000-7000-8000-000000000005",
          matriculaAluno: "2026-0001",
          emailDestinatario: "ana@alu.edu.br",
          expiraEm: "2026-12-24T14:00:00Z",
        },
      };
      expect(ExemplarNovoReservadoEventV1Schema.parse(evento).codigoDeBarras).toBe("AB-0001");
      expect(() => ExemplarNovoReservadoEventV1Schema.parse({ ...evento, reservaAtendida: null })).toThrow();
      expect(() => ExemplarNovoReservadoEventV1Schema.parse({ ...evento, versaoEsquema: 2 })).toThrow();
      expect(() => ExemplarNovoReservadoEventV1Schema.parse({ ...evento, extra: true })).toThrow();
    });

    test("[2.2] [3.3] os dois problemas novos fazem parte do vocabulário de problemas", () => {
      expect(PROBLEM_CODES).toContain("situacao-do-pedido-invalida");
      expect(PROBLEM_CODES).toContain("recebimento-excede-pedido");
    });
  });
});
