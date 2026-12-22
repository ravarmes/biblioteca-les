// Objetos de valor e relógio determinístico do módulo Circulação (ADR-0025, ADR-0028).
//
// Um objeto de valor não tem identidade: dois com o mesmo valor são o mesmo (`ehIgualA`). Ele é imutável e
// nasce válido: a fábrica `de` confere o valor e recusa o inválido, e por isso não circula código de barras,
// matrícula, e-mail ou dinheiro inválido pelo domínio. O construtor é privado; o `brand` privado impede que o
// TypeScript aceite um no lugar do outro só porque os dois guardam um `value`.
import { ProblemError } from "@biblioteca/core";

export interface ClockPort {
  nowIso(): string;
  todayYmd(): string;
}

export class SystemClock implements ClockPort {
  nowIso(): string {
    return new Date().toISOString();
  }

  todayYmd(): string {
    return this.nowIso().slice(0, 10);
  }
}

export class FixedClock implements ClockPort {
  #currentIso: string;

  constructor(isoUtc: string) {
    this.#currentIso = new Date(isoUtc).toISOString();
  }

  setNow(isoUtc: string): void {
    this.#currentIso = new Date(isoUtc).toISOString();
  }

  advanceDays(days: number): void {
    const next = new Date(Date.parse(this.#currentIso) + days * 86_400_000);
    this.#currentIso = next.toISOString();
  }

  nowIso(): string {
    return this.#currentIso;
  }

  todayYmd(): string {
    return this.#currentIso.slice(0, 10);
  }
}

/** Código de barras do exemplar (ADR-0006): sem espaços nas pontas e em maiúsculas. */
export class CodigoDeBarras {
  private readonly brand = "CodigoDeBarras";

  private constructor(readonly valor: string) {}

  static de(bruto: string): CodigoDeBarras {
    const valor = bruto.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,32}$/.test(valor)) {
      throw new ProblemError("validation-error", {
        detail: "Código de barras inválido.",
        errors: [{ field: "codigoDeBarras", message: "deve ter entre 4 e 32 caracteres alfanuméricos ou hífen" }],
      });
    }
    return new CodigoDeBarras(valor);
  }

  ehIgualA(outro: CodigoDeBarras): boolean {
    return outro.valor === this.valor;
  }
}

/** Matrícula acadêmica do aluno (o RA da Secretaria), sem espaços nas pontas. */
export class Matricula {
  private readonly brand = "Matricula";

  private constructor(readonly valor: string) {}

  static de(bruto: string): Matricula {
    const valor = bruto.trim();
    if (!/^[A-Za-z0-9-]{3,32}$/.test(valor)) {
      throw new ProblemError("validation-error", {
        detail: "Matrícula acadêmica inválida.",
        errors: [{ field: "matriculaAluno", message: "deve ter entre 3 e 32 caracteres alfanuméricos ou hífen" }],
      });
    }
    return new Matricula(valor);
  }

  ehIgualA(outro: Matricula): boolean {
    return outro.valor === this.valor;
  }
}

/**
 * E-mail do aluno. Nasce sem espaços nas pontas e com o domínio em minúsculas; a parte antes do @ fica como
 * veio, porque pela norma do e-mail (RFC 5321) só o domínio não diferencia maiúscula.
 */
export class Email {
  private readonly brand = "Email";

  private constructor(readonly valor: string) {}

  static de(bruto: string): Email {
    const valor = bruto.trim();
    if (!/^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(valor)) {
      throw new ProblemError("validation-error", {
        detail: "E-mail inválido.",
        errors: [{ field: "email", message: "deve ter um @ e um domínio com ponto, sem espaços" }],
      });
    }
    return new Email(dominioEmMinusculas(valor));
  }

  ehIgualA(outro: Email): boolean {
    return outro.valor === this.valor;
  }
}

function dominioEmMinusculas(email: string): string {
  const at = email.lastIndexOf("@");
  return email.slice(0, at + 1) + email.slice(at + 1).toLowerCase();
}

/** Dinheiro em centavos inteiros (RN-04): sem fração de centavo e sem valor negativo. */
export class Dinheiro {
  private readonly brand = "Dinheiro";

  private constructor(readonly centavos: number) {}

  static deCentavos(centavos: number): Dinheiro {
    if (!Number.isInteger(centavos) || centavos < 0) {
      throw new ProblemError("validation-error", {
        detail: "Valor em dinheiro inválido: use centavos inteiros, sem valor negativo.",
      });
    }
    return new Dinheiro(centavos);
  }

  static zero(): Dinheiro {
    return new Dinheiro(0);
  }

  somar(outro: Dinheiro): Dinheiro {
    return new Dinheiro(this.centavos + outro.centavos);
  }

  multiplicarPor(fator: number): Dinheiro {
    return Dinheiro.deCentavos(this.centavos * fator);
  }

  ehIgualA(outro: Dinheiro): boolean {
    return outro.centavos === this.centavos;
  }

  /** O valor como se lê no balcão: `R$ 3,50`. */
  formatar(): string {
    return `R$ ${(this.centavos / 100).toFixed(2).replace(".", ",")}`;
  }
}

export function somarDiasUtcIso(baseIso: string, dias: number): string {
  const ms = Date.parse(baseIso);
  if (Number.isNaN(ms)) {
    throw new ProblemError("internal-error", { detail: `Data ISO inválida no cálculo de prazo: ${baseIso}` });
  }
  return new Date(ms + dias * 86_400_000).toISOString();
}
