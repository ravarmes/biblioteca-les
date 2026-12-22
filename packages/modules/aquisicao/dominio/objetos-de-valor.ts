// Objetos de valor da Aquisição (spec 006, ADR-0006, ADR-0025): nome do fornecedor e código de barras.
// Sem identidade, iguais pelo valor (`ehIgualA`), imutáveis e nascidos válidos pela fábrica `de`; o construtor
// é privado e o `brand` impede que o TypeScript troque um pelo outro.
import { ProblemError } from "@biblioteca/core";

/** Nome do fornecedor do pedido: sem espaços nas pontas, com 1 a 200 caracteres (não há cadastro de fornecedores). */
export class NomeDoFornecedor {
  private readonly brand = "NomeDoFornecedor";

  private constructor(readonly valor: string) {}

  static de(bruto: string): NomeDoFornecedor {
    const valor = bruto.trim();
    if (valor.length === 0) {
      throw new ProblemError("validation-error", {
        detail: "Fornecedor inválido.",
        errors: [{ field: "nomeFornecedor", message: "fornecedor não pode ficar vazio" }],
      });
    }
    if (valor.length > 200) {
      throw new ProblemError("validation-error", {
        detail: "Fornecedor excede o limite.",
        errors: [{ field: "nomeFornecedor", message: "fornecedor deve ter no máximo 200 caracteres" }],
      });
    }
    return new NomeDoFornecedor(valor);
  }

  ehIgualA(outro: NomeDoFornecedor): boolean {
    return outro.valor === this.valor;
  }
}

/** Código de barras do exemplar lido no balcão (ADR-0006): sem espaços nas pontas e em maiúsculas. */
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
