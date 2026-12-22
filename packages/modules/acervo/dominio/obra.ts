// Domínio puro do Acervo (spec 002, ADR-0005, ADR-0021, ADR-0025).
// Isbn e TituloDaObra são objetos de valor: sem identidade, iguais pelo valor (`ehIgualA`), imutáveis e nascidos
// válidos pela fábrica `de`; o construtor é privado e o `brand` impede que o TypeScript troque um pelo outro.
import { newUuidV7, ProblemError } from "@biblioteca/core";

export interface ObraProps {
  readonly id: string;
  readonly titulo: TituloDaObra;
  readonly autores: readonly string[];
  readonly assunto: string;
  readonly isbn: Isbn | null;
  readonly versao: number;
  readonly criadoEm: string;
  readonly atualizadoEm: string;
}

/** ISBN da obra: sem espaços nem hífens, com o dígito verificador do ISBN-10 ou do ISBN-13 conferido. */
export class Isbn {
  private readonly brand = "Isbn";

  private constructor(readonly valor: string) {}

  static de(bruto: string): Isbn {
    const limpo = bruto.replace(/[\s-]+/g, "").toUpperCase();
    if (limpo.length === 10) {
      if (!ehIsbn10Valido(limpo)) {
        throw new ProblemError("validation-error", {
          detail: "ISBN-10 inválido.",
          errors: [{ field: "isbn", message: "dígito verificador do ISBN-10 é inválido" }],
        });
      }
      return new Isbn(limpo);
    }
    if (limpo.length === 13) {
      if (!ehIsbn13Valido(limpo)) {
        throw new ProblemError("validation-error", {
          detail: "ISBN-13 inválido.",
          errors: [{ field: "isbn", message: "dígito verificador do ISBN-13 é inválido" }],
        });
      }
      return new Isbn(limpo);
    }
    throw new ProblemError("validation-error", {
      detail: "ISBN inválido.",
      errors: [{ field: "isbn", message: "ISBN deve ter 10 ou 13 dígitos" }],
    });
  }

  ehIgualA(outro: Isbn): boolean {
    return outro.valor === this.valor;
  }
}

/** Título da obra: sem espaços nas pontas, com 1 a 200 caracteres. */
export class TituloDaObra {
  private readonly brand = "TituloDaObra";

  private constructor(readonly valor: string) {}

  static de(bruto: string): TituloDaObra {
    return new TituloDaObra(normalizarTexto(bruto, "titulo", 200, "título"));
  }

  ehIgualA(outro: TituloDaObra): boolean {
    return outro.valor === this.valor;
  }
}

export function ehIsbn10Valido(limpo: string): boolean {
  if (!/^\d{9}[\dX]$/.test(limpo)) return false;
  let soma = 0;
  for (let i = 0; i < 10; i++) {
    const ch = limpo[i]!;
    const digito = ch === "X" ? 10 : Number(ch);
    soma += (10 - i) * digito;
  }
  return soma % 11 === 0;
}

export function ehIsbn13Valido(limpo: string): boolean {
  if (!/^\d{13}$/.test(limpo)) return false;
  let soma = 0;
  for (let i = 0; i < 12; i++) {
    const peso = i % 2 === 0 ? 1 : 3;
    soma += Number(limpo[i]!) * peso;
  }
  const check = (10 - (soma % 10)) % 10;
  return check === Number(limpo[12]!);
}

function normalizarTexto(valor: string, field: string, tamanhoMaximo: number, rotulo: string): string {
  const semEspacos = valor.trim();
  if (semEspacos.length === 0) {
    throw new ProblemError("validation-error", {
      detail: `${rotulo} inválido.`,
      errors: [{ field, message: `${rotulo} não pode ficar vazio` }],
    });
  }
  if (semEspacos.length > tamanhoMaximo) {
    throw new ProblemError("validation-error", {
      detail: `${rotulo} excede o limite.`,
      errors: [{ field, message: `${rotulo} deve ter no máximo ${tamanhoMaximo} caracteres` }],
    });
  }
  return semEspacos;
}

function normalizarAutores(autores: readonly string[]): string[] {
  if (autores.length === 0 || autores.length > 20) {
    throw new ProblemError("validation-error", {
      detail: "Lista de autores inválida.",
      errors: [{ field: "autores", message: "informe entre 1 e 20 autores" }],
    });
  }
  return autores.map((a, idx) => normalizarTexto(a, `autores.${idx}`, 120, "autor"));
}

function listasIguais(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

function mesmoIsbn(a: Isbn | null, b: Isbn | null): boolean {
  return a === null || b === null ? a === b : a.ehIgualA(b);
}

/** ISBN em branco vira "sem ISBN"; o resto passa pelo objeto de valor. */
function isbnOuNulo(bruto: string | null | undefined): Isbn | null {
  return bruto === undefined || bruto === null || bruto.trim() === "" ? null : Isbn.de(bruto);
}

export interface EditarObraInput {
  readonly titulo?: string;
  readonly autores?: readonly string[];
  readonly assunto?: string;
  readonly isbn?: string | null;
}

export class Obra {
  readonly props: ObraProps;

  private constructor(props: ObraProps) {
    this.props = props;
  }

  static reconstituir(props: ObraProps): Obra {
    return new Obra(props);
  }

  static catalogar(
    input: {
      readonly titulo: string;
      readonly autores: readonly string[];
      readonly assunto: string;
      readonly isbn?: string | null;
    },
    nowIso: string = new Date().toISOString(),
  ): Obra {
    const titulo = TituloDaObra.de(input.titulo);
    const autores = normalizarAutores(input.autores);
    const assunto = normalizarTexto(input.assunto, "assunto", 120, "assunto");
    const isbn = isbnOuNulo(input.isbn);

    return new Obra({
      id: newUuidV7(),
      titulo,
      autores,
      assunto,
      isbn,
      versao: 1,
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    });
  }

  editar(
    dados: EditarObraInput,
    versaoEsperada: number,
    nowIso: string = new Date().toISOString(),
  ): {
    readonly obra: Obra;
    readonly mudou: boolean;
    readonly mudancas: Record<string, { readonly antes: unknown; readonly depois: unknown }>;
  } {
    if (this.props.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Esta obra foi alterada por outra pessoa; recarregue para continuar.",
        currentVersion: this.props.versao,
      });
    }

    const proximoTitulo = dados.titulo !== undefined ? TituloDaObra.de(dados.titulo) : this.props.titulo;
    const proximosAutores = dados.autores !== undefined ? normalizarAutores(dados.autores) : [...this.props.autores];
    const proximoAssunto =
      dados.assunto !== undefined ? normalizarTexto(dados.assunto, "assunto", 120, "assunto") : this.props.assunto;

    const proximoIsbn = dados.isbn !== undefined ? isbnOuNulo(dados.isbn) : this.props.isbn;

    // O registro de mudanças vai para a auditoria: leva o valor primitivo, não o objeto de valor
    const mudancas: Record<string, { antes: unknown; depois: unknown }> = {};
    if (!proximoTitulo.ehIgualA(this.props.titulo)) {
      mudancas["titulo"] = { antes: this.props.titulo.valor, depois: proximoTitulo.valor };
    }
    if (!listasIguais(proximosAutores, this.props.autores)) {
      mudancas["autores"] = { antes: this.props.autores, depois: proximosAutores };
    }
    if (proximoAssunto !== this.props.assunto) mudancas["assunto"] = { antes: this.props.assunto, depois: proximoAssunto };
    if (!mesmoIsbn(proximoIsbn, this.props.isbn)) {
      mudancas["isbn"] = { antes: this.props.isbn?.valor ?? null, depois: proximoIsbn?.valor ?? null };
    }

    const mudou = Object.keys(mudancas).length > 0;
    if (!mudou) {
      return { obra: this, mudou: false, mudancas: {} };
    }

    return {
      mudou: true,
      mudancas,
      obra: new Obra({
        ...this.props,
        titulo: proximoTitulo,
        autores: proximosAutores,
        assunto: proximoAssunto,
        isbn: proximoIsbn,
        versao: this.props.versao + 1,
        atualizadoEm: nowIso,
      }),
    };
  }
}
