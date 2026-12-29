import type {
  AvisoDto,
  EmprestimoDto,
  EventoDeAuditoriaDto,
  ExemplarDto,
  ItemDoPedidoDto,
  MultaDto,
  ObraDto,
  PedidoDto,
  Principal,
  RecebimentoDto,
  ReservaDto,
  TabelaDeMultaDto,
} from "@biblioteca/contract";
import { HttpResponse, http } from "msw";

interface MockState {
  currentUser: Principal | null;
  obras: ObraDto[];
  exemplares: ExemplarDto[];
  emprestimos: EmprestimoDto[];
  reservas: ReservaDto[];
  multas: MultaDto[];
  avisos: AvisoDto[];
  tabelaDeMulta: TabelaDeMultaDto;
  eventosDeAuditoria: EventoDeAuditoriaDto[];
  pedidos: PedidoDto[];
  forcarConflitoNoProximoPatchDaTabelaDeMulta: boolean;
}

const ACCOUNTS: Principal[] = [
  {
    userId: "0193b2c0-0000-7000-8000-000000000001",
    role: "bibliotecaria",
    displayName: "Helena — Bibliotecária",
    email: "bibliotecaria@bib.edu.br",
    matriculaAluno: null,
  },
  {
    userId: "0193b2c0-0000-7000-8000-000000000002",
    role: "aluno",
    displayName: "Ana Beatriz Silva (RA 2026-0001)",
    email: "ana@alu.edu.br",
    matriculaAluno: "2026-0001",
  },
];

let idSeq = 100;
function nextId(): string {
  idSeq++;
  return `0193b2c0-0000-7500-8000-${String(idSeq).padStart(12, "0")}`;
}

export const mockState: MockState = {
  currentUser: null,
  obras: [],
  exemplares: [],
  emprestimos: [],
  reservas: [],
  multas: [],
  avisos: [],
  tabelaDeMulta: {
    id: "padrao",
    valorDiarioCentavos: 100,
    versao: 1,
    atualizadoEm: "2026-11-10T10:00:00.000Z",
  },
  eventosDeAuditoria: [],
  pedidos: [],
  forcarConflitoNoProximoPatchDaTabelaDeMulta: false,
};

export function resetMockState(): void {
  idSeq = 100;
  mockState.currentUser = null;
  mockState.forcarConflitoNoProximoPatchDaTabelaDeMulta = false;
  mockState.obras = [
    {
      id: "0193b2c0-0000-7100-8000-000000000001",
      titulo: "Domain-Driven Design",
      autores: ["Eric Evans"],
      assunto: "Arquitetura de Software",
      isbn: "9780321125217",
      versao: 1,
      criadoEm: "2026-11-10T09:00:00.000Z",
      atualizadoEm: "2026-11-10T09:00:00.000Z",
    },
  ];
  mockState.exemplares = [
    {
      id: "0193b2c0-0000-7200-8000-000000000001",
      obraId: "0193b2c0-0000-7100-8000-000000000001",
      tituloObra: "Domain-Driven Design",
      codigoDeBarras: "DDD-001",
      situacao: "disponivel",
      versao: 1,
      criadoEm: "2026-11-10T09:00:00.000Z",
      atualizadoEm: "2026-11-10T09:00:00.000Z",
    },
  ];
  mockState.pedidos = [];
  mockState.emprestimos = [];
  mockState.reservas = [];
  mockState.multas = [];
  mockState.avisos = [];
  mockState.tabelaDeMulta = {
    id: "padrao",
    valorDiarioCentavos: 100,
    versao: 1,
    atualizadoEm: "2026-11-10T10:00:00.000Z",
  };
  mockState.eventosDeAuditoria = [
    {
      id: nextId(),
      ocorridoEm: "2026-11-10T09:05:00.000Z",
      requestId: "req-seed-1",
      atorId: ACCOUNTS[0]!.userId,
      papelAtor: "bibliotecaria",
      acao: "obra.catalogada",
      tipoRecurso: "obra",
      recursoId: "0193b2c0-0000-7100-8000-000000000001",
      resultado: "sucesso",
      motivo: null,
      alteracoes: { titulo: "Domain-Driven Design" },
    },
  ];
}

resetMockState();

function problem(status: number, code: string, title: string, detail: string, extra: Record<string, unknown> = {}) {
  return HttpResponse.json(
    { type: `/problems/${code}`, title, status, detail, ...extra },
    { status, headers: { "Content-Type": "application/problem+json" } },
  );
}

const MOCK_NOW = "2026-12-21T10:00:00.000Z";

function paraItemDoPedido(item: ItemDoPedidoDto): ItemDoPedidoDto {
  return { ...item, saldo: item.quantidade - item.quantidadeRecebida, totalCentavos: item.quantidade * item.precoUnitarioCentavos };
}

/** Estado do pedido derivado dos itens, como na Aquisição real (a recebida em parte ou por inteiro). */
function situacaoRecebida(itens: ItemDoPedidoDto[]): PedidoDto["situacao"] {
  return itens.every((item) => item.saldo === 0) ? "recebido" : "recebido-em-parte";
}

/** Confere `versao` e o estado permitido; devolve o problema (409) ou `null` se a ação pode seguir. */
function recusarAcaoDoPedido(pedido: PedidoDto, versao: number, permitidas: PedidoDto["situacao"][]) {
  if (versao !== pedido.versao) {
    return problem(409, "version-conflict", "Conflito de versão", "Outra pessoa alterou este pedido agora há pouco.", {
      currentVersion: pedido.versao,
    });
  }
  if (!permitidas.includes(pedido.situacao)) {
    return problem(409, "situacao-do-pedido-invalida", "Estado do pedido de compra não permite a operação", "O estado atual do pedido não permite esta operação.");
  }
  return null;
}

function touch(pedido: PedidoDto, situacao: PedidoDto["situacao"], extra: Partial<PedidoDto> = {}): void {
  Object.assign(pedido, { situacao, versao: pedido.versao + 1, atualizadoEm: MOCK_NOW, ...extra });
}

export const handlers = [
  http.get("/api/v1/auth/dev-accounts", () => {
    return HttpResponse.json({ items: ACCOUNTS });
  }),

  http.get("/api/v1/auth/me", () => {
    if (!mockState.currentUser) {
      return problem(401, "unauthenticated", "Não autenticado", "Faça login para continuar.");
    }
    return HttpResponse.json(mockState.currentUser);
  }),

  http.post("/api/v1/auth/login", async ({ request }) => {
    const body = (await request.json()) as { email: string };
    const encontrado = ACCOUNTS.find((a) => a.email.toLowerCase() === body.email.toLowerCase());
    if (!encontrado) {
      return problem(401, "unauthenticated", "Não autenticado", "Conta não encontrada.");
    }
    mockState.currentUser = encontrado;
    if (typeof document !== "undefined") {
      document.cookie = "lib_csrf=mock-csrf-token; path=/";
    }
    return HttpResponse.json({ principal: encontrado, accessToken: `tok-${encontrado.userId}` });
  }),

  http.post("/api/v1/auth/logout", () => {
    if (!mockState.currentUser) {
      return problem(401, "unauthenticated", "Não autenticado", "Sessão ausente ou expirada.");
    }
    mockState.currentUser = null;
    return HttpResponse.json({ ok: true });
  }),

  http.get("/api/v1/acervo/obras", ({ request }) => {
    if (!mockState.currentUser) return problem(401, "unauthenticated", "Não autenticado", "Sessão ausente.");
    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.toLowerCase() ?? "";
    const items = mockState.obras.filter(
      (obra) =>
        !q ||
        obra.titulo.toLowerCase().includes(q) ||
        obra.autores.some((a) => a.toLowerCase().includes(q)) ||
        obra.assunto.toLowerCase().includes(q),
    );
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.post("/api/v1/acervo/obras", async ({ request }) => {
    if (!mockState.currentUser) return problem(401, "unauthenticated", "Não autenticado", "Sessão ausente.");
    const body = (await request.json()) as { titulo: string; autores: string[]; assunto: string; isbn?: string | null };
    const obra: ObraDto = {
      id: nextId(),
      titulo: body.titulo,
      autores: body.autores,
      assunto: body.assunto,
      isbn: body.isbn ?? null,
      versao: 1,
      criadoEm: "2026-11-10T11:00:00.000Z",
      atualizadoEm: "2026-11-10T11:00:00.000Z",
    };
    mockState.obras.unshift(obra);
    return HttpResponse.json(obra, { status: 201 });
  }),

  http.get("/api/v1/circulacao/obras/:obraId/disponibilidade", ({ params }) => {
    const obraId = String(params.obraId);
    const exemplares = mockState.exemplares.filter((exemplar) => exemplar.obraId === obraId);
    const exemplaresDisponiveis = exemplares.filter((exemplar) => exemplar.situacao === "disponivel").length;
    const exemplaresEmprestados = exemplares.filter((exemplar) => exemplar.situacao === "emprestado").length;
    const exemplaresReservados = exemplares.filter((exemplar) => exemplar.situacao === "reservado").length;
    const exemplaresBaixados = exemplares.filter((exemplar) => exemplar.situacao === "baixado").length;
    const reservasAguardando = mockState.reservas.filter((reserva) => reserva.obraId === obraId && reserva.situacao === "aguardando").length;
    return HttpResponse.json({
      obraId,
      totalExemplares: exemplares.length,
      exemplaresDisponiveis,
      exemplaresEmprestados,
      exemplaresReservados,
      exemplaresBaixados,
      reservasAguardando,
      podeReservar: exemplaresDisponiveis === 0 && exemplaresEmprestados + exemplaresReservados > 0,
    });
  }),

  http.get("/api/v1/circulacao/exemplares", () => {
    return HttpResponse.json({ items: mockState.exemplares, nextCursor: null });
  }),

  http.post("/api/v1/circulacao/exemplares", async ({ request }) => {
    const body = (await request.json()) as { obraId: string; codigoDeBarras: string };
    const obra = mockState.obras.find((obra) => obra.id === body.obraId);
    if (!obra) return problem(404, "not-found", "Obra não encontrada", "Obra inexistente.");
    const exemplar: ExemplarDto = {
      id: nextId(),
      obraId: obra.id,
      tituloObra: obra.titulo,
      codigoDeBarras: body.codigoDeBarras.trim().toUpperCase(),
      situacao: "disponivel",
      versao: 1,
      criadoEm: "2026-11-10T11:00:00.000Z",
      atualizadoEm: "2026-11-10T11:00:00.000Z",
    };
    mockState.exemplares.unshift(exemplar);
    return HttpResponse.json(exemplar, { status: 201 });
  }),

  http.post("/api/v1/circulacao/emprestimos", async ({ request }) => {
    const body = (await request.json()) as { matriculaAluno: string; codigoDeBarras: string };
    const exemplar = mockState.exemplares.find((exemplar) => exemplar.codigoDeBarras === body.codigoDeBarras.trim().toUpperCase());
    if (!exemplar) return problem(404, "not-found", "Não encontrado", "Exemplar não encontrado.");
    if (exemplar.situacao !== "disponivel") return problem(409, "situacao-do-exemplar-invalida", "Indisponível", "Exemplar não disponível.");
    exemplar.situacao = "emprestado";
    exemplar.versao++;
    const emprestimo: EmprestimoDto = {
      id: nextId(),
      exemplarId: exemplar.id,
      codigoDeBarras: exemplar.codigoDeBarras,
      obraId: exemplar.obraId,
      tituloObra: exemplar.tituloObra,
      alunoId: "0193b2c0-0000-7000-8000-000000000002",
      matriculaAluno: body.matriculaAluno,
      dataEmprestimo: "2026-11-10",
      dataPrevista: "2026-11-30",
      dataDevolucao: null,
      quantidadeRenovacoes: 0,
      situacao: "ativo",
      versao: 1,
    };
    mockState.emprestimos.unshift(emprestimo);
    return HttpResponse.json(emprestimo, { status: 201 });
  }),

  http.post("/api/v1/circulacao/devolucoes", async ({ request }) => {
    const body = (await request.json()) as { codigoDeBarras: string };
    const exemplar = mockState.exemplares.find((exemplar) => exemplar.codigoDeBarras === body.codigoDeBarras.trim().toUpperCase());
    if (!exemplar) return problem(404, "not-found", "Não encontrado", "Exemplar não encontrado.");
    const emprestimo = mockState.emprestimos.find((emprestimo) => emprestimo.exemplarId === exemplar.id && emprestimo.situacao === "ativo");
    if (!emprestimo) return problem(409, "sem-emprestimo-ativo", "Sem empréstimo", "Exemplar não está emprestado.");

    emprestimo.situacao = "devolvido";
    emprestimo.dataDevolucao = "2026-12-03";
    emprestimo.versao++;
    exemplar.situacao = "disponivel";
    exemplar.versao++;

    const multa: MultaDto = {
      id: nextId(),
      alunoId: emprestimo.alunoId,
      emprestimoId: emprestimo.id,
      diasDeAtraso: 3,
      valorDiarioCentavos: mockState.tabelaDeMulta.valorDiarioCentavos,
      valorCentavos: 3 * mockState.tabelaDeMulta.valorDiarioCentavos,
      situacao: "pendente",
      criadoEm: "2026-12-03T14:00:00.000Z",
      quitadaEm: null,
      versao: 1,
    };
    mockState.multas.unshift(multa);
    return HttpResponse.json({ emprestimo, exemplar, multa, reservaAtendida: null });
  }),

  http.post("/api/v1/circulacao/emprestimos/:emprestimoId/cancelar", async ({ params, request }) => {
    const body = (await request.json()) as { motivo: string; versao: number };
    const emprestimo = mockState.emprestimos.find((emprestimo) => emprestimo.id === String(params.emprestimoId));
    if (!emprestimo) return problem(404, "not-found", "Não encontrado", "Empréstimo não encontrado.");
    if (emprestimo.situacao !== "ativo") return problem(409, "sem-emprestimo-ativo", "Sem empréstimo", "Só um empréstimo ativo pode ser cancelado.");
    if (body.versao !== emprestimo.versao) {
      return problem(409, "version-conflict", "Conflito de versão", "Este empréstimo foi modificado em paralelo; recarregue os dados.", {
        currentVersion: emprestimo.versao,
      });
    }
    emprestimo.situacao = "cancelado";
    emprestimo.versao++;
    const exemplar = mockState.exemplares.find((exemplar) => exemplar.id === emprestimo.exemplarId)!;
    exemplar.situacao = "disponivel";
    exemplar.versao++;
    return HttpResponse.json({
      emprestimo,
      exemplar,
      cancelamento: { motivo: body.motivo, canceladoPor: mockState.currentUser?.userId, canceladoEm: "2026-11-10T10:05:00.000Z" },
      reservaAtendida: null,
    });
  }),

  http.post("/api/v1/circulacao/reservas/:reservaId/cancelar", async ({ params, request }) => {
    const { versao } = (await request.json()) as { versao: number };
    const reserva = mockState.reservas.find((reserva) => reserva.id === String(params.reservaId));
    if (!reserva) return problem(404, "not-found", "Não encontrada", "Reserva não encontrada.");
    if (reserva.situacao !== "aguardando" && reserva.situacao !== "pronta") {
      return problem(409, "situacao-do-exemplar-invalida", "Situação inválida", "Só uma reserva na fila ou pronta para retirada pode ser cancelada.");
    }
    if (versao !== reserva.versao) {
      return problem(409, "version-conflict", "Conflito de versão", "A reserva foi alterada em paralelo; recarregue os dados.", {
        currentVersion: reserva.versao,
      });
    }
    reserva.situacao = "cancelada";
    reserva.versao++;
    return HttpResponse.json({ reservaCancelada: reserva, exemplar: null, reservaPromovida: null });
  }),

  http.post("/api/v1/circulacao/multas/:multaId/quitar", ({ params }) => {
    const multa = mockState.multas.find((multa) => multa.id === String(params.multaId));
    if (!multa) return problem(404, "not-found", "Não encontrada", "Multa não encontrada.");
    multa.situacao = "quitada";
    multa.quitadaEm = "2026-12-04T10:00:00.000Z";
    multa.versao++;
    return HttpResponse.json(multa);
  }),

  http.get("/api/v1/circulacao/alunos/:matricula/resumo", ({ params }) => {
    const matricula = String(params.matricula);
    return HttpResponse.json({
      id: "0193b2c0-0000-7000-8000-000000000002",
      matricula,
      nome: "Ana Beatriz Silva",
      email: "ana@alu.edu.br",
      quantidadeEmprestimosAtivos: mockState.emprestimos.filter((emprestimo) => emprestimo.matriculaAluno === matricula && emprestimo.situacao === "ativo").length,
      limiteEmprestimos: 3,
      emprestimosAtivos: mockState.emprestimos.filter((emprestimo) => emprestimo.matriculaAluno === matricula && emprestimo.situacao === "ativo"),
      reservas: mockState.reservas.filter((reserva) => reserva.matriculaAluno === matricula),
      multas: mockState.multas,
    });
  }),

  http.get("/api/v1/avisos", ({ request }) => {
    const url = new URL(request.url);
    const matricula = url.searchParams.get("matriculaAluno");
    const items = matricula ? mockState.avisos.filter((aviso) => aviso.matriculaAluno === matricula) : mockState.avisos;
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.get("/api/v1/circulacao/tabela-de-multa", () => {
    return HttpResponse.json(mockState.tabelaDeMulta);
  }),

  http.patch("/api/v1/circulacao/tabela-de-multa", async ({ request }) => {
    const body = (await request.json()) as { valorDiarioCentavos: number; versao: number };
    if (mockState.forcarConflitoNoProximoPatchDaTabelaDeMulta || body.versao !== mockState.tabelaDeMulta.versao) {
      mockState.forcarConflitoNoProximoPatchDaTabelaDeMulta = false;
      mockState.tabelaDeMulta = {
        ...mockState.tabelaDeMulta,
        valorDiarioCentavos: 200,
        versao: mockState.tabelaDeMulta.versao + 1,
      };
      return problem(409, "version-conflict", "Conflito de versão", "Outra bibliotecária alterou a multa agora há pouco.", {
        currentVersion: mockState.tabelaDeMulta.versao,
      });
    }
    const antes = mockState.tabelaDeMulta.valorDiarioCentavos;
    mockState.tabelaDeMulta = {
      id: "padrao",
      valorDiarioCentavos: body.valorDiarioCentavos,
      versao: mockState.tabelaDeMulta.versao + 1,
      atualizadoEm: "2026-11-10T15:00:00.000Z",
    };
    mockState.eventosDeAuditoria.unshift({
      id: nextId(),
      ocorridoEm: "2026-11-10T15:00:00.000Z",
      requestId: "req-patch-1",
      atorId: ACCOUNTS[0]!.userId,
      papelAtor: "bibliotecaria",
      acao: "tabela_de_multa.atualizada",
      tipoRecurso: "tabela_de_multa",
      recursoId: "padrao",
      resultado: "sucesso",
      motivo: null,
      alteracoes: { valorDiarioCentavos: { antes, depois: body.valorDiarioCentavos } },
    });
    return HttpResponse.json(mockState.tabelaDeMulta);
  }),

  http.get("/api/v1/eventos-de-auditoria", ({ request }) => {
    const url = new URL(request.url);
    const acao = url.searchParams.get("acao");
    const items = acao ? mockState.eventosDeAuditoria.filter((e) => e.acao === acao) : mockState.eventosDeAuditoria;
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.get("/api/v1/aquisicao/pedidos", ({ request }) => {
    const params = new URL(request.url).searchParams;
    const situacao = params.get("situacao");
    const limit = Number(params.get("limit") ?? 20);
    const offset = Number(params.get("cursor") ?? 0);
    const matching = mockState.pedidos.filter((pedido) => !situacao || pedido.situacao === situacao);
    const items = matching.slice(offset, offset + limit);
    // O cursor do mock é a posição na lista; a API real devolve um cursor opaco
    return HttpResponse.json({ items, nextCursor: offset + limit < matching.length ? String(offset + limit) : null });
  }),

  http.post("/api/v1/aquisicao/pedidos", async ({ request }) => {
    const body = (await request.json()) as {
      nomeFornecedor: string;
      itens: Array<{ obraId: string; quantidade: number; precoUnitarioCentavos: number }>;
    };
    const itens: ItemDoPedidoDto[] = [];
    for (const [index, input] of body.itens.entries()) {
      const obra = mockState.obras.find((obra) => obra.id === input.obraId);
      if (!obra) return problem(404, "not-found", "Obra não encontrada", `Obra '${input.obraId}' não encontrada no Acervo.`);
      if (input.quantidade < 1 || input.precoUnitarioCentavos < 1) {
        return problem(400, "validation-error", "Dados inválidos", "Quantidade e preço devem ser de pelo menos 1.", {
          errors: [{ field: `itens.${index}.quantidade`, message: "quantidade mínima é 1" }],
        });
      }
      itens.push(
        paraItemDoPedido({
          id: nextId(),
          obraId: obra.id,
          tituloObra: obra.titulo,
          quantidade: input.quantidade,
          quantidadeRecebida: 0,
          saldo: 0,
          precoUnitarioCentavos: input.precoUnitarioCentavos,
          totalCentavos: 0,
        }),
      );
    }
    const pedido: PedidoDto = {
      id: nextId(),
      nomeFornecedor: body.nomeFornecedor.trim(),
      situacao: "aberto",
      versao: 1,
      itens,
      recebimentos: [],
      totalCentavos: itens.reduce((soma, item) => soma + item.totalCentavos, 0),
      criadoEm: MOCK_NOW,
      enviadoEm: null,
      canceladoEm: null,
      encerradoEm: null,
      atualizadoEm: MOCK_NOW,
    };
    mockState.pedidos.unshift(pedido);
    return HttpResponse.json(pedido, { status: 201 });
  }),

  http.post("/api/v1/aquisicao/pedidos/:pedidoId/enviar", async ({ params, request }) => {
    const pedido = mockState.pedidos.find((pedido) => pedido.id === String(params.pedidoId));
    if (!pedido) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const { versao } = (await request.json()) as { versao: number };
    const recusa = recusarAcaoDoPedido(pedido, versao, ["aberto"]);
    if (recusa) return recusa;
    touch(pedido, "enviado", { enviadoEm: MOCK_NOW });
    return HttpResponse.json(pedido);
  }),

  http.post("/api/v1/aquisicao/pedidos/:pedidoId/cancelar", async ({ params, request }) => {
    const pedido = mockState.pedidos.find((pedido) => pedido.id === String(params.pedidoId));
    if (!pedido) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const { versao } = (await request.json()) as { versao: number };
    const recusa = recusarAcaoDoPedido(pedido, versao, ["aberto", "enviado"]);
    if (recusa) return recusa;
    touch(pedido, "cancelado", { canceladoEm: MOCK_NOW });
    return HttpResponse.json(pedido);
  }),

  http.post("/api/v1/aquisicao/pedidos/:pedidoId/encerrar", async ({ params, request }) => {
    const pedido = mockState.pedidos.find((pedido) => pedido.id === String(params.pedidoId));
    if (!pedido) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const { versao } = (await request.json()) as { versao: number };
    const recusa = recusarAcaoDoPedido(pedido, versao, ["recebido-em-parte"]);
    if (recusa) return recusa;
    touch(pedido, "encerrado", { encerradoEm: MOCK_NOW });
    return HttpResponse.json(pedido);
  }),

  http.post("/api/v1/aquisicao/pedidos/:pedidoId/recebimentos", async ({ params, request }) => {
    const pedido = mockState.pedidos.find((pedido) => pedido.id === String(params.pedidoId));
    if (!pedido) return problem(404, "not-found", "Não encontrado", "Pedido de compra não encontrado.");
    const body = (await request.json()) as { versao: number; exemplares: Array<{ itemId: string; codigoDeBarras: string }> };
    const exemplares = body.exemplares.map((exemplar) => ({ itemId: exemplar.itemId, codigoDeBarras: exemplar.codigoDeBarras.trim().toUpperCase() }));

    const vistos = new Set<string>();
    for (const [index, exemplar] of exemplares.entries()) {
      if (vistos.has(exemplar.codigoDeBarras)) {
        return problem(400, "validation-error", "Dados inválidos", "Há dados inválidos na requisição.", {
          errors: [{ field: `exemplares.${index}.codigoDeBarras`, message: "código de barras repetido na mesma confirmação" }],
        });
      }
      vistos.add(exemplar.codigoDeBarras);
    }

    const recusa = recusarAcaoDoPedido(pedido, body.versao, ["enviado", "recebido-em-parte"]);
    if (recusa) return recusa;

    const jaCadastrado = (codigoDeBarras: string) =>
      mockState.exemplares.some((exemplar) => exemplar.codigoDeBarras === codigoDeBarras) ||
      mockState.pedidos.some((pedido) => pedido.recebimentos.some((recebimento) => recebimento.exemplares.some((exemplar) => exemplar.codigoDeBarras === codigoDeBarras)));
    const jaRecebidos = exemplares.find((exemplar) => jaCadastrado(exemplar.codigoDeBarras));
    if (jaRecebidos) {
      return problem(409, "codigo-de-barras-ja-cadastrado", "Código de barras já cadastrado", `O código '${jaRecebidos.codigoDeBarras}' já pertence a um exemplar.`);
    }

    for (const item of pedido.itens) {
      const lidos = exemplares.filter((exemplar) => exemplar.itemId === item.id).length;
      if (item.quantidadeRecebida + lidos > item.quantidade) {
        return problem(409, "recebimento-excede-pedido", "Recebimento maior do que o encomendado", `O item '${item.tituloObra}' tem ${item.saldo} exemplar(es) a receber, e foram lidos ${lidos}.`);
      }
    }

    const exemplaresRecebidos = exemplares.map((exemplar) => ({
      itemId: exemplar.itemId,
      obraId: pedido.itens.find((item) => item.id === exemplar.itemId)!.obraId,
      codigoDeBarras: exemplar.codigoDeBarras,
    }));
    const recebimento: RecebimentoDto = { id: nextId(), recebidoEm: MOCK_NOW, exemplares: exemplaresRecebidos };
    const itens = pedido.itens.map((item) =>
      paraItemDoPedido({ ...item, quantidadeRecebida: item.quantidadeRecebida + exemplares.filter((exemplar) => exemplar.itemId === item.id).length }),
    );
    Object.assign(pedido, { itens, recebimentos: [...pedido.recebimentos, recebimento] });
    touch(pedido, situacaoRecebida(itens));
    return HttpResponse.json({ recebimento, pedido }, { status: 201 });
  }),
];
