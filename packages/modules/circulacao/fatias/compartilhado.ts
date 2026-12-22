// Tipos compartilhados de injeção, mapeadores de DTO e regras comuns entre as fatias de Circulação (fora de domain/).
// Os mapeadores recebem os objetos de valor do domínio e entregam ao contrato o valor primitivo (texto e centavos).
import type { CopyDto, CopyReturnedEventV1, FineDto, HoldDto, LoanDto, NewCopyReservedEventV1 } from "@biblioteca/contract";
import { type AfterCommitAction, newUuidV7, ProblemError } from "@biblioteca/core";
import type { CatalogFacade } from "@biblioteca/module-acervo/publico";
import type { NoticesFacade } from "@biblioteca/module-avisos/publico";
import type { FineRateFacade } from "@biblioteca/module-configuracao/publico";
import type { LoanProps } from "../dominio/emprestimo.ts";
import { Copy, type CopyProps } from "../dominio/exemplar.ts";
import type { FineProps } from "../dominio/multa.ts";
import { type Barcode, type ClockPort, type Email, type StudentRegistration, SystemClock } from "../dominio/objetos-de-valor.ts";
import type { AcademicRegistryPort, CirculationRepository, SchoolCalendarPort, StudentProps } from "../dominio/ports.ts";
import { Hold, type HoldProps } from "../dominio/reserva.ts";
import { type CirculationRepositoryFactory, kyselyCirculationRepository } from "../infraestrutura/kysely-circulacao-repo.ts";

export interface CirculationDeps {
  readonly catalog: CatalogFacade;
  readonly config: FineRateFacade;
  readonly notices: NoticesFacade;
  readonly academicRegistry: AcademicRegistryPort;
  readonly calendar: SchoolCalendarPort;
  readonly clock?: ClockPort;
  readonly repositoryFor?: CirculationRepositoryFactory;
}

export function resolveClock(deps: CirculationDeps): ClockPort {
  return deps.clock ?? new SystemClock();
}

export function resolveRepoFactory(deps: CirculationDeps): CirculationRepositoryFactory {
  return deps.repositoryFor ?? kyselyCirculationRepository;
}

export function toCopyDto(copy: CopyProps, workTitle: string): CopyDto {
  return {
    id: copy.id,
    workId: copy.workId,
    workTitle,
    barcode: copy.barcode.value,
    status: copy.status,
    version: copy.version,
    createdAt: copy.createdAt,
    updatedAt: copy.updatedAt,
  };
}

export function toLoanDto(
  loan: LoanProps,
  meta: { readonly barcode: Barcode | null; readonly workTitle: string; readonly studentRegistration: StudentRegistration },
): LoanDto {
  return {
    ...loan,
    barcode: meta.barcode?.value ?? "N/D",
    workTitle: meta.workTitle,
    studentRegistration: meta.studentRegistration.value,
  };
}

export function toFineDto(fine: FineProps): FineDto {
  return {
    id: fine.id,
    studentId: fine.studentId,
    loanId: fine.loanId,
    overdueDays: fine.overdueDays,
    dailyRateCents: fine.dailyRate.cents,
    amountCents: fine.amount.cents,
    status: fine.status,
    createdAt: fine.createdAt,
    paidAt: fine.paidAt,
    version: fine.version,
  };
}

export function toHoldDto(
  hold: HoldProps,
  meta: {
    readonly workTitle: string;
    readonly studentRegistration: StudentRegistration;
    readonly assignedBarcode: Barcode | null;
  },
): HoldDto {
  return {
    ...hold,
    workTitle: meta.workTitle,
    studentRegistration: meta.studentRegistration.value,
    assignedBarcode: meta.assignedBarcode?.value ?? null,
  };
}

/** Quem a reserva atendida avisa: o aluno da reserva, com a matrícula e o e-mail do agregado Student. */
interface HoldRecipient {
  readonly id: string;
  readonly registration: StudentRegistration;
  readonly email: Email;
}

interface HoldReadyEventParams {
  readonly occurredAt: string;
  readonly copy: CopyProps;
  readonly workTitle: string;
  readonly promotedHold: HoldProps;
  readonly recipientStudent: HoldRecipient;
}

function toAssignedHoldV1(promotedHold: HoldProps, recipientStudent: HoldRecipient) {
  return {
    holdId: promotedHold.id,
    studentId: recipientStudent.id,
    studentRegistration: recipientStudent.registration.value,
    recipientEmail: recipientStudent.email.value,
    expiresAt: promotedHold.expiresAt!,
  };
}

/** Devolução ou baixa de reserva que passou o exemplar ao próximo da fila (spec 003, ADR-0024). */
export function buildCopyReturnedEventV1(params: HoldReadyEventParams): CopyReturnedEventV1 {
  return {
    eventId: newUuidV7(),
    schemaVersion: 1,
    occurredAt: params.occurredAt,
    copyId: params.copy.id,
    barcode: params.copy.barcode.value,
    workId: params.copy.workId,
    workTitle: params.workTitle,
    assignedHold: toAssignedHoldV1(params.promotedHold, params.recipientStudent),
  };
}

/** Exemplar novo, recebido ou cadastrado, que atendeu a reserva mais antiga da obra (spec 006, ADR-0031). */
export function buildNewCopyReservedEventV1(params: HoldReadyEventParams): NewCopyReservedEventV1 {
  return {
    eventId: newUuidV7(),
    schemaVersion: 1,
    occurredAt: params.occurredAt,
    copyId: params.copy.id,
    barcode: params.copy.barcode.value,
    workId: params.copy.workId,
    workTitle: params.workTitle,
    assignedHold: toAssignedHoldV1(params.promotedHold, params.recipientStudent),
  };
}

export interface PromotedHold {
  /** A reserva que passou a `ready`, já gravada. */
  readonly hold: HoldProps;
  /** O aluno da reserva, para o aviso e para o DTO. */
  readonly student: StudentProps;
}

/**
 * Entrega o exemplar à reserva `waiting` mais antiga da obra (FIFO, RN-07): a reserva passa a `ready` com a
 * janela de retirada, é gravada com a versão lida e o aluno é carregado. Devolve `null` se a obra não tem fila;
 * aluno sem cadastro é violação de integridade (`internal-error`) e aborta a transação de quem chama.
 */
export async function promoteOldestWaitingHold(
  repo: CirculationRepository,
  workId: string,
  copyId: string,
  nowIso: string,
): Promise<PromotedHold | null> {
  const waitingHold = await repo.findNextWaitingHoldFifo(workId);
  if (!waitingHold) return null;
  return promoteWaitingHold(repo, waitingHold, copyId, nowIso);
}

/**
 * A mesma promoção, para quem já leu a reserva `waiting` mais antiga e decidiu com base nela (o cadastro de
 * exemplar novo): a gravação usa a versão lida, então uma mudança paralela da reserva vira `version-conflict`.
 */
export async function promoteWaitingHold(
  repo: CirculationRepository,
  waitingHold: HoldProps,
  copyId: string,
  nowIso: string,
): Promise<PromotedHold> {
  const promotedHold = Hold.reconstitute(waitingHold).assignCopy(copyId, nowIso);
  const hold = await repo.updateHoldWithVersion(promotedHold.props, waitingHold.version);
  const student = await repo.findStudentById(hold.studentId);
  if (!student) {
    throw new ProblemError("internal-error", { detail: "Aluno da reserva promovida não encontrado." });
  }
  return { hold, student };
}

export interface NewCopyContext {
  readonly repo: CirculationRepository;
  readonly notices: NoticesFacade;
  readonly afterCommit: (action: AfterCommitAction) => void;
}

export interface NewCopyInput {
  readonly workId: string;
  readonly barcode: string;
  readonly workTitle: string;
}

export interface RegisteredNewCopy {
  readonly copy: CopyProps;
  /** A reserva que o exemplar atendeu (agora `ready`), ou `null` se a obra não tinha fila. */
  readonly assignedHold: HoldProps | null;
}

/**
 * Todo exemplar novo atende a fila de reserva (RN-13, ADR-0032), seja recebido de um pedido, seja cadastrado à
 * mão. Na transação de quem chama: se a obra tem reserva `waiting`, o exemplar nasce `reserved`, a reserva mais
 * antiga (FIFO) passa a `ready` com a janela de 3 dias e o `NewCopyReserved` v1 sai para os Avisos depois do
 * `COMMIT`; sem fila, o exemplar nasce `available`.
 *
 * Código já cadastrado: no cadastro manual continua `barcode-taken`; no caminho do assinante (`ifAbsent: true`) o
 * exemplar é ignorado e a função devolve `null`, sem tocar na fila. A decisão é do próprio `INSERT … ON CONFLICT
 * DO NOTHING`, então vale também contra um cadastro manual concorrente do mesmo código (ADR-0031).
 */
export async function registerNewCopy(
  ctx: NewCopyContext,
  input: NewCopyInput,
  nowIso: string,
): Promise<RegisteredNewCopy>;
export async function registerNewCopy(
  ctx: NewCopyContext,
  input: NewCopyInput,
  nowIso: string,
  options: { readonly ifAbsent: true },
): Promise<RegisteredNewCopy | null>;
export async function registerNewCopy(
  ctx: NewCopyContext,
  input: NewCopyInput,
  nowIso: string,
  options?: { readonly ifAbsent: true },
): Promise<RegisteredNewCopy | null> {
  const newCopy = { workId: input.workId, barcode: input.barcode };
  const insert = (props: CopyProps): Promise<CopyProps | null> =>
    options?.ifAbsent ? ctx.repo.insertCopyIfAbsent(props) : ctx.repo.insertCopy(props);

  // Uma só leitura da fila decide o estado inicial e é a mesma reserva promovida depois: se ela mudou entre as
  // duas coisas, a gravação com a versão lida dá `version-conflict` (409), nunca um exemplar `reserved` sem reserva.
  const waitingHold = await ctx.repo.findNextWaitingHoldFifo(input.workId);
  if (!waitingHold) {
    const copy = await insert(Copy.register(newCopy, nowIso).props);
    return copy ? { copy, assignedHold: null } : null;
  }

  const copy = await insert(Copy.registerReserved(newCopy, nowIso).props);
  if (!copy) return null;
  const promoted = await promoteWaitingHold(ctx.repo, waitingHold, copy.id, nowIso);
  const { hold: assignedHold, student: recipientStudent } = promoted;

  const event = buildNewCopyReservedEventV1({
    occurredAt: nowIso,
    copy,
    workTitle: input.workTitle,
    promotedHold: assignedHold,
    recipientStudent,
  });
  ctx.afterCommit(() => ctx.notices.handleNewCopyReserved(event));
  return { copy, assignedHold };
}
