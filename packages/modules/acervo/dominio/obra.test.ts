import { ProblemError } from "@biblioteca/core";
import { describe, expect, test } from "vitest";
import { ACERVO_SCOPE } from "./obra-repository.ts";
import { ehIsbn10Valido, ehIsbn13Valido, Isbn, Obra, TituloDaObra } from "./obra.ts";

describe("Domínio do Acervo — Obra, Isbn e TituloDaObra (spec 002)", () => {
  test("define ACERVO_SCOPE como mod_acervo no schema acervo", () => {
    expect(ACERVO_SCOPE).toEqual({ role: "mod_acervo", searchPath: "acervo" });
  });

  test("[1.1] cria obra normalizando espaços das pontas, ISBN em branco vira null e aceita ISBN-13/ISBN-10 com X", () => {
    const obra = Obra.catalogar({
      titulo: "  Domain-Driven Design  ",
      autores: ["  Eric Evans  "],
      assunto: "  Arquitetura de Software  ",
      isbn: " 978-0-321-12521-7 ",
    });

    expect(obra.props.titulo.valor).toBe("Domain-Driven Design");
    expect(obra.props.autores).toEqual(["Eric Evans"]);
    expect(obra.props.assunto).toBe("Arquitetura de Software");
    expect(obra.props.isbn?.valor).toBe("9780321125217");
    expect(obra.props.versao).toBe(1);

    const semIsbnDeTextoEmBranco = Obra.catalogar({
      titulo: "Sem ISBN",
      autores: ["Autor"],
      assunto: "Geral",
      isbn: "   ",
    });
    expect(semIsbnDeTextoEmBranco.props.isbn).toBeNull();

    expect(Isbn.de("0-306-40615-2").valor).toBe("0306406152");
    expect(Isbn.de("0-8044-2957-x").valor).toBe("080442957X");
    expect(ehIsbn10Valido("0306406152")).toBe(true);
    expect(ehIsbn10Valido("10306406152")).toBe(false);
    expect(ehIsbn10Valido("03064061529")).toBe(false);
    expect(ehIsbn13Valido("9780321125217")).toBe(true);
    expect(ehIsbn13Valido("09780321125217")).toBe(false);
    expect(ehIsbn13Valido("97803211252170")).toBe(false);
  });

  test("[1.2] rejeita ISBN inválido, limites de título/assunto/autores e expõe field errors em português", () => {
    const captureProblem = (fn: () => unknown): ProblemError => {
      try {
        fn();
      } catch (err) {
        expect(err).toBeInstanceOf(ProblemError);
        return err as ProblemError;
      }
      throw new Error("Esperava ProblemError");
    };

    const isbn13Invalido = captureProblem(() => Isbn.de("978-0-321-12521-0"));
    expect(isbn13Invalido.detail).toBe("ISBN-13 inválido.");
    expect(isbn13Invalido.errors).toEqual([{ field: "isbn", message: "dígito verificador do ISBN-13 é inválido" }]);

    const isbn10Invalido = captureProblem(() => Isbn.de("0306406159"));
    expect(isbn10Invalido.detail).toBe("ISBN-10 inválido.");
    expect(isbn10Invalido.errors).toEqual([{ field: "isbn", message: "dígito verificador do ISBN-10 é inválido" }]);

    const tamanhoInvalido = captureProblem(() => Isbn.de("12345"));
    expect(tamanhoInvalido.detail).toBe("ISBN inválido.");
    expect(tamanhoInvalido.errors).toEqual([{ field: "isbn", message: "ISBN deve ter 10 ou 13 dígitos" }]);

    expect(() => Isbn.de("abcdefghij")).toThrowError(ProblemError);
    expect(() => Isbn.de("978032112521A")).toThrowError(ProblemError);

    expect(
      Obra.catalogar({ titulo: "A".repeat(200), autores: ["Autor"], assunto: "S".repeat(120) }).props.assunto,
    ).toHaveLength(120);

    const tituloLongoDemais = captureProblem(() =>
      Obra.catalogar({ titulo: "A".repeat(201), autores: ["Autor"], assunto: "Computação" }),
    );
    expect(tituloLongoDemais.detail).toBe("título excede o limite.");
    expect(tituloLongoDemais.errors).toEqual([{ field: "titulo", message: "título deve ter no máximo 200 caracteres" }]);

    const tituloVazio = captureProblem(() =>
      Obra.catalogar({ titulo: "   ", autores: ["Autor"], assunto: "Computação" }),
    );
    expect(tituloVazio.detail).toBe("título inválido.");
    expect(tituloVazio.errors).toEqual([{ field: "titulo", message: "título não pode ficar vazio" }]);

    const assuntoVazio = captureProblem(() =>
      Obra.catalogar({ titulo: "Livro", autores: ["Autor"], assunto: "   " }),
    );
    expect(assuntoVazio.detail).toBe("assunto inválido.");
    expect(assuntoVazio.errors).toEqual([{ field: "assunto", message: "assunto não pode ficar vazio" }]);

    const assuntoLongoDemais = captureProblem(() =>
      Obra.catalogar({ titulo: "Livro", autores: ["Autor"], assunto: "S".repeat(121) }),
    );
    expect(assuntoLongoDemais.detail).toBe("assunto excede o limite.");
    expect(assuntoLongoDemais.errors).toEqual([{ field: "assunto", message: "assunto deve ter no máximo 120 caracteres" }]);

    // Limite exato de 20 autores vs 21 autores
    const vinteAutores = Array.from({ length: 20 }, (_, i) => `Autor ${i + 1}`);
    expect(Obra.catalogar({ titulo: "Coletânea", autores: vinteAutores, assunto: "Geral" }).props.autores).toHaveLength(20);

    const autoresVazios = captureProblem(() => Obra.catalogar({ titulo: "Livro", autores: [], assunto: "Computação" }));
    expect(autoresVazios.detail).toBe("Lista de autores inválida.");
    expect(autoresVazios.errors).toEqual([{ field: "autores", message: "informe entre 1 e 20 autores" }]);

    const vinteEUmAutores = Array.from({ length: 21 }, (_, i) => `Autor ${i + 1}`);
    expect(() => Obra.catalogar({ titulo: "Livro", autores: vinteEUmAutores, assunto: "Computação" })).toThrowError(
      ProblemError,
    );

    const segundoAutorEmBranco = captureProblem(() =>
      Obra.catalogar({ titulo: "Livro", autores: ["Ok", "  "], assunto: "Computação" }),
    );
    expect(segundoAutorEmBranco.errors).toEqual([{ field: "autores.1", message: "autor não pode ficar vazio" }]);
  });

  test("[1.5] edita todos os campos (incluindo assunto e isbn null/string), detecta no-op e registra diff completo", () => {
    const obra = Obra.catalogar({
      titulo: "Código Limpo",
      autores: ["Robert Martin"],
      assunto: "Engenharia",
      isbn: "9780132350884",
    });

    const noop = obra.editar(
      { titulo: "  Código Limpo  ", autores: ["Robert Martin"], assunto: "Engenharia", isbn: "9780132350884" },
      1,
    );
    expect(noop.mudou).toBe(false);
    expect(noop.mudancas).toEqual({});
    expect(noop.obra.props.versao).toBe(1);

    // Mesma quantidade de autores com elemento alterado também detecta diff
    const editadaComMesmoTamanho = obra.editar({ autores: ["Uncle Bob"] }, 1);
    expect(editadaComMesmoTamanho.mudou).toBe(true);
    expect(editadaComMesmoTamanho.mudancas).toEqual({
      autores: { antes: ["Robert Martin"], depois: ["Uncle Bob"] },
    });

    const editada = obra.editar(
      {
        titulo: "Código Limpo (2a ed.)",
        autores: ["Robert C. Martin", "Ana"],
        assunto: "Engenharia de Software",
        isbn: null,
      },
      1,
      "2026-11-10T15:00:00.000Z",
    );
    expect(editada.mudou).toBe(true);
    expect(editada.obra.props.versao).toBe(2);
    expect(editada.obra.props.assunto).toBe("Engenharia de Software");
    expect(editada.obra.props.isbn).toBeNull();
    expect(editada.obra.props.atualizadoEm).toBe("2026-11-10T15:00:00.000Z");
    expect(editada.mudancas).toEqual({
      titulo: { antes: "Código Limpo", depois: "Código Limpo (2a ed.)" },
      autores: { antes: ["Robert Martin"], depois: ["Robert C. Martin", "Ana"] },
      assunto: { antes: "Engenharia", depois: "Engenharia de Software" },
      isbn: { antes: "9780132350884", depois: null },
    });

    // Recoloca ISBN e limpa via string vazia
    const comIsbn = editada.obra.editar({ isbn: "0-306-40615-2" }, 2);
    expect(comIsbn.obra.props.isbn?.ehIgualA(Isbn.de("0-306-40615-2"))).toBe(true);
    const semIsbnDeNovo = comIsbn.obra.editar({ isbn: "   " }, 3);
    expect(semIsbnDeNovo.obra.props.isbn).toBeNull();

    expect(() => editada.obra.editar({ assunto: "Novo" }, 1)).toThrowError(ProblemError);
    try {
      editada.obra.editar({ assunto: "Novo" }, 1);
    } catch (err) {
      expect((err as ProblemError).code).toBe("version-conflict");
      expect((err as ProblemError).detail).toBe(
        "Esta obra foi alterada por outra pessoa; recarregue para continuar.",
      );
      expect((err as ProblemError).currentVersion).toBe(2);
    }
  });
});

describe("Objetos de valor do Acervo (sem identidade, iguais pelo valor, nascem válidos)", () => {
  test("Isbn compara pelo valor já limpo: com ou sem hífen, é o mesmo ISBN", () => {
    expect(Isbn.de("978-0-321-12521-7").ehIgualA(Isbn.de(" 9780321125217 "))).toBe(true);
    expect(Isbn.de("0-306-40615-2").ehIgualA(Isbn.de("9780321125217"))).toBe(false);
  });

  test("TituloDaObra nasce sem espaços nas pontas, recusa vazio e longo e compara pelo valor", () => {
    expect(TituloDaObra.de("  Domain-Driven Design  ").valor).toBe("Domain-Driven Design");
    expect(TituloDaObra.de(" DDD ").ehIgualA(TituloDaObra.de("DDD"))).toBe(true);
    expect(TituloDaObra.de("DDD").ehIgualA(TituloDaObra.de("ddd"))).toBe(false);
    expect(TituloDaObra.de("A".repeat(200)).valor).toHaveLength(200);
    expect(() => TituloDaObra.de("   ")).toThrowError(/título inválido/);
    expect(() => TituloDaObra.de("A".repeat(201))).toThrowError(/título excede o limite/);
  });
});
