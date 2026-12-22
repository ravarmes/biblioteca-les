-- Schema acervo: obras bibliográficas (spec 002, ADR-0005, ADR-0017).
CREATE TABLE acervo.obras (
  id            uuid        PRIMARY KEY,
  titulo        text        NOT NULL,
  autores       jsonb       NOT NULL,
  assunto       text        NOT NULL,
  isbn          text        UNIQUE,
  versao        integer     NOT NULL DEFAULT 1 CHECK (versao >= 1),
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Índices para busca local rápida sem serviço externo (ADR-0005, RNF-01).
CREATE INDEX obras_titulo_lower_idx ON acervo.obras (lower(titulo));
CREATE INDEX obras_assunto_lower_idx ON acervo.obras (lower(assunto));
CREATE INDEX obras_busca_tsv_idx ON acervo.obras
  USING gin (to_tsvector('portuguese', titulo || ' ' || assunto || ' ' || coalesce(isbn, '')));

GRANT SELECT, INSERT, UPDATE ON acervo.obras TO mod_acervo;
