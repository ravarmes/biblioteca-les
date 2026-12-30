// Tipos compartilhados de injeção, mapeadores de DTO e regras comuns entre as fatias de Circulação (fora de dominio/).
// Os mapeadores recebem os objetos de valor do domínio e entregam ao contrato o valor primitivo (texto e centavos).
import type { EmprestimoDto, ExemplarDevolvidoEventV1, ExemplarDto, ExemplarNovoReservadoEventV1, MultaDto, ReservaDto } from "@biblioteca/contract";
import { type AfterCommitAction, newUuidV7, ProblemError } from "@biblioteca/core";
import type { AcervoFacade } from "@biblioteca/module-acervo/publico";
import type { AvisosFacade } from "@biblioteca/module-avisos/publico";
import type { EmprestimoProps } from "../dominio/emprestimo.ts";
import { Exemplar, type ExemplarProps } from "../dominio/exemplar.ts";
import type { MultaProps } from "../dominio/multa.ts";
import { type ClockPort, type CodigoDeBarras, type Email, type Matricula, SystemClock } from "../dominio/objetos-de-valor.ts";
import type { AlunoProps, CalendarioAcademicoPort, CirculacaoRepository, SecretariaPort } from "../dominio/ports.ts";
import { Reserva, type ReservaProps } from "../dominio/reserva.ts";
import { type CirculacaoRepositoryFactory, kyselyCirculacaoRepository } from "../infraestrutura/kysely-circulacao-repo.ts";
import { kyselyTabelaDeMultaRepository, type TabelaDeMultaRepositoryFactory } from "../infraestrutura/tabela-de-multa-repository.ts";

export interface CirculacaoDeps {
  readonly acervo: AcervoFacade;
  readonly avisos: AvisosFacade;
  readonly secretaria: SecretariaPort;
  readonly calendario: CalendarioAcademicoPort;
  readonly clock?: ClockPort;
  readonly repositoryFor?: CirculacaoRepositoryFactory;
  readonly tabelaDeMultaRepositoryFor?: TabelaDeMultaRepositoryFactory;
}

export function resolveClock(deps: CirculacaoDeps): ClockPort {
  return deps.clock ?? new SystemClock();
}

export function resolveRepoFactory(deps: CirculacaoDeps): CirculacaoRepositoryFactory {
  return deps.repositoryFor ?? kyselyCirculacaoRepository;
}

export function resolveTabelaDeMultaRepoFactory(deps: CirculacaoDeps): TabelaDeMultaRepositoryFactory {
  return deps.tabelaDeMultaRepositoryFor ?? kyselyTabelaDeMultaRepository;
}

export function paraExemplarDto(exemplar: ExemplarProps, tituloObra: string): ExemplarDto {
  return {
    id: exemplar.id,
    obraId: exemplar.obraId,
    tituloObra,
    codigoDeBarras: exemplar.codigoDeBarras.valor,
    situacao: exemplar.situacao,
    versao: exemplar.versao,
    criadoEm: exemplar.criadoEm,
    atualizadoEm: exemplar.atualizadoEm,
  };
}

/** O exemplar de um empréstimo: é ele que diz a obra, porque o empréstimo não a guarda (ADR-0037). */
export async function buscarExemplarDoEmprestimo(repo: CirculacaoRepository, emprestimoId: string): Promise<ExemplarProps> {
  const emprestimo = await repo.buscarEmprestimoPorId(emprestimoId);
  if (!emprestimo) {
    throw new ProblemError("not-found", { detail: "Empréstimo não encontrado." });
  }
  const exemplar = await repo.buscarExemplarPorId(emprestimo.exemplarId);
  if (!exemplar) {
    throw new ProblemError("internal-error", { detail: "Registro vinculado ao empréstimo não encontrado." });
  }
  return exemplar;
}

export function paraEmprestimoDto(
  emprestimo: EmprestimoProps,
  meta: { readonly exemplar: Pick<ExemplarProps, "obraId" | "codigoDeBarras">; readonly tituloObra: string; readonly matriculaAluno: Matricula },
): EmprestimoDto {
  return {
    ...emprestimo,
    obraId: meta.exemplar.obraId,
    codigoDeBarras: meta.exemplar.codigoDeBarras.valor,
    tituloObra: meta.tituloObra,
    matriculaAluno: meta.matriculaAluno.valor,
  };
}

export function paraMultaDto(multa: MultaProps): MultaDto {
  return {
    id: multa.id,
    alunoId: multa.alunoId,
    emprestimoId: multa.emprestimoId,
    diasDeAtraso: multa.diasDeAtraso,
    valorDiarioCentavos: multa.valorDiario.centavos,
    valorCentavos: multa.valor.centavos,
    situacao: multa.situacao,
    criadoEm: multa.criadoEm,
    quitadaEm: multa.quitadaEm,
    versao: multa.versao,
  };
}

export function paraReservaDto(
  reserva: ReservaProps,
  meta: {
    readonly tituloObra: string;
    readonly matriculaAluno: Matricula;
    readonly codigoDeBarrasAtribuido: CodigoDeBarras | null;
  },
): ReservaDto {
  return {
    ...reserva,
    tituloObra: meta.tituloObra,
    matriculaAluno: meta.matriculaAluno.valor,
    codigoDeBarrasAtribuido: meta.codigoDeBarrasAtribuido?.valor ?? null,
  };
}

/** Quem a reserva atendida avisa: o aluno da reserva, com a matrícula e o e-mail do agregado Aluno. */
interface DestinatarioDaReserva {
  readonly id: string;
  readonly matricula: Matricula;
  readonly email: Email;
}

interface ReservaProntaEventParams {
  readonly ocorridoEm: string;
  readonly exemplar: ExemplarProps;
  readonly tituloObra: string;
  readonly reservaPromovida: ReservaProps;
  readonly alunoDestinatario: DestinatarioDaReserva;
}

function paraReservaAtendidaV1(reservaPromovida: ReservaProps, alunoDestinatario: DestinatarioDaReserva) {
  return {
    reservaId: reservaPromovida.id,
    alunoId: alunoDestinatario.id,
    matriculaAluno: alunoDestinatario.matricula.valor,
    emailDestinatario: alunoDestinatario.email.valor,
    expiraEm: reservaPromovida.expiraEm!,
  };
}

/** Devolução, cancelamento de empréstimo ou fim de uma reserva sem retirada que passou o exemplar ao próximo da fila (spec 003, ADR-0024). */
export function montarExemplarDevolvidoEventV1(params: ReservaProntaEventParams): ExemplarDevolvidoEventV1 {
  return {
    eventoId: newUuidV7(),
    versaoEsquema: 1,
    ocorridoEm: params.ocorridoEm,
    exemplarId: params.exemplar.id,
    codigoDeBarras: params.exemplar.codigoDeBarras.valor,
    obraId: params.exemplar.obraId,
    tituloObra: params.tituloObra,
    reservaAtendida: paraReservaAtendidaV1(params.reservaPromovida, params.alunoDestinatario),
  };
}

/** Exemplar novo, recebido ou cadastrado, que atendeu a reserva mais antiga da obra (spec 006, ADR-0031). */
export function montarExemplarNovoReservadoEventV1(params: ReservaProntaEventParams): ExemplarNovoReservadoEventV1 {
  return {
    eventoId: newUuidV7(),
    versaoEsquema: 1,
    ocorridoEm: params.ocorridoEm,
    exemplarId: params.exemplar.id,
    codigoDeBarras: params.exemplar.codigoDeBarras.valor,
    obraId: params.exemplar.obraId,
    tituloObra: params.tituloObra,
    reservaAtendida: paraReservaAtendidaV1(params.reservaPromovida, params.alunoDestinatario),
  };
}

export interface ReservaPromovida {
  /** A reserva que passou a `pronta`, já gravada. */
  readonly reserva: ReservaProps;
  /** O aluno da reserva, para o aviso e para o DTO. */
  readonly aluno: AlunoProps;
}

/**
 * Entrega o exemplar à reserva `aguardando` mais antiga da obra (FIFO, RN-07): a reserva passa a `pronta` com a
 * janela de retirada, é gravada com a versão lida e o aluno é carregado. Devolve `null` se a obra não tem fila;
 * aluno sem cadastro é violação de integridade (`internal-error`) e aborta a transação de quem chama.
 */
export async function promoverReservaMaisAntiga(
  repo: CirculacaoRepository,
  obraId: string,
  exemplarId: string,
  nowIso: string,
): Promise<ReservaPromovida | null> {
  await repo.bloquearFilaDaObra(obraId);
  const reservaAguardando = await repo.buscarProximaReservaDaFila(obraId);
  if (!reservaAguardando) return null;
  return promoverReserva(repo, reservaAguardando, exemplarId, nowIso);
}

/**
 * A mesma promoção, para quem já leu a reserva `aguardando` mais antiga e decidiu com base nela (o cadastro de
 * exemplar novo): a gravação usa a versão lida, então uma mudança paralela da reserva vira `version-conflict`.
 */
export async function promoverReserva(
  repo: CirculacaoRepository,
  reservaAguardando: ReservaProps,
  exemplarId: string,
  nowIso: string,
): Promise<ReservaPromovida> {
  const reservaPromovida = Reserva.reconstituir(reservaAguardando).atribuirExemplar(exemplarId, nowIso);
  const reserva = await repo.atualizarReservaComVersao(reservaPromovida.props, reservaAguardando.versao);
  const aluno = await repo.buscarAlunoPorId(reserva.alunoId);
  if (!aluno) {
    throw new ProblemError("internal-error", { detail: "Aluno da reserva promovida não encontrado." });
  }
  return { reserva, aluno };
}

export interface AtendimentoDaFilaContext {
  readonly repo: CirculacaoRepository;
  readonly avisos: AvisosFacade;
  readonly afterCommit: (action: AfterCommitAction) => void;
}

export interface ExemplarRepassado {
  readonly exemplar: ExemplarProps;
  /** A reserva que ficou com o exemplar (agora `pronta`), ou `null` se a obra não tinha fila. */
  readonly reservaPromovida: ReservaDto | null;
}

/**
 * O exemplar separado para uma reserva que acabou sem retirada, expirada ou cancelada, passa à mais antiga da fila
 * (RN-07); sem fila, volta a `disponivel`. O aviso ao aluno promovido sai depois do `COMMIT`.
 */
export async function repassarExemplarDaReserva(
  ctx: AtendimentoDaFilaContext,
  separado: ExemplarProps,
  tituloObra: string,
  nowIso: string,
): Promise<ExemplarRepassado> {
  const promovida = await promoverReservaMaisAntiga(ctx.repo, separado.obraId, separado.id, nowIso);
  const liberado = Exemplar.reconstituir(separado).liberarReserva(promovida !== null, nowIso);
  const exemplar = await ctx.repo.atualizarExemplarComVersao(liberado.props, separado.versao);
  if (!promovida) return { exemplar, reservaPromovida: null };

  const evento = montarExemplarDevolvidoEventV1({
    ocorridoEm: nowIso,
    exemplar,
    tituloObra,
    reservaPromovida: promovida.reserva,
    alunoDestinatario: promovida.aluno,
  });
  ctx.afterCommit(() => ctx.avisos.tratarExemplarDevolvido(evento));
  return {
    exemplar,
    reservaPromovida: paraReservaDto(promovida.reserva, {
      tituloObra,
      matriculaAluno: promovida.aluno.matricula,
      codigoDeBarrasAtribuido: exemplar.codigoDeBarras,
    }),
  };
}

export interface ExemplarNovoInput {
  readonly obraId: string;
  readonly codigoDeBarras: string;
  readonly tituloObra: string;
}

export interface ExemplarNovoCadastrado {
  readonly exemplar: ExemplarProps;
  /** A reserva que o exemplar atendeu (agora `pronta`), ou `null` se a obra não tinha fila. */
  readonly reservaAtendida: ReservaProps | null;
}

/**
 * Todo exemplar novo atende a fila de reserva (RN-13, ADR-0032), seja recebido de um pedido, seja cadastrado à
 * mão. Na transação de quem chama: se a obra tem reserva `aguardando`, o exemplar nasce `reservado`, a reserva mais
 * antiga (FIFO) passa a `pronta` com a janela de 3 dias e o `ExemplarNovoReservado` v1 sai para os Avisos depois do
 * `COMMIT`; sem fila, o exemplar nasce `disponivel`.
 *
 * Código já cadastrado: no cadastro manual continua `codigo-de-barras-ja-cadastrado`; no caminho do assinante (`seAusente: true`) o
 * exemplar é ignorado e a função devolve `null`, sem tocar na fila. A decisão é do próprio `INSERT … ON CONFLICT
 * DO NOTHING`, então vale também contra um cadastro manual concorrente do mesmo código (ADR-0031).
 */
export async function cadastrarExemplarNovo(
  ctx: AtendimentoDaFilaContext,
  input: ExemplarNovoInput,
  nowIso: string,
): Promise<ExemplarNovoCadastrado>;
export async function cadastrarExemplarNovo(
  ctx: AtendimentoDaFilaContext,
  input: ExemplarNovoInput,
  nowIso: string,
  options: { readonly seAusente: true },
): Promise<ExemplarNovoCadastrado | null>;
export async function cadastrarExemplarNovo(
  ctx: AtendimentoDaFilaContext,
  input: ExemplarNovoInput,
  nowIso: string,
  options?: { readonly seAusente: true },
): Promise<ExemplarNovoCadastrado | null> {
  const exemplarNovo = { obraId: input.obraId, codigoDeBarras: input.codigoDeBarras };
  const inserir = (props: ExemplarProps): Promise<ExemplarProps | null> =>
    options?.seAusente ? ctx.repo.inserirExemplarSeAusente(props) : ctx.repo.inserirExemplar(props);

  // Uma só leitura da fila decide o estado inicial e é a mesma reserva promovida depois: se ela mudou entre as
  // duas coisas, a gravação com a versão lida dá `version-conflict` (409), nunca um exemplar `reservado` sem reserva.
  await ctx.repo.bloquearFilaDaObra(input.obraId);
  const reservaAguardando = await ctx.repo.buscarProximaReservaDaFila(input.obraId);
  if (!reservaAguardando) {
    const exemplar = await inserir(Exemplar.cadastrar(exemplarNovo, nowIso).props);
    return exemplar ? { exemplar, reservaAtendida: null } : null;
  }

  const exemplar = await inserir(Exemplar.cadastrarReservado(exemplarNovo, nowIso).props);
  if (!exemplar) return null;
  const promovida = await promoverReserva(ctx.repo, reservaAguardando, exemplar.id, nowIso);
  const { reserva: reservaAtendida, aluno: alunoDestinatario } = promovida;

  const evento = montarExemplarNovoReservadoEventV1({
    ocorridoEm: nowIso,
    exemplar,
    tituloObra: input.tituloObra,
    reservaPromovida: reservaAtendida,
    alunoDestinatario,
  });
  ctx.afterCommit(() => ctx.avisos.tratarExemplarNovoReservado(evento));
  return { exemplar, reservaAtendida };
}
