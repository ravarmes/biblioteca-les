-- Schema aquisicao: pedidos de compra, itens e recebimentos de exemplares (spec 006, ADR-0016, ADR-0017, ADR-0031).
-- `obra_id` guarda somente o identificador UUID da obra, sem FK para `acervo.obras` (ADR-0016); o mesmo vale para
-- o código de barras, que só vira exemplar na Circulação, depois do COMMIT, pelo evento `ExemplaresRecebidos` v1.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_aquisicao') THEN
    CREATE ROLE mod_aquisicao NOLOGIN;
  END IF;
END
$$;

GRANT mod_aquisicao TO app;

CREATE SCHEMA IF NOT EXISTS aquisicao;

GRANT USAGE ON SCHEMA aquisicao TO mod_aquisicao;
GRANT USAGE ON SCHEMA auditoria TO mod_aquisicao;

CREATE TABLE aquisicao.pedidos (
  id              uuid        PRIMARY KEY,
  nome_fornecedor text        NOT NULL,
  situacao        text        NOT NULL CHECK (situacao IN ('aberto', 'enviado', 'recebido-em-parte', 'recebido', 'cancelado', 'encerrado')),
  versao          integer     NOT NULL DEFAULT 1 CHECK (versao >= 1),
  criado_em       timestamptz NOT NULL DEFAULT now(),
  enviado_em      timestamptz,
  cancelado_em    timestamptz,
  encerrado_em    timestamptz,
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pedidos_nome_fornecedor_tamanho CHECK (char_length(nome_fornecedor) BETWEEN 1 AND 200)
);

-- Listagem por estado, do mais novo para o mais antigo (UUIDv7 ordena no tempo).
CREATE INDEX pedidos_situacao_idx ON aquisicao.pedidos (situacao, id DESC);

CREATE TABLE aquisicao.itens_do_pedido (
  id                      uuid    PRIMARY KEY,
  pedido_id               uuid    NOT NULL REFERENCES aquisicao.pedidos(id),
  obra_id                 uuid    NOT NULL,
  quantidade              integer NOT NULL CHECK (quantidade >= 1),
  preco_unitario_centavos integer NOT NULL CHECK (preco_unitario_centavos >= 1),
  quantidade_recebida     integer NOT NULL DEFAULT 0,
  -- Segunda barreira da invariante "nunca recebe mais do que encomendou" (a primeira é o agregado Pedido).
  CONSTRAINT itens_do_pedido_recebida_ate_quantidade CHECK (quantidade_recebida BETWEEN 0 AND quantidade)
);

CREATE INDEX itens_do_pedido_pedido_idx ON aquisicao.itens_do_pedido (pedido_id);

-- Cada leva de exemplares confirmada é um Recebimento; as tabelas de recebimento só recebem acréscimos.
CREATE TABLE aquisicao.recebimentos (
  id          uuid        PRIMARY KEY,
  pedido_id   uuid        NOT NULL REFERENCES aquisicao.pedidos(id),
  recebido_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recebimentos_pedido_idx ON aquisicao.recebimentos (pedido_id, id);

CREATE TABLE aquisicao.exemplares_recebidos (
  id                uuid PRIMARY KEY,
  recebimento_id    uuid NOT NULL REFERENCES aquisicao.recebimentos(id),
  item_do_pedido_id uuid NOT NULL REFERENCES aquisicao.itens_do_pedido(id),
  -- Código de barras único em todo o acervo físico (ADR-0006): o mesmo código não é recebido duas vezes.
  codigo_de_barras  text NOT NULL UNIQUE
);

CREATE INDEX exemplares_recebidos_recebimento_idx ON aquisicao.exemplares_recebidos (recebimento_id);

GRANT SELECT, INSERT, UPDATE ON aquisicao.pedidos TO mod_aquisicao;
GRANT SELECT, INSERT, UPDATE ON aquisicao.itens_do_pedido TO mod_aquisicao;
GRANT SELECT, INSERT ON aquisicao.recebimentos TO mod_aquisicao;
GRANT SELECT, INSERT ON aquisicao.exemplares_recebidos TO mod_aquisicao;
GRANT INSERT ON auditoria.eventos TO mod_aquisicao;
