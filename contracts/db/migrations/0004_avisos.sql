-- Schema avisos: registros de envio de aviso por e-mail idempotente (spec 004, ADR-0008, ADR-0024).
CREATE TABLE avisos.envios (
  id                    uuid        PRIMARY KEY,
  evento_id             uuid        NOT NULL,
  reserva_id            uuid        NOT NULL,
  obra_id               uuid        NOT NULL,
  titulo_obra           text        NOT NULL,
  aluno_id              uuid        NOT NULL,
  matricula_aluno       text        NOT NULL,
  email_destinatario    text        NOT NULL,
  chave_de_idempotencia text        NOT NULL UNIQUE,
  assunto               text        NOT NULL,
  corpo                 text        NOT NULL,
  situacao              text        NOT NULL CHECK (situacao IN ('enviado', 'ignorado')),
  criado_em             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX envios_matricula_aluno_id_idx ON avisos.envios (matricula_aluno, id DESC);

GRANT SELECT, INSERT ON avisos.envios TO mod_avisos;
