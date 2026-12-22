-- Schema auditoria: trilha append-only (ADR-0012, ADR-0013, ADR-0016).
CREATE TABLE auditoria.eventos (
  id           uuid        PRIMARY KEY,
  ocorrido_em  timestamptz NOT NULL DEFAULT now(),
  request_id   text        NOT NULL,
  ator_id      uuid,
  perfil_ator  text,
  acao         text        NOT NULL,
  tipo_recurso text        NOT NULL,
  recurso_id   text,
  resultado    text        NOT NULL CHECK (resultado IN ('sucesso', 'negado', 'erro')),
  motivo       text,
  alteracoes   jsonb,
  trace_id     text
);

CREATE INDEX eventos_id_desc_idx ON auditoria.eventos (id DESC);
CREATE INDEX eventos_acao_idx ON auditoria.eventos (acao, id DESC);
CREATE INDEX eventos_recurso_idx ON auditoria.eventos (tipo_recurso, recurso_id, id DESC);

-- Módulos só inserem; apenas auditoria_reader lê (e ninguém altera ou apaga pela aplicação).
GRANT INSERT ON auditoria.eventos TO mod_auth, mod_acervo, mod_circulacao, mod_avisos, mod_configuracao;
GRANT SELECT ON auditoria.eventos TO auditoria_reader;
