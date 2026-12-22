// Registro das falhas do pós-commit (ADR-0024, ADR-0031): o mediador engole o erro para não desfazer o COMMIT e o
// repassa ao gancho `onAfterCommitError`. Sem este registro, um `ExemplaresRecebidos` que a Circulação não aceitou
// deixaria o exemplar só na Aquisição sem rastro algum.
import { ProblemError } from "@biblioteca/core";

const EMAIL_PATTERN = /[^\s@]+@[^\s@]+/g;

/** Uma linha JSON no `stderr`: caso de uso, código (ou nome) do erro e mensagem, sem endereço de e-mail. Nada de aluno, matrícula ou nome. */
export function logAfterCommitError(
  useCaseName: string,
  error: unknown,
  write: (linha: string) => void = (linha) => console.error(linha),
): void {
  const code = error instanceof ProblemError ? error.code : error instanceof Error ? error.name : "unknown";
  const message = error instanceof Error ? error.message.replace(EMAIL_PATTERN, "[e-mail omitido]") : "Erro desconhecido.";
  write(
    JSON.stringify({
      level: "error",
      message: "Falha no pós-commit; o COMMIT foi mantido",
      useCase: useCaseName,
      errorCode: code,
      errorMessage: message,
    }),
  );
}
