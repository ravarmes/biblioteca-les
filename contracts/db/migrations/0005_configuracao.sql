-- Schema configuracao: valor diário da multa configurável em tabela (spec 005, ADR-0007).
CREATE TABLE configuracao.tabelas_de_multa (
  id                    text        PRIMARY KEY,
  valor_diario_centavos integer     NOT NULL CHECK (valor_diario_centavos >= 1),
  versao                integer     NOT NULL DEFAULT 1 CHECK (versao >= 1),
  atualizado_em         timestamptz NOT NULL DEFAULT now()
);

INSERT INTO configuracao.tabelas_de_multa (id, valor_diario_centavos, versao)
VALUES ('padrao', 100, 1)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON configuracao.tabelas_de_multa TO mod_configuracao;
