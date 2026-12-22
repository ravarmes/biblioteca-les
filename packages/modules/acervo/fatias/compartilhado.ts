// Mapeador de DTO compartilhado pelas fatias do Acervo (fora de dominio/): entrega ao contrato o valor primitivo
// dos objetos de valor (TituloDaObra e Isbn).
import type { ObraDto } from "@biblioteca/contract";
import type { ObraProps } from "../dominio/obra.ts";

export function paraObraDto(obra: ObraProps): ObraDto {
  return {
    id: obra.id,
    titulo: obra.titulo.valor,
    autores: [...obra.autores],
    assunto: obra.assunto,
    isbn: obra.isbn?.valor ?? null,
    versao: obra.versao,
    criadoEm: obra.criadoEm,
    atualizadoEm: obra.atualizadoEm,
  };
}
