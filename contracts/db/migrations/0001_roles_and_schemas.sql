-- Roles de módulo, role de aplicação NOINHERIT e schemas isolados (ADR-0016, ADR-0017).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
    CREATE ROLE app NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_auth') THEN
    CREATE ROLE mod_auth NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_acervo') THEN
    CREATE ROLE mod_acervo NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_circulacao') THEN
    CREATE ROLE mod_circulacao NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_avisos') THEN
    CREATE ROLE mod_avisos NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_configuracao') THEN
    CREATE ROLE mod_configuracao NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'auditoria_reader') THEN
    CREATE ROLE auditoria_reader NOLOGIN;
  END IF;
END
$$;

GRANT mod_auth, mod_acervo, mod_circulacao, mod_avisos, mod_configuracao, auditoria_reader TO app;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS acervo;
CREATE SCHEMA IF NOT EXISTS circulacao;
CREATE SCHEMA IF NOT EXISTS avisos;
CREATE SCHEMA IF NOT EXISTS configuracao;
CREATE SCHEMA IF NOT EXISTS auditoria;

GRANT USAGE ON SCHEMA auth TO mod_auth;
GRANT USAGE ON SCHEMA acervo TO mod_acervo;
GRANT USAGE ON SCHEMA circulacao TO mod_circulacao;
GRANT USAGE ON SCHEMA avisos TO mod_avisos;
GRANT USAGE ON SCHEMA configuracao TO mod_configuracao;
GRANT USAGE ON SCHEMA auditoria TO mod_auth, mod_acervo, mod_circulacao, mod_avisos, mod_configuracao, auditoria_reader;

-- Tabelas mínimas do login da universidade (spec 001, ADR-0011).
CREATE TABLE auth.accounts (
  id              uuid        PRIMARY KEY,
  email           text        NOT NULL UNIQUE,
  display_name    text        NOT NULL,
  role            text        NOT NULL CHECK (role IN ('bibliotecaria', 'aluno')),
  matricula_aluno text        UNIQUE,
  active          boolean     NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth.sessions (
  id              text        PRIMARY KEY,
  user_id         uuid        NOT NULL REFERENCES auth.accounts(id),
  csrf_token      text        NOT NULL,
  role            text        NOT NULL CHECK (role IN ('bibliotecaria', 'aluno')),
  display_name    text        NOT NULL,
  email           text        NOT NULL,
  matricula_aluno text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL
);

CREATE INDEX sessions_user_idx ON auth.sessions (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON auth.accounts TO mod_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth.sessions TO mod_auth;
