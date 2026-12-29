import { newUuidV7, ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { Aluno, type AlunoDaSecretaria } from "./aluno.ts";
import { CalendarioAcademico, contarDiasDeAtraso, PRAZO_PADRAO_EM_DIAS_LETIVOS } from "./calendario.ts";
import { Emprestimo } from "./emprestimo.ts";
import { Exemplar } from "./exemplar.ts";
import { calcularMultaPorAtraso, Multa, type MultaProps } from "./multa.ts";
import {
  CodigoDeBarras,
  Dinheiro,
  Email,
  FixedClock,
  Matricula,
  somarDiasUtcIso,
  SystemClock,
} from "./objetos-de-valor.ts";
import { CIRCULACAO_SCOPE } from "./ports.ts";
import { Reserva } from "./reserva.ts";

describe("Domínio puro de Circulação (invariantes, máquina de estados e calendário)", () => {
  test("define CIRCULACAO_SCOPE como mod_circulacao no schema circulacao", () => {
    expect(CIRCULACAO_SCOPE).toEqual({ role: "mod_circulacao", searchPath: "circulacao" });
  });

  test("[RN-01] [RN-02] [RN-03] agregado Aluno: a raiz empresta até 3 ativos, recusa o 4º e a multa pendente e sincroniza nome/e-mail", () => {
    const alunoDaSecretaria: AlunoDaSecretaria = {
      matricula: Matricula.de("2026-0001"),
      nome: "  Ana Silva  ",
      email: Email.de("ana@alu.edu.br"),
      situacaoMatricula: "ativa",
      situacaoBruta: "MATRICULADO",
      codigoCurso: "CC",
    };
    const aluno = Aluno.daSecretaria(alunoDaSecretaria, "2026-11-10T10:00:00.000Z");
    expect(aluno.props.nome).toBe("Ana Silva");
    expect(aluno.props.matricula.valor).toBe("2026-0001");
    expect(aluno.props.email.valor).toBe("ana@alu.edu.br");

    expect(aluno.emprestimosAtivos).toHaveLength(0);
    expect(aluno.multasPendentes).toHaveLength(0);

    // A raiz empresta: cada tomarEmprestado abre o Emprestimo dentro do agregado e sobe a versão; o Aluno lido não muda
    const t1 = "2026-11-10T10:05:00.000Z";
    const dados = (exemplarId: string) => ({ exemplarId, obraId: "obra-1", dataEmprestimo: "2026-11-10", dataPrevista: "2026-11-30" });
    const primeiro = aluno.tomarEmprestado(dados("exemplar-1"), t1);
    expect(primeiro.emprestimo.props).toMatchObject({
      exemplarId: "exemplar-1",
      alunoId: aluno.props.id,
      obraId: "obra-1",
      dataEmprestimo: "2026-11-10",
      dataPrevista: "2026-11-30",
      situacao: "ativo",
    });
    expect(primeiro.aluno.emprestimosAtivos.map((emprestimo) => emprestimo.props.id)).toEqual([primeiro.emprestimo.props.id]);
    expect(primeiro.aluno.props.versao).toBe(2);
    expect(primeiro.aluno.props.atualizadoEm).toBe(t1);
    expect(aluno.emprestimosAtivos).toHaveLength(0);
    expect(aluno.props.versao).toBe(1);

    const segundo = primeiro.aluno.tomarEmprestado(dados("exemplar-2"), t1);
    const terceiro = segundo.aluno.tomarEmprestado(dados("exemplar-3"), t1);
    expect(terceiro.aluno.emprestimosAtivos.map((emprestimo) => emprestimo.props.exemplarId)).toEqual(["exemplar-1", "exemplar-2", "exemplar-3"]);
    expect(terceiro.aluno.props.versao).toBe(4);

    // O 4º: com 3 ativos, a própria raiz recusa (RN-02, "< 3" estrito) e nada muda
    try {
      terceiro.aluno.tomarEmprestado(dados("exemplar-4"), t1);
      expect.fail("Esperava limite-de-emprestimos-atingido");
    } catch (err) {
      expect((err as ProblemError).code).toBe("limite-de-emprestimos-atingido");
      expect((err as ProblemError).detail).toBe("O aluno Ana Silva já atingiu o limite de 3 empréstimos ativos.");
    }
    expect(terceiro.aluno.emprestimosAtivos).toHaveLength(3);

    // Lido do banco: com 3 ativos recusa; com 2, empresta
    const emprestimosAtivos = terceiro.aluno.emprestimosAtivos.map((emprestimo) => emprestimo.props);
    const comTres = Aluno.reconstituir(aluno.props, { emprestimosAtivos, multasPendentes: [] });
    expect(comTres.emprestimosAtivos).toHaveLength(3);
    expect(() => comTres.tomarEmprestado(dados("exemplar-4"), t1)).toThrowError(/limite de 3 empréstimos/);
    const comDois = Aluno.reconstituir(aluno.props, { emprestimosAtivos: emprestimosAtivos.slice(0, 2), multasPendentes: [] });
    expect(comDois.tomarEmprestado(dados("exemplar-4"), t1).aluno.emprestimosAtivos).toHaveLength(3);

    // Multa pendente, dentro do agregado, bloqueia empréstimo e renovação, e a recusa diz quanto o aluno deve
    const multaPendente: MultaProps = {
      id: "multa-1",
      alunoId: aluno.props.id,
      emprestimoId: primeiro.emprestimo.props.id,
      diasDeAtraso: 2,
      valorDiario: Dinheiro.deCentavos(100),
      valor: Dinheiro.deCentavos(200),
      situacao: "pendente",
      criadoEm: t1,
      quitadaEm: null,
      versao: 1,
    };
    const comMulta = Aluno.reconstituir(aluno.props, { emprestimosAtivos: [], multasPendentes: [multaPendente] });
    expect(comMulta.multasPendentes.map((multa) => multa.props.id)).toEqual(["multa-1"]);
    expect(aluno.totalDeMultasPendentes().ehIgualA(Dinheiro.zero())).toBe(true);
    const segundaMulta: MultaProps = { ...multaPendente, id: "multa-2", diasDeAtraso: 1, valor: Dinheiro.deCentavos(150) };
    const comDuasMultas = Aluno.reconstituir(aluno.props, { emprestimosAtivos: [], multasPendentes: [multaPendente, segundaMulta] });
    expect(comDuasMultas.totalDeMultasPendentes().formatar()).toBe("R$ 3,50");
    try {
      comMulta.tomarEmprestado(dados("exemplar-9"), t1);
      expect.fail("Esperava multa-pendente");
    } catch (err) {
      expect((err as ProblemError).code).toBe("multa-pendente");
      expect((err as ProblemError).detail).toBe(
        "O aluno Ana Silva (2026-0001) possui multa pendente de R$ 2,00 e não pode retirar exemplares.",
      );
    }
    try {
      comMulta.garantirQuePodeRenovar();
      expect.fail("Esperava multa-pendente na renovação");
    } catch (err) {
      expect((err as ProblemError).code).toBe("multa-pendente");
      expect((err as ProblemError).detail).toBe(
        "O aluno Ana Silva possui multa pendente de R$ 2,00; regularize antes de renovar.",
      );
    }
    expect(() => aluno.garantirQuePodeRenovar()).not.toThrow();

    // Reserva duplicada na mesma obra
    try {
      aluno.garantirQuePodeReservar(true);
      expect.fail("Esperava reserva-ja-existe");
    } catch (err) {
      expect((err as ProblemError).code).toBe("reserva-ja-existe");
      expect((err as ProblemError).detail).toBe("O aluno 2026-0001 já possui uma reserva ativa para esta obra.");
    }
    expect(() => aluno.garantirQuePodeReservar(false)).not.toThrow();

    // Sync com o mesmo e-mail (outro objeto, mesmo valor) e o nome com espaços não incrementa versão
    const mesmo = aluno.sincronizarComSecretaria(
      { ...alunoDaSecretaria, nome: " Ana Silva ", email: Email.de(" ana@ALU.EDU.BR ") },
      "2026-11-10T11:00:00.000Z",
    );
    expect(mesmo.props.versao).toBe(1);

    // Sync alterando apenas o e-mail incrementa versão
    const comEmailNovo = mesmo.sincronizarComSecretaria(
      { ...alunoDaSecretaria, email: Email.de("ana.novo@alu.edu.br") },
      "2026-11-10T11:30:00.000Z",
    );
    expect(comEmailNovo.props.versao).toBe(2);
    expect(comEmailNovo.props.email.valor).toBe("ana.novo@alu.edu.br");

    const comNomeNovo = comEmailNovo.sincronizarComSecretaria(
      { ...alunoDaSecretaria, email: Email.de("ana.novo@alu.edu.br"), nome: "Ana Maria Silva" },
      "2026-11-10T12:00:00.000Z",
    );
    expect(comNomeNovo.props.versao).toBe(3);
    expect(comNomeNovo.props.nome).toBe("Ana Maria Silva");

    // A sincronização muda só os dados do aluno: os empréstimos e as multas continuam no agregado
    const sincronizado = comMulta.sincronizarComSecretaria({ ...alunoDaSecretaria, nome: "Ana S." }, "2026-11-10T12:30:00.000Z");
    expect(sincronizado.props.nome).toBe("Ana S.");
    expect(sincronizado.multasPendentes).toHaveLength(1);
    const sincronizadoComEmprestimos = comTres.sincronizarComSecretaria({ ...alunoDaSecretaria, nome: "Ana S." }, "2026-11-10T12:30:00.000Z");
    expect(sincronizadoComEmprestimos.emprestimosAtivos).toHaveLength(3);
  });

  test("[RN-02] [RN-07] máquina de estados de Exemplar incrementa versão em toda transição e rejeita estados inválidos", () => {
    const t0 = "2026-11-10T10:00:00.000Z";
    const exemplar = Exemplar.cadastrar({ obraId: newUuidV7(), codigoDeBarras: " ex-001 " }, t0);
    expect(exemplar.props.codigoDeBarras.ehIgualA(CodigoDeBarras.de("EX-001"))).toBe(true);
    expect(exemplar.props.situacao).toBe("disponivel");
    expect(exemplar.props.versao).toBe(1);

    expect(() => exemplar.devolver(false, t0)).toThrowError(/não está emprestado/);
    expect(() => exemplar.retirarDaReserva(t0)).toThrowError(/precisa estar reservado/);
    expect(() => exemplar.liberarReserva(false, t0)).toThrowError(/não está no estado reservado/);

    const emprestado = exemplar.emprestar(t0);
    expect(emprestado.props.situacao).toBe("emprestado");
    expect(emprestado.props.versao).toBe(2);
    expect(() => emprestado.emprestar(t0)).toThrowError(/não pode ser emprestado/);
    expect(() => emprestado.darBaixa(2, t0)).toThrowError(/baixa definitiva/);

    const reservado = emprestado.devolver(true, t0);
    expect(reservado.props.situacao).toBe("reservado");
    expect(reservado.props.versao).toBe(3);

    const disponivelDeNovo = reservado.liberarReserva(false, t0);
    expect(disponivelDeNovo.props.situacao).toBe("disponivel");
    expect(disponivelDeNovo.props.versao).toBe(4);

    const aindaReservado = reservado.liberarReserva(true, t0);
    expect(aindaReservado.props.situacao).toBe("reservado");
    expect(aindaReservado.props.versao).toBe(4);

    const emprestadoDeNovo = reservado.retirarDaReserva(t0);
    expect(emprestadoDeNovo.props.situacao).toBe("emprestado");
    expect(emprestadoDeNovo.props.versao).toBe(4);

    const disponivelOutraVez = emprestadoDeNovo.devolver(false, t0);
    expect(disponivelOutraVez.props.versao).toBe(5);
    expect(() => disponivelOutraVez.darBaixa(99, t0)).toThrowError(/alterado/);
    const baixado = disponivelOutraVez.darBaixa(disponivelOutraVez.props.versao, t0);
    expect(baixado.props.situacao).toBe("baixado");
    expect(baixado.props.versao).toBe(6);
    expect(() => baixado.emprestar(t0)).toThrowError(/não pode ser emprestado/);
  });

  test("[RN-13] [ADR-0032] Exemplar.cadastrarReservado: o exemplar novo de obra com fila nasce reservado, com versão 1", () => {
    const t0 = "2026-12-21T10:00:00.000Z";
    const obraId = newUuidV7();
    const exemplar = Exemplar.cadastrarReservado({ obraId, codigoDeBarras: " aq-0001 " }, t0);

    expect(exemplar.props).toMatchObject({
      obraId,
      situacao: "reservado",
      versao: 1,
      criadoEm: t0,
      atualizadoEm: t0,
    });
    expect(exemplar.props.codigoDeBarras.ehIgualA(CodigoDeBarras.de("AQ-0001"))).toBe(true);
    expect(exemplar.props.id).not.toBe(Exemplar.cadastrarReservado({ obraId, codigoDeBarras: "AQ-0002" }, t0).props.id);
    expect(() => Exemplar.cadastrarReservado({ obraId, codigoDeBarras: "x" }, t0)).toThrowError(/Código de barras inválido/);

    // Daí em diante segue a máquina de sempre: retirada pelo aluno ou expiração da reserva
    expect(exemplar.retirarDaReserva(t0).props).toMatchObject({ situacao: "emprestado", versao: 2 });
    expect(exemplar.liberarReserva(false, t0).props).toMatchObject({ situacao: "disponivel", versao: 2 });
  });

  test("[RN-13] [ADR-0032] disponível -> reservado continua proibida: nenhuma transição leva o exemplar disponível à reserva", () => {
    const t0 = "2026-12-21T10:00:00.000Z";
    const disponivel = Exemplar.cadastrar({ obraId: newUuidV7(), codigoDeBarras: "AQ-0003" }, t0);
    expect(disponivel.props.situacao).toBe("disponivel");

    // Os dois caminhos que terminam em reservado partem de emprestado (devolução) ou de reservado (expiração da reserva)
    expect(() => disponivel.devolver(true, t0)).toThrowError(ProblemError);
    expect(() => disponivel.devolver(true, t0)).toThrowError(/não está emprestado/);
    expect(() => disponivel.liberarReserva(true, t0)).toThrowError(/não está no estado reservado/);
    expect(disponivel.props.situacao).toBe("disponivel");
  });

  test("[RN-04] [RN-05] calendário de 14 dias letivos, saneamento/ordenação de datas e cálculo de multa", () => {
    // 16 datas com duplicatas, fora de ordem e entradas inválidas (inclusive prefixo/sufixo ruim)
    const diasSujos = [
      "2026-11-30",
      "invalida",
      "x2026-12-01",
      "2026-12-01x",
      "2026-11-10",
      "2026-11-11",
      "2026-11-12",
      "2026-11-13",
      "2026-11-10",
      "2026-11-16",
      "2026-11-17",
      "2026-11-18",
      "2026-11-19",
      "2026-11-20",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
    ];
    const calendario = new CalendarioAcademico(diasSujos);
    expect(calendario.dias).toHaveLength(15);
    expect(calendario.dias[0]).toBe("2026-11-10");
    expect(calendario.dias.at(-1)).toBe("2026-11-30");
    expect(PRAZO_PADRAO_EM_DIAS_LETIVOS).toBe(14);
    expect(calendario.calcularDataPrevista("2026-11-10")).toBe("2026-11-30");
    expect(calendario.calcularDataPrevista("2026-11-10", 1)).toBe("2026-11-11");
    expect(() => calendario.calcularDataPrevista("2026-11-25")).toThrowError(/dias letivos suficientes/);
    expect(() => calendario.calcularDataPrevista("2026-11-10", 0)).toThrowError(/positiva/);

    expect(contarDiasDeAtraso("2026-11-30", "2026-11-29")).toBe(0);
    expect(contarDiasDeAtraso("2026-11-30", "2026-11-30")).toBe(0);
    expect(contarDiasDeAtraso("2026-11-30", "2026-12-03")).toBe(3);

    // Ambas as datas inválidas (devolução > prevista em ordem lexicográfica) lançam validation-error
    for (const [prevista, devolucao] of [
      ["2026-11-10", "2026-12-99"],
      ["2026-11-99", "2026-12-01"],
    ] as const) {
      try {
        contarDiasDeAtraso(prevista, devolucao);
        expect.fail("Deveria rejeitar data inválida");
      } catch (err) {
        expect((err as ProblemError).code).toBe("validation-error");
        expect((err as ProblemError).detail).toBe("Formato de data inválido no cálculo de atraso.");
      }
    }

    expect(calcularMultaPorAtraso(1, Dinheiro.deCentavos(1)).centavos).toBe(1);
    expect(calcularMultaPorAtraso(3, Dinheiro.deCentavos(100)).centavos).toBe(300);
    expect(calcularMultaPorAtraso(1, Dinheiro.deCentavos(250)).centavos).toBe(250);
    expect(() => calcularMultaPorAtraso(0, Dinheiro.deCentavos(100))).toThrowError(/positivos/);
    expect(() => calcularMultaPorAtraso(2, Dinheiro.zero())).toThrowError(/positivo/);

    expect(
      Multa.criarSeHouverAtraso({
        alunoId: newUuidV7(),
        emprestimoId: newUuidV7(),
        dataPrevistaYmd: "2026-11-30",
        dataDevolucaoYmd: "2026-11-30",
        valorDiario: Dinheiro.deCentavos(100),
        nowIso: "2026-11-30T15:00:00.000Z",
      }),
    ).toBeNull();

    const multa = Multa.criarSeHouverAtraso({
      alunoId: newUuidV7(),
      emprestimoId: newUuidV7(),
      dataPrevistaYmd: "2026-11-30",
      dataDevolucaoYmd: "2026-12-03",
      valorDiario: Dinheiro.deCentavos(250),
      nowIso: "2026-12-03T15:00:00.000Z",
    })!;
    expect(multa.props.diasDeAtraso).toBe(3);
    expect(multa.props.valor.ehIgualA(Dinheiro.deCentavos(750))).toBe(true);
    expect(() => multa.quitar(2, "2026-12-04T10:00:00.000Z")).toThrowError(/atualizada/);

    const quitada = multa.quitar(1, "2026-12-04T10:00:00.000Z");
    expect(quitada.props.situacao).toBe("quitada");
    expect(quitada.props.versao).toBe(2);
    try {
      quitada.quitar(2, "2026-12-04T11:00:00.000Z");
      expect.fail("Deveria rejeitar multa já quitada");
    } catch (err) {
      expect((err as ProblemError).code).toBe("multa-ja-quitada");
      expect((err as ProblemError).detail).toBe("Esta multa já foi quitada anteriormente.");
    }
  });

  test("[RN-06] [RN-07] ciclo completo de Emprestimo e janela de 3 dias de Reserva (incluindo expiraEm null)", () => {
    const emprestimo = Emprestimo.abrir({
      exemplarId: newUuidV7(),
      alunoId: newUuidV7(),
      obraId: newUuidV7(),
      dataEmprestimo: "2026-11-10",
      dataPrevista: "2026-11-30",
    });
    expect(() => emprestimo.renovar("2026-12-18", 9)).toThrowError(/modificado/);
    const renovado = emprestimo.renovar("2026-12-18", 1);
    expect(renovado.props.quantidadeRenovacoes).toBe(1);
    expect(renovado.props.versao).toBe(2);

    const encerrado = renovado.encerrar("2026-12-10");
    expect(encerrado.props.situacao).toBe("devolvido");
    expect(encerrado.props.versao).toBe(3);
    expect(() => encerrado.renovar("2026-12-30", 3)).toThrowError(/não podem ser renovados/);
    expect(() => encerrado.encerrar("2026-12-11")).toThrowError(/encerrado/);

    const reserva = Reserva.criar({
      obraId: newUuidV7(),
      alunoId: newUuidV7(),
      nowIso: "2026-11-10T10:00:00.000Z",
    });
    expect(() => reserva.concluir(1, "2026-11-10T10:00:00.000Z")).toThrowError(/não está pronta/);
    expect(() => reserva.expirar(1, "2026-11-10T10:00:00.000Z")).toThrowError(/aguardando retirada/);

    const pronta = reserva.atribuirExemplar(newUuidV7(), "2026-11-10T12:00:00.000Z");
    expect(pronta.props.expiraEm).toBe("2026-11-13T12:00:00.000Z");
    expect(pronta.props.versao).toBe(2);
    expect(() => pronta.atribuirExemplar(newUuidV7(), "2026-11-10T13:00:00.000Z")).toThrowError(/aguardando/);

    // Exatamente no instante limite (<=) ainda pode retirar e NÃO pode expirar
    expect(() => pronta.expirar(2, "2026-11-13T12:00:00.000Z")).toThrowError(/ainda está em vigor/);
    expect(() => pronta.concluir(99, "2026-11-13T12:00:00.000Z")).toThrowError(/alterada/);
    const concluida = pronta.concluir(2, "2026-11-13T12:00:00.000Z");
    expect(concluida.props.situacao).toBe("concluida");
    expect(concluida.props.versao).toBe(3);

    // 1 ms após o prazo (>), retirar falha com reserva-expirada e expirar funciona
    expect(() => pronta.concluir(2, "2026-11-13T12:00:00.001Z")).toThrowError(/expirou/);
    expect(() => pronta.expirar(99, "2026-11-13T12:00:00.001Z")).toThrowError(/alterada/);
    const expirada = pronta.expirar(2, "2026-11-13T12:00:00.001Z");
    expect(expirada.props.situacao).toBe("expirada");
    expect(expirada.props.versao).toBe(3);

    // [8.1] [8.3] [8.4] [8.6] Cancelar vale na fila ou com exemplar separado, na versão atual, mesmo com o prazo vencido
    expect(reserva.cancelar(1).props).toEqual({ ...reserva.props, situacao: "cancelada", versao: 2 });
    expect(pronta.cancelar(2).props).toEqual({ ...pronta.props, situacao: "cancelada", versao: 3 });
    expect(() => pronta.cancelar(1)).toThrowError(/alterada/);
    for (const situacao of ["concluida", "expirada", "cancelada"] as const) {
      expect(() => Reserva.reconstituir({ ...pronta.props, situacao }).cancelar(2)).toThrowError(/na fila ou pronta/);
    }

    // Reserva pronta reconstituída sem expiraEm permite concluir/expirar sem erro de prazo
    const prontaSemPrazo = Reserva.reconstituir({ ...pronta.props, expiraEm: null });
    expect(prontaSemPrazo.concluir(2, "2026-11-13T12:00:00.001Z").props.situacao).toBe("concluida");
    expect(prontaSemPrazo.expirar(2, "2026-11-13T12:00:00.001Z").props.situacao).toBe("expirada");
  });

  test("[6.1] [6.2] [6.4] [6.5] [6.9] Emprestimo.cancelar: desfaz o registro errado, guarda quem, quando e por quê, e só vale para o ativo", () => {
    const bibliotecariaId = newUuidV7();
    const emprestimo = Emprestimo.abrir({
      exemplarId: newUuidV7(),
      alunoId: newUuidV7(),
      obraId: newUuidV7(),
      dataEmprestimo: "2026-11-10",
      dataPrevista: "2026-11-30",
    });
    const pedido = {
      motivo: "  Emprestado para a matrícula errada.  ",
      canceladoPor: bibliotecariaId,
      nowIso: "2026-11-10T10:05:00.000Z",
      versaoEsperada: 1,
    };

    const { emprestimo: cancelado, cancelamento } = emprestimo.cancelar(pedido);
    // Cancelar não é devolver: a data de devolução continua vazia, porque o livro nunca saiu com o aluno.
    expect(cancelado.props).toEqual({ ...emprestimo.props, situacao: "cancelado", dataDevolucao: null, versao: 2 });
    expect(cancelamento).toEqual({
      emprestimoId: emprestimo.props.id,
      motivo: "Emprestado para a matrícula errada.",
      canceladoPor: bibliotecariaId,
      canceladoEm: "2026-11-10T10:05:00.000Z",
    });

    expect(() => emprestimo.cancelar({ ...pedido, motivo: "   " })).toThrowError(
      expect.objectContaining({
        code: "validation-error",
        detail: "Informe o motivo do cancelamento.",
        errors: [{ field: "motivo", message: "informe por que o empréstimo está sendo cancelado" }],
      }),
    );
    expect(() => emprestimo.cancelar({ ...pedido, versaoEsperada: 9 })).toThrowError(
      expect.objectContaining({ code: "version-conflict", currentVersion: 1, detail: expect.stringMatching(/recarregue/) }),
    );

    const devolvido = emprestimo.encerrar("2026-11-20");
    for (const encerrado of [devolvido, cancelado]) {
      expect(() => encerrado.cancelar({ ...pedido, versaoEsperada: 2 })).toThrowError(
        expect.objectContaining({ code: "sem-emprestimo-ativo", detail: "Só um empréstimo ativo pode ser cancelado." }),
      );
    }
    expect(() => cancelado.renovar("2026-12-18", 2)).toThrowError(/não podem ser renovados/);
    expect(() => cancelado.encerrar("2026-11-20")).toThrowError(/encerrado/);
  });

  test("somarDiasUtcIso, SystemClock e FixedClock", () => {
    expect(somarDiasUtcIso("2026-11-10T00:00:00.000Z", 3)).toBe("2026-11-13T00:00:00.000Z");
    try {
      somarDiasUtcIso("nao-e-iso", 3);
      expect.fail("Deveria rejeitar ISO inválido");
    } catch (err) {
      expect((err as ProblemError).code).toBe("internal-error");
      expect((err as ProblemError).detail).toBe("Data ISO inválida no cálculo de prazo: nao-e-iso");
    }

    const sysClock = new SystemClock();
    const sysIso = sysClock.nowIso();
    expect(sysIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(sysClock.todayYmd()).toBe(sysIso.slice(0, 10));

    const clock = new FixedClock("2026-11-10T09:00:00.000Z");
    expect(clock.todayYmd()).toBe("2026-11-10");
    clock.advanceDays(5);
    expect(clock.todayYmd()).toBe("2026-11-15");
    clock.setNow("2026-11-20T12:00:00.000Z");
    expect(clock.todayYmd()).toBe("2026-11-20");
  });
});

function problemOf(fn: () => unknown): ProblemError {
  try {
    fn();
  } catch (err) {
    return err as ProblemError;
  }
  throw new Error("Esperava um ProblemError");
}

describe("Objetos de valor de Circulação (sem identidade, iguais pelo valor, nascem válidos)", () => {
  test("CodigoDeBarras nasce sem espaços e em maiúsculas, recusa o inválido e compara pelo valor", () => {
    expect(CodigoDeBarras.de(" bib-10 ").valor).toBe("BIB-10");
    expect(CodigoDeBarras.de(" bib-10 ").ehIgualA(CodigoDeBarras.de("BIB-10"))).toBe(true);
    expect(CodigoDeBarras.de("BIB-10").ehIgualA(CodigoDeBarras.de("BIB-11"))).toBe(false);
    for (const invalido of ["ab", "!EX-01", "EX-01!"]) {
      const problem = problemOf(() => CodigoDeBarras.de(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Código de barras inválido.");
      expect(problem.errors).toEqual([
        { field: "codigoDeBarras", message: "deve ter entre 4 e 32 caracteres alfanuméricos ou hífen" },
      ]);
    }
  });

  test("Matricula nasce sem espaços, recusa o inválido e compara pelo valor", () => {
    expect(Matricula.de(" 2026-0001 ").valor).toBe("2026-0001");
    expect(Matricula.de(" 2026-0001 ").ehIgualA(Matricula.de("2026-0001"))).toBe(true);
    expect(Matricula.de("2026-0001").ehIgualA(Matricula.de("2026-0002"))).toBe(false);
    for (const invalido of ["1", "!2026-01", "2026_01!"]) {
      const problem = problemOf(() => Matricula.de(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Matrícula acadêmica inválida.");
      expect(problem.errors).toEqual([
        { field: "matriculaAluno", message: "deve ter entre 3 e 32 caracteres alfanuméricos ou hífen" },
      ]);
    }
  });

  test("Email nasce sem espaços e com o domínio em minúsculas, recusa o inválido e compara pelo valor", () => {
    expect(Email.de(" marta@Escola.Example ").valor).toBe("marta@escola.example");
    // Só o domínio vai para minúsculas: a parte antes do @ fica como veio
    expect(Email.de("Ana.SILVA@ALU.EDU.BR").valor).toBe("Ana.SILVA@alu.edu.br");
    expect(Email.de(" marta@Escola.Example ").ehIgualA(Email.de("marta@escola.example"))).toBe(true);
    expect(Email.de("MARTA@escola.example").ehIgualA(Email.de("marta@escola.example"))).toBe(false);
    const invalidos = [
      "marta.escola.example",
      "marta@escola",
      "@escola.example",
      "marta silva@escola.example",
      "marta@escola.example x",
    ];
    for (const invalido of invalidos) {
      const problem = problemOf(() => Email.de(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("E-mail inválido.");
      expect(problem.errors).toEqual([{ field: "email", message: "deve ter um @ e um domínio com ponto, sem espaços" }]);
    }
  });

  test("Dinheiro guarda centavos inteiros, soma, multiplica, compara pelo valor e se escreve em reais", () => {
    expect(Dinheiro.deCentavos(0).centavos).toBe(0);
    expect(Dinheiro.zero().ehIgualA(Dinheiro.deCentavos(0))).toBe(true);
    expect(Dinheiro.deCentavos(250).somar(Dinheiro.deCentavos(100)).centavos).toBe(350);
    expect(Dinheiro.deCentavos(250).multiplicarPor(3).ehIgualA(Dinheiro.deCentavos(750))).toBe(true);
    expect(Dinheiro.deCentavos(250).ehIgualA(Dinheiro.deCentavos(251))).toBe(false);
    expect(Dinheiro.deCentavos(350).formatar()).toBe("R$ 3,50");
    expect(Dinheiro.deCentavos(5).formatar()).toBe("R$ 0,05");
    for (const invalido of [-1, 1.5]) {
      const problem = problemOf(() => Dinheiro.deCentavos(invalido));
      expect(problem.code).toBe("validation-error");
      expect(problem.detail).toBe("Valor em dinheiro inválido: use centavos inteiros, sem valor negativo.");
    }
    // Multiplicar por fração daria fração de centavo: não nasce
    expect(() => Dinheiro.deCentavos(1).multiplicarPor(1.5)).toThrowError(/centavos inteiros/);
  });
});
