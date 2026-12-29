// Fonte única de esquemas Zod e tipos DTO compartilhados com backend e frontend (ADR-0014).
// Todo corpo de escrita usa `.strict()` para rejeitar campos extras com 400 validation-error.
import { z } from "zod";

export const PROBLEM_CODES = [
  "validation-error",
  "unauthenticated",
  "forbidden",
  "csrf-invalid",
  "not-found",
  "method-not-allowed",
  "version-conflict",
  "isbn-ja-cadastrado",
  "codigo-de-barras-ja-cadastrado",
  "matricula-inativa",
  "multa-pendente",
  "limite-de-emprestimos-atingido",
  "situacao-do-exemplar-invalida",
  "sem-emprestimo-ativo",
  "exemplar-disponivel-para-emprestimo",
  "reserva-ja-existe",
  "reserva-expirada",
  "reserva-de-outro-aluno",
  "reserva-ativa-impede-renovacao",
  "multa-ja-quitada",
  "situacao-do-pedido-invalida",
  "recebimento-excede-pedido",
  "service-unavailable",
  "internal-error",
] as const;

export type ProblemCode = (typeof PROBLEM_CODES)[number];
export type ProblemType = `/problems/${ProblemCode}`;

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

export interface Problem {
  readonly type: ProblemType;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly requestId?: string;
  readonly errors?: readonly FieldError[];
  readonly currentVersion?: number;
  readonly checks?: { readonly database: "up" | "down" };
}

export const IdSchema = z.string().uuid({ message: "identificador UUID inválido" });
export const TimestampSchema = z.string().datetime({ message: "data e hora ISO-8601 UTC inválidas" });
export const DateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data deve seguir AAAA-MM-DD");
export const MatriculaSchema = z
  .string()
  .trim()
  .min(3, "matrícula deve ter pelo menos 3 caracteres")
  .max(32, "matrícula deve ter no máximo 32 caracteres")
  .regex(/^[A-Za-z0-9-]+$/, "matrícula aceita apenas letras, números e hífen");

export const CodigoDeBarrasSchema = z
  .string()
  .trim()
  .min(4, "código de barras deve ter pelo menos 4 caracteres")
  .max(32, "código de barras deve ter no máximo 32 caracteres")
  .regex(/^[A-Za-z0-9-]+$/, "código de barras aceita apenas letras, números e hífen")
  .transform((v) => v.toUpperCase());

export const RoleSchema = z.enum(["bibliotecaria", "aluno"]);
export const SituacaoDoExemplarSchema = z.enum(["disponivel", "emprestado", "reservado", "baixado"]);
export const SituacaoDoEmprestimoSchema = z.enum(["ativo", "devolvido", "cancelado"]);
export const SituacaoDaReservaSchema = z.enum(["aguardando", "pronta", "concluida", "expirada", "cancelada"]);
export const SituacaoDaMultaSchema = z.enum(["pendente", "quitada"]);
export const SituacaoDoPedidoSchema = z.enum([
  "aberto",
  "enviado",
  "recebido-em-parte",
  "recebido",
  "cancelado",
  "encerrado",
]);
export const SituacaoDoAvisoSchema = z.enum(["enviado", "ignorado"]);
export const ResultadoDaAuditoriaSchema = z.enum(["sucesso", "negado", "erro"]);

export type Role = z.infer<typeof RoleSchema>;
export type SituacaoDoExemplar = z.infer<typeof SituacaoDoExemplarSchema>;
export type SituacaoDoEmprestimo = z.infer<typeof SituacaoDoEmprestimoSchema>;
export type SituacaoDaReserva = z.infer<typeof SituacaoDaReservaSchema>;
export type SituacaoDaMulta = z.infer<typeof SituacaoDaMultaSchema>;
export type SituacaoDoPedido = z.infer<typeof SituacaoDoPedidoSchema>;
export type SituacaoDoAviso = z.infer<typeof SituacaoDoAvisoSchema>;
export type ResultadoDaAuditoria = z.infer<typeof ResultadoDaAuditoriaSchema>;

export const VersaoInputSchema = z
  .object({
    versao: z.number().int("versão deve ser inteira").min(1, "versão mínima é 1"),
  })
  .strict();

export const LimitQuerySchema = z.coerce
  .number()
  .int("limite deve ser inteiro")
  .min(1, "limite mínimo é 1")
  .max(100, "limite máximo é 100")
  .default(20);

export const CursorQuerySchema = z.string().min(1).max(512).optional();

export const PaginationQuerySchema = z
  .object({
    limit: LimitQuerySchema,
    cursor: CursorQuerySchema,
  })
  .strict();

// --- Auth & Health ---
export const PrincipalSchema = z.object({
  userId: IdSchema,
  role: RoleSchema,
  displayName: z.string(),
  email: z.string().email(),
  matriculaAluno: MatriculaSchema.nullable(),
});
export type Principal = z.infer<typeof PrincipalSchema>;

export const LoginRequestSchema = z
  .object({
    email: z.string().trim().email("e-mail institucional inválido").max(160),
    password: z.string().max(128).optional(),
  })
  .strict();
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResultSchema = z.object({
  principal: PrincipalSchema,
  accessToken: z.string(),
});
export type LoginResult = z.infer<typeof LoginResultSchema>;

export const DevAccountListSchema = z.object({
  items: z.array(PrincipalSchema),
});
export type DevAccountList = z.infer<typeof DevAccountListSchema>;

// --- Acervo ---
export const ObraSchema = z.object({
  id: IdSchema,
  titulo: z.string().min(1).max(200),
  autores: z.array(z.string().min(1).max(120)).min(1),
  assunto: z.string().min(1).max(120),
  isbn: z.string().nullable(),
  versao: z.number().int().min(1),
  criadoEm: TimestampSchema,
  atualizadoEm: TimestampSchema,
});
export type ObraDto = z.infer<typeof ObraSchema>;

export const CatalogarObraRequestSchema = z
  .object({
    titulo: z.string().trim().min(1, "título é obrigatório").max(200, "título tem no máximo 200 caracteres"),
    autores: z
      .array(z.string().trim().min(1, "autor não pode ser vazio").max(120, "autor tem no máximo 120 caracteres"))
      .min(1, "informe ao menos um autor")
      .max(20, "máximo de 20 autores"),
    assunto: z.string().trim().min(1, "assunto é obrigatório").max(120, "assunto tem no máximo 120 caracteres"),
    isbn: z.string().trim().min(10, "ISBN inválido").max(20, "ISBN inválido").nullable().optional(),
  })
  .strict();
export type CatalogarObraRequest = z.infer<typeof CatalogarObraRequestSchema>;

export const AtualizarObraRequestSchema = z
  .object({
    versao: z.number().int().min(1),
    titulo: z.string().trim().min(1, "título é obrigatório").max(200, "título tem no máximo 200 caracteres").optional(),
    autores: z
      .array(z.string().trim().min(1).max(120))
      .min(1, "informe ao menos um autor")
      .max(20)
      .optional(),
    assunto: z.string().trim().min(1, "assunto é obrigatório").max(120).optional(),
    isbn: z.string().trim().min(10).max(20).nullable().optional(),
  })
  .strict()
  .refine(
    (v) => v.titulo !== undefined || v.autores !== undefined || v.assunto !== undefined || v.isbn !== undefined,
    { message: "informe ao menos um campo para atualizar", path: ["titulo"] },
  );
export type AtualizarObraRequest = z.infer<typeof AtualizarObraRequestSchema>;

export const BuscarObrasQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    assunto: z.string().trim().max(120).optional(),
    limit: LimitQuerySchema,
    cursor: CursorQuerySchema,
  })
  .strict();

export const PaginaDeObrasSchema = z.object({
  items: z.array(ObraSchema),
  nextCursor: z.string().nullable(),
});
export type PaginaDeObrasDto = z.infer<typeof PaginaDeObrasSchema>;

export const ObraIdParamsSchema = z.object({ obraId: IdSchema }).strict();

// --- Internal Facade (Acervo Split Mode) ---
export const ResumoInternoDaObraSchema = z.object({
  id: IdSchema,
  titulo: z.string(),
  autores: z.array(z.string()),
  assunto: z.string(),
  isbn: z.string().nullable(),
});
export type ResumoInternoDaObra = z.infer<typeof ResumoInternoDaObraSchema>;

export const ObrasEmLoteRequestSchema = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(100),
  })
  .strict();

// --- Circulação ---
export const ExemplarSchema = z.object({
  id: IdSchema,
  obraId: IdSchema,
  tituloObra: z.string(),
  codigoDeBarras: CodigoDeBarrasSchema,
  situacao: SituacaoDoExemplarSchema,
  versao: z.number().int().min(1),
  criadoEm: TimestampSchema,
  atualizadoEm: TimestampSchema,
});
export type ExemplarDto = z.infer<typeof ExemplarSchema>;

export const ExemplarIdParamsSchema = z.object({ exemplarId: IdSchema }).strict();
export const EmprestimoIdParamsSchema = z.object({ emprestimoId: IdSchema }).strict();
export const ReservaIdParamsSchema = z.object({ reservaId: IdSchema }).strict();
export const MultaIdParamsSchema = z.object({ multaId: IdSchema }).strict();
export const MatriculaParamsSchema = z.object({ matricula: MatriculaSchema }).strict();

export const ListarExemplaresQuerySchema = z
  .object({
    obraId: IdSchema.optional(),
    situacao: SituacaoDoExemplarSchema.optional(),
    limit: LimitQuerySchema,
    cursor: CursorQuerySchema,
  })
  .strict();

export const CadastrarExemplarRequestSchema = z
  .object({
    obraId: IdSchema,
    codigoDeBarras: CodigoDeBarrasSchema,
  })
  .strict();
export type CadastrarExemplarRequest = z.infer<typeof CadastrarExemplarRequestSchema>;

export const DisponibilidadeDaObraSchema = z.object({
  obraId: IdSchema,
  totalExemplares: z.number().int().min(0),
  exemplaresDisponiveis: z.number().int().min(0),
  exemplaresEmprestados: z.number().int().min(0),
  exemplaresReservados: z.number().int().min(0),
  exemplaresBaixados: z.number().int().min(0),
  reservasAguardando: z.number().int().min(0),
  podeReservar: z.boolean(),
});
export type DisponibilidadeDaObraDto = z.infer<typeof DisponibilidadeDaObraSchema>;

export const EmprestarExemplarRequestSchema = z
  .object({
    matriculaAluno: MatriculaSchema,
    codigoDeBarras: CodigoDeBarrasSchema,
  })
  .strict();
export type EmprestarExemplarRequest = z.infer<typeof EmprestarExemplarRequestSchema>;

export const DevolverExemplarRequestSchema = z
  .object({
    codigoDeBarras: CodigoDeBarrasSchema,
  })
  .strict();
export type DevolverExemplarRequest = z.infer<typeof DevolverExemplarRequestSchema>;

export const ReservarObraRequestSchema = z
  .object({
    obraId: IdSchema,
    matriculaAluno: MatriculaSchema.optional(),
  })
  .strict();
export type ReservarObraRequest = z.infer<typeof ReservarObraRequestSchema>;

export const EmprestimoSchema = z.object({
  id: IdSchema,
  exemplarId: IdSchema,
  codigoDeBarras: CodigoDeBarrasSchema,
  obraId: IdSchema,
  tituloObra: z.string(),
  alunoId: IdSchema,
  matriculaAluno: MatriculaSchema,
  dataEmprestimo: DateOnlySchema,
  dataPrevista: DateOnlySchema,
  dataDevolucao: DateOnlySchema.nullable(),
  quantidadeRenovacoes: z.number().int().min(0),
  situacao: SituacaoDoEmprestimoSchema,
  versao: z.number().int().min(1),
});
export type EmprestimoDto = z.infer<typeof EmprestimoSchema>;

export const MultaSchema = z.object({
  id: IdSchema,
  alunoId: IdSchema,
  emprestimoId: IdSchema,
  diasDeAtraso: z.number().int().min(1),
  valorDiarioCentavos: z.number().int().min(1),
  valorCentavos: z.number().int().min(1),
  situacao: SituacaoDaMultaSchema,
  criadoEm: TimestampSchema,
  quitadaEm: TimestampSchema.nullable(),
  versao: z.number().int().min(1),
});
export type MultaDto = z.infer<typeof MultaSchema>;

export const ReservaSchema = z.object({
  id: IdSchema,
  obraId: IdSchema,
  tituloObra: z.string(),
  alunoId: IdSchema,
  matriculaAluno: MatriculaSchema,
  exemplarAtribuidoId: IdSchema.nullable(),
  codigoDeBarrasAtribuido: CodigoDeBarrasSchema.nullable(),
  situacao: SituacaoDaReservaSchema,
  criadoEm: TimestampSchema,
  expiraEm: TimestampSchema.nullable(),
  versao: z.number().int().min(1),
});
export type ReservaDto = z.infer<typeof ReservaSchema>;

export interface DevolverExemplarResultadoDto {
  readonly emprestimo: EmprestimoDto;
  readonly exemplar: ExemplarDto;
  readonly multa: MultaDto | null;
  readonly reservaAtendida: ReservaDto | null;
}

export interface RetirarExemplarReservadoResultadoDto {
  readonly reserva: ReservaDto;
  readonly emprestimo: EmprestimoDto;
  readonly exemplar: ExemplarDto;
}

export interface ExpirarReservaResultadoDto {
  readonly reservaExpirada: ReservaDto;
  readonly exemplar: ExemplarDto;
  readonly reservaPromovida: ReservaDto | null;
}

/** Cancelar uma reserva (spec 003 [8.1]): `exemplar` só vem quando havia um separado para ela. */
export interface CancelarReservaResultadoDto {
  readonly reservaCancelada: ReservaDto;
  readonly exemplar: ExemplarDto | null;
  readonly reservaPromovida: ReservaDto | null;
}

/** Cancelar um empréstimo registrado por engano (spec 003 [6.1]): o motivo é obrigatório e fica no histórico. */
export const CancelarEmprestimoRequestSchema = z
  .object({
    motivo: z.string().trim().min(1, "motivo é obrigatório").max(200, "motivo tem no máximo 200 caracteres"),
    versao: z.number().int("versão deve ser inteira").min(1, "versão mínima é 1"),
  })
  .strict();
export type CancelarEmprestimoRequest = z.infer<typeof CancelarEmprestimoRequestSchema>;

export interface CancelamentoDeEmprestimoDto {
  readonly motivo: string;
  readonly canceladoPor: string;
  readonly canceladoEm: string;
}

export interface CancelarEmprestimoResultadoDto {
  readonly emprestimo: EmprestimoDto;
  readonly exemplar: ExemplarDto;
  readonly cancelamento: CancelamentoDeEmprestimoDto;
  readonly reservaAtendida: ReservaDto | null;
}

export interface ResumoDoAlunoDto {
  readonly id: string;
  readonly matricula: string;
  readonly nome: string;
  readonly email: string;
  readonly quantidadeEmprestimosAtivos: number;
  readonly limiteEmprestimos: number;
  readonly emprestimosAtivos: readonly EmprestimoDto[];
  readonly reservas: readonly ReservaDto[];
  readonly multas: readonly MultaDto[];
}

export interface PaginaDeExemplaresDto {
  readonly items: readonly ExemplarDto[];
  readonly nextCursor: string | null;
}

export const AtualizarTabelaDeMultaRequestSchema = z
  .object({
    valorDiarioCentavos: z
      .number()
      .int("valor diário deve ser inteiro em centavos")
      .min(1, "valor diário mínimo é 1 centavo")
      .max(100_000, "valor diário máximo é R$ 1.000,00"),
    versao: z.number().int().min(1),
  })
  .strict();
export type AtualizarTabelaDeMultaRequest = z.infer<typeof AtualizarTabelaDeMultaRequestSchema>;

export interface TabelaDeMultaDto {
  readonly id: string;
  readonly valorDiarioCentavos: number;
  readonly versao: number;
  readonly atualizadoEm: string;
}

// --- Relatórios (ADR-0036): período obrigatório, com os dois dias incluídos, e totais calculados no servidor ---
export const DIAS_DO_MAIOR_RELATORIO = 366;
const MS_POR_DIA = 86_400_000;

const DataDoRelatorioSchema = DateOnlySchema.refine(
  (data) => {
    const ms = Date.parse(`${data}T00:00:00.000Z`);
    // O PostgreSQL não tem ano zero, embora o JavaScript aceite.
    return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(data) && !data.startsWith("0000");
  },
  { message: "data não existe no calendário" },
);

function conferirPeriodo(filtro: { readonly dataInicio: string; readonly dataTermino: string }, ctx: z.RefinementCtx): void {
  const dias = (Date.parse(filtro.dataTermino) - Date.parse(filtro.dataInicio)) / MS_POR_DIA + 1;
  if (dias < 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dataTermino"], message: "data de término é anterior à de início" });
  }
  if (dias > DIAS_DO_MAIOR_RELATORIO) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dataTermino"],
      message: `o período tem no máximo ${DIAS_DO_MAIOR_RELATORIO} dias`,
    });
  }
}

/** Filtro de situação do relatório de empréstimos: o cancelado foi um engano e nunca entra na conta. */
export const SituacaoNoRelatorioDeEmprestimosSchema = SituacaoDoEmprestimoSchema.exclude(["cancelado"]);
export type SituacaoNoRelatorioDeEmprestimos = z.infer<typeof SituacaoNoRelatorioDeEmprestimosSchema>;

/** Filtro de situação do relatório de compras: pedido cancelado não é compra e nunca entra na conta. */
export const SituacaoNoRelatorioDeComprasSchema = SituacaoDoPedidoSchema.exclude(["cancelado"]);
export type SituacaoNoRelatorioDeCompras = z.infer<typeof SituacaoNoRelatorioDeComprasSchema>;

export const RelatorioDeReservasPorAlunoQuerySchema = z
  .object({
    dataInicio: DataDoRelatorioSchema,
    dataTermino: DataDoRelatorioSchema,
    situacao: SituacaoDaReservaSchema.optional(),
  })
  .strict()
  .superRefine(conferirPeriodo);
export type RelatorioDeReservasPorAlunoQuery = z.infer<typeof RelatorioDeReservasPorAlunoQuerySchema>;

export const RelatorioDeObrasMaisEmprestadasQuerySchema = z
  .object({
    dataInicio: DataDoRelatorioSchema,
    dataTermino: DataDoRelatorioSchema,
    situacao: SituacaoNoRelatorioDeEmprestimosSchema.optional(),
  })
  .strict()
  .superRefine(conferirPeriodo);
export type RelatorioDeObrasMaisEmprestadasQuery = z.infer<typeof RelatorioDeObrasMaisEmprestadasQuerySchema>;

export const RelatorioDeComprasPorFornecedorQuerySchema = z
  .object({
    dataInicio: DataDoRelatorioSchema,
    dataTermino: DataDoRelatorioSchema,
    situacao: SituacaoNoRelatorioDeComprasSchema.optional(),
  })
  .strict()
  .superRefine(conferirPeriodo);
export type RelatorioDeComprasPorFornecedorQuery = z.infer<typeof RelatorioDeComprasPorFornecedorQuerySchema>;

export interface TotaisDeReservasDto {
  readonly reservas: number;
  readonly aguardando: number;
  readonly prontas: number;
  readonly concluidas: number;
  readonly expiradas: number;
  readonly canceladas: number;
}

export interface LinhaDeReservasPorAlunoDto extends TotaisDeReservasDto {
  readonly matriculaAluno: string;
  readonly nomeAluno: string;
}

export interface RelatorioDeReservasPorAlunoDto {
  readonly dataInicio: string;
  readonly dataTermino: string;
  readonly situacao: SituacaoDaReserva | null;
  readonly linhas: readonly LinhaDeReservasPorAlunoDto[];
  readonly totais: TotaisDeReservasDto;
}

export interface TotaisDeEmprestimosDto {
  readonly emprestimos: number;
  readonly renovacoes: number;
  readonly devolvidosComAtraso: number;
  readonly multasCentavos: number;
}

export interface LinhaDeObraMaisEmprestadaDto extends TotaisDeEmprestimosDto {
  readonly obraId: string;
  readonly tituloObra: string;
}

export interface RelatorioDeObrasMaisEmprestadasDto {
  readonly dataInicio: string;
  readonly dataTermino: string;
  readonly situacao: SituacaoNoRelatorioDeEmprestimos | null;
  readonly linhas: readonly LinhaDeObraMaisEmprestadaDto[];
  readonly totais: TotaisDeEmprestimosDto;
}

export interface TotaisDeComprasDto {
  readonly pedidos: number;
  readonly exemplaresEncomendados: number;
  readonly exemplaresRecebidos: number;
  readonly valorEncomendadoCentavos: number;
  readonly valorRecebidoCentavos: number;
}

export interface LinhaDeComprasPorFornecedorDto extends TotaisDeComprasDto {
  readonly nomeFornecedor: string;
}

export interface RelatorioDeComprasPorFornecedorDto {
  readonly dataInicio: string;
  readonly dataTermino: string;
  readonly situacao: SituacaoNoRelatorioDeCompras | null;
  readonly linhas: readonly LinhaDeComprasPorFornecedorDto[];
  readonly totais: TotaisDeComprasDto;
}

// --- Aquisição (spec 006) ---
export const PedidoIdParamsSchema = z.object({ pedidoId: IdSchema }).strict();

export const ItemDoPedidoInputSchema = z
  .object({
    obraId: IdSchema,
    quantidade: z
      .number()
      .int("quantidade deve ser inteira")
      .min(1, "quantidade mínima é 1")
      .max(2_147_483_647, "quantidade máxima é 2147483647"),
    precoUnitarioCentavos: z
      .number()
      .int("preço deve ser inteiro em centavos")
      .min(1, "preço mínimo é 1 centavo")
      .max(2_147_483_647, "preço máximo é 2147483647 centavos"),
  })
  .strict();
export type ItemDoPedidoInput = z.infer<typeof ItemDoPedidoInputSchema>;

export const AbrirPedidoRequestSchema = z
  .object({
    nomeFornecedor: z
      .string()
      .trim()
      .min(1, "fornecedor é obrigatório")
      .max(200, "fornecedor tem no máximo 200 caracteres"),
    itens: z
      .array(ItemDoPedidoInputSchema)
      .min(1, "informe ao menos um item")
      .max(100, "máximo de 100 itens por pedido"),
  })
  .strict();
export type AbrirPedidoRequest = z.infer<typeof AbrirPedidoRequestSchema>;

export const ReceberExemplarInputSchema = z.object({ itemId: IdSchema, codigoDeBarras: CodigoDeBarrasSchema }).strict();

export const ReceberExemplaresRequestSchema = z
  .object({
    versao: z.number().int("versão deve ser inteira").min(1, "versão mínima é 1"),
    exemplares: z
      .array(ReceberExemplarInputSchema)
      .min(1, "informe ao menos um exemplar")
      .max(100, "máximo de 100 exemplares por recebimento"),
  })
  .strict()
  .superRefine((request, ctx) => {
    // `codigoDeBarras` já saiu normalizado do CodigoDeBarrasSchema: ` ab-0001 ` e `AB-0001` são o mesmo código (ADR-0006).
    const vistos = new Set<string>();
    request.exemplares.forEach((exemplar, index) => {
      if (vistos.has(exemplar.codigoDeBarras)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["exemplares", index, "codigoDeBarras"],
          message: "código de barras repetido na mesma confirmação",
        });
      }
      vistos.add(exemplar.codigoDeBarras);
    });
  });
export type ReceberExemplaresRequest = z.infer<typeof ReceberExemplaresRequestSchema>;

export const ListarPedidosQuerySchema = z
  .object({
    situacao: SituacaoDoPedidoSchema.optional(),
    limit: LimitQuerySchema,
    cursor: CursorQuerySchema,
  })
  .strict();

export const ItemDoPedidoSchema = z.object({
  id: IdSchema,
  obraId: IdSchema,
  tituloObra: z.string(),
  quantidade: z.number().int().min(1),
  quantidadeRecebida: z.number().int().min(0),
  saldo: z.number().int().min(0),
  precoUnitarioCentavos: z.number().int().min(1),
  totalCentavos: z.number().int().min(1),
});
export type ItemDoPedidoDto = z.infer<typeof ItemDoPedidoSchema>;

export const ExemplarRecebidoSchema = z.object({ itemId: IdSchema, obraId: IdSchema, codigoDeBarras: CodigoDeBarrasSchema });

export const RecebimentoSchema = z.object({
  id: IdSchema,
  recebidoEm: TimestampSchema,
  exemplares: z.array(ExemplarRecebidoSchema),
});
export type RecebimentoDto = z.infer<typeof RecebimentoSchema>;

export const PedidoSchema = z.object({
  id: IdSchema,
  nomeFornecedor: z.string(),
  situacao: SituacaoDoPedidoSchema,
  versao: z.number().int().min(1),
  itens: z.array(ItemDoPedidoSchema),
  recebimentos: z.array(RecebimentoSchema),
  totalCentavos: z.number().int().min(1),
  criadoEm: TimestampSchema,
  enviadoEm: TimestampSchema.nullable(),
  canceladoEm: TimestampSchema.nullable(),
  encerradoEm: TimestampSchema.nullable(),
  atualizadoEm: TimestampSchema,
});
export type PedidoDto = z.infer<typeof PedidoSchema>;

export const PaginaDePedidosSchema = z.object({
  items: z.array(PedidoSchema),
  nextCursor: z.string().nullable(),
});
export type PaginaDePedidosDto = z.infer<typeof PaginaDePedidosSchema>;

export const ReceberExemplaresResultadoSchema = z.object({ recebimento: RecebimentoSchema, pedido: PedidoSchema });
export type ReceberExemplaresResultadoDto = z.infer<typeof ReceberExemplaresResultadoSchema>;

// --- Domain Event ExemplaresRecebidos v1 (Aquisição -> Circulação, ADR-0031) ---
export const ExemplaresRecebidosEventV1Schema = z
  .object({
    eventoId: IdSchema,
    versaoEsquema: z.literal(1),
    ocorridoEm: TimestampSchema,
    pedidoId: IdSchema,
    recebimentoId: IdSchema,
    exemplares: z
      .array(z.object({ obraId: IdSchema, codigoDeBarras: CodigoDeBarrasSchema }).strict())
      .min(1)
      .max(100),
  })
  .strict();
export type ExemplaresRecebidosEventV1 = z.infer<typeof ExemplaresRecebidosEventV1Schema>;

// --- Domain Event ExemplarNovoReservado v1 (Circulação -> Avisos, ADR-0031, ADR-0032) ---
export const ExemplarNovoReservadoEventV1Schema = z
  .object({
    eventoId: IdSchema,
    versaoEsquema: z.literal(1),
    ocorridoEm: TimestampSchema,
    exemplarId: IdSchema,
    codigoDeBarras: CodigoDeBarrasSchema,
    obraId: IdSchema,
    tituloObra: z.string().min(1),
    reservaAtendida: z
      .object({
        reservaId: IdSchema,
        alunoId: IdSchema,
        matriculaAluno: MatriculaSchema,
        emailDestinatario: z.string().email(),
        expiraEm: TimestampSchema,
      })
      .strict(),
  })
  .strict();
export type ExemplarNovoReservadoEventV1 = z.infer<typeof ExemplarNovoReservadoEventV1Schema>;

// --- Domain Event ExemplarDevolvido v1 ---
export const ExemplarDevolvidoEventV1Schema = z
  .object({
    eventoId: IdSchema,
    versaoEsquema: z.literal(1),
    ocorridoEm: TimestampSchema,
    exemplarId: IdSchema,
    codigoDeBarras: CodigoDeBarrasSchema,
    obraId: IdSchema,
    tituloObra: z.string().min(1),
    reservaAtendida: z
      .object({
        reservaId: IdSchema,
        alunoId: IdSchema,
        matriculaAluno: MatriculaSchema,
        emailDestinatario: z.string().email(),
        expiraEm: TimestampSchema,
      })
      .nullable(),
  })
  .strict();
export type ExemplarDevolvidoEventV1 = z.infer<typeof ExemplarDevolvidoEventV1Schema>;

// --- Avisos ---
export const ListarAvisosQuerySchema = z
  .object({
    matriculaAluno: MatriculaSchema.optional(),
    limit: LimitQuerySchema,
    cursor: CursorQuerySchema,
  })
  .strict();

export interface AvisoDto {
  readonly id: string;
  readonly eventoId: string;
  readonly reservaId: string;
  readonly obraId: string;
  readonly tituloObra: string;
  readonly alunoId: string;
  readonly matriculaAluno: string;
  readonly emailDestinatario: string;
  readonly chaveDeIdempotencia: string;
  readonly assunto: string;
  readonly corpo: string;
  readonly situacao: SituacaoDoAviso;
  readonly criadoEm: string;
}

export interface PaginaDeAvisosDto {
  readonly items: readonly AvisoDto[];
  readonly nextCursor: string | null;
}

// --- Auditoria ---
export const ListarEventosDeAuditoriaQuerySchema = z
  .object({
    acao: z
      .string()
      .max(64)
      .regex(/^[a-z0-9_]+\.[a-z0-9_]+$/, "ação inválida")
      .optional(),
    atorId: IdSchema.optional(),
    tipoRecurso: z
      .string()
      .max(32)
      .regex(/^[a-z0-9_]+$/, "tipo de recurso inválido")
      .optional(),
    recursoId: z.string().min(1).max(128).optional(),
    resultado: ResultadoDaAuditoriaSchema.optional(),
    de: TimestampSchema.optional(),
    ate: TimestampSchema.optional(),
    limit: LimitQuerySchema,
    cursor: CursorQuerySchema,
  })
  .strict()
  .refine((q) => !(q.de && q.ate && q.de >= q.ate), {
    message: "parâmetro 'de' deve ser anterior a 'ate'",
    path: ["de"],
  });

export interface EventoDeAuditoriaDto {
  readonly id: string;
  readonly ocorridoEm: string;
  readonly requestId: string;
  readonly atorId: string | null;
  readonly papelAtor: string | null;
  readonly acao: string;
  readonly tipoRecurso: string;
  readonly recursoId: string | null;
  readonly resultado: ResultadoDaAuditoria;
  readonly motivo: string | null;
  readonly alteracoes: Record<string, unknown> | null;
}

export interface PaginaDeEventosDeAuditoriaDto {
  readonly items: readonly EventoDeAuditoriaDto[];
  readonly nextCursor: string | null;
}
