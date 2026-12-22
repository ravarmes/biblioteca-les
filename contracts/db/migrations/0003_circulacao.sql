-- Schema circulacao: cópia local de alunos, exemplares, empréstimos, multas e reservas (spec 003, ADR-0006, ADR-0017).
-- `obra_id` guarda somente o identificador UUID da obra sem FK para `acervo.obras` (ADR-0016).
CREATE TABLE circulacao.alunos (
  id            uuid        PRIMARY KEY,
  matricula     text        NOT NULL UNIQUE,
  nome          text        NOT NULL,
  email         text        NOT NULL,
  versao        integer     NOT NULL DEFAULT 1 CHECK (versao >= 1),
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE circulacao.exemplares (
  id               uuid        PRIMARY KEY,
  obra_id          uuid        NOT NULL,
  codigo_de_barras text        NOT NULL UNIQUE,
  situacao         text        NOT NULL CHECK (situacao IN ('disponivel', 'emprestado', 'reservado', 'baixado')),
  versao           integer     NOT NULL DEFAULT 1 CHECK (versao >= 1),
  criado_em        timestamptz NOT NULL DEFAULT now(),
  atualizado_em    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX exemplares_obra_situacao_idx ON circulacao.exemplares (obra_id, situacao);

CREATE TABLE circulacao.emprestimos (
  id                    uuid        PRIMARY KEY,
  exemplar_id           uuid        NOT NULL REFERENCES circulacao.exemplares(id),
  aluno_id              uuid        NOT NULL REFERENCES circulacao.alunos(id),
  obra_id               uuid        NOT NULL,
  data_emprestimo       text        NOT NULL,
  data_prevista         text        NOT NULL,
  data_devolucao        text,
  quantidade_renovacoes integer     NOT NULL DEFAULT 0 CHECK (quantidade_renovacoes >= 0),
  situacao              text        NOT NULL CHECK (situacao IN ('ativo', 'devolvido')),
  versao                integer     NOT NULL DEFAULT 1 CHECK (versao >= 1),
  criado_em             timestamptz NOT NULL DEFAULT now(),
  atualizado_em         timestamptz NOT NULL DEFAULT now()
);

-- No máximo um empréstimo ativo por exemplar físico (invariante de domínio garantida também no banco).
CREATE UNIQUE INDEX emprestimos_um_ativo_por_exemplar_idx
  ON circulacao.emprestimos (exemplar_id)
  WHERE situacao = 'ativo';

CREATE INDEX emprestimos_aluno_situacao_idx ON circulacao.emprestimos (aluno_id, situacao);
CREATE INDEX emprestimos_obra_situacao_idx ON circulacao.emprestimos (obra_id, situacao);

CREATE TABLE circulacao.multas (
  id                    uuid        PRIMARY KEY,
  aluno_id              uuid        NOT NULL REFERENCES circulacao.alunos(id),
  emprestimo_id         uuid        NOT NULL REFERENCES circulacao.emprestimos(id),
  dias_de_atraso        integer     NOT NULL CHECK (dias_de_atraso >= 1),
  valor_diario_centavos integer     NOT NULL CHECK (valor_diario_centavos >= 1),
  valor_centavos        integer     NOT NULL CHECK (valor_centavos >= 1),
  situacao              text        NOT NULL CHECK (situacao IN ('pendente', 'quitada')),
  criado_em             timestamptz NOT NULL DEFAULT now(),
  quitada_em            timestamptz,
  versao                integer     NOT NULL DEFAULT 1 CHECK (versao >= 1)
);

CREATE INDEX multas_aluno_situacao_idx ON circulacao.multas (aluno_id, situacao);

CREATE TABLE circulacao.reservas (
  id                    uuid        PRIMARY KEY,
  obra_id               uuid        NOT NULL,
  aluno_id              uuid        NOT NULL REFERENCES circulacao.alunos(id),
  exemplar_atribuido_id uuid        REFERENCES circulacao.exemplares(id),
  situacao              text        NOT NULL CHECK (situacao IN ('aguardando', 'pronta', 'concluida', 'expirada', 'cancelada')),
  criado_em             timestamptz NOT NULL DEFAULT now(),
  expira_em             timestamptz,
  versao                integer     NOT NULL DEFAULT 1 CHECK (versao >= 1)
);

-- Um aluno não pode ter duas reservas ativas (`aguardando` ou `pronta`) simultâneas para a mesma obra.
CREATE UNIQUE INDEX reservas_uma_ativa_por_aluno_e_obra_idx
  ON circulacao.reservas (aluno_id, obra_id)
  WHERE situacao IN ('aguardando', 'pronta');

-- Fila FIFO por obra (ordem por criado_em, id).
CREATE INDEX reservas_fila_da_obra_idx ON circulacao.reservas (obra_id, situacao, criado_em, id);

GRANT SELECT, INSERT, UPDATE ON circulacao.alunos TO mod_circulacao;
GRANT SELECT, INSERT, UPDATE ON circulacao.exemplares TO mod_circulacao;
GRANT SELECT, INSERT, UPDATE ON circulacao.emprestimos TO mod_circulacao;
GRANT SELECT, INSERT, UPDATE ON circulacao.multas TO mod_circulacao;
GRANT SELECT, INSERT, UPDATE ON circulacao.reservas TO mod_circulacao;
