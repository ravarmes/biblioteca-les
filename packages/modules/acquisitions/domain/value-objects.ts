// Objetos de valor da Aquisição (spec 006, ADR-0006, ADR-0025): nome do fornecedor e código de barras.
// Sem identidade, iguais pelo valor (`equals`), imutáveis e nascidos válidos pela fábrica `of`; o construtor
// é privado e o `brand` impede que o TypeScript troque um pelo outro.
import { ProblemError } from "@biblioteca/core";

/** Nome do fornecedor do pedido: sem espaços nas pontas, com 1 a 200 caracteres (não há cadastro de fornecedores). */
export class SupplierName {
  private readonly brand = "SupplierName";

  private constructor(readonly value: string) {}

  static of(raw: string): SupplierName {
    const value = raw.trim();
    if (value.length === 0) {
      throw new ProblemError("validation-error", {
        detail: "Fornecedor inválido.",
        errors: [{ field: "supplierName", message: "fornecedor não pode ficar vazio" }],
      });
    }
    if (value.length > 200) {
      throw new ProblemError("validation-error", {
        detail: "Fornecedor excede o limite.",
        errors: [{ field: "supplierName", message: "fornecedor deve ter no máximo 200 caracteres" }],
      });
    }
    return new SupplierName(value);
  }

  equals(other: SupplierName): boolean {
    return other.value === this.value;
  }
}

/** Código de barras do exemplar lido no balcão (ADR-0006): sem espaços nas pontas e em maiúsculas. */
export class Barcode {
  private readonly brand = "Barcode";

  private constructor(readonly value: string) {}

  static of(raw: string): Barcode {
    const value = raw.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,32}$/.test(value)) {
      throw new ProblemError("validation-error", {
        detail: "Código de barras inválido.",
        errors: [{ field: "barcode", message: "deve ter entre 4 e 32 caracteres alfanuméricos ou hífen" }],
      });
    }
    return new Barcode(value);
  }

  equals(other: Barcode): boolean {
    return other.value === this.value;
  }
}
