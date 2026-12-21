-- Schema acquisitions: pedidos de compra, itens e recebimentos de exemplares (spec 006, ADR-0016, ADR-0017, ADR-0031).
-- `work_id` guarda somente o identificador UUID da obra, sem FK para `catalog.works` (ADR-0016); o mesmo vale para
-- o código de barras, que só vira exemplar na Circulação, depois do COMMIT, pelo evento `CopiesReceived` v1.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mod_acquisitions') THEN
    CREATE ROLE mod_acquisitions NOLOGIN;
  END IF;
END
$$;

GRANT mod_acquisitions TO app;

CREATE SCHEMA IF NOT EXISTS acquisitions;

GRANT USAGE ON SCHEMA acquisitions TO mod_acquisitions;
GRANT USAGE ON SCHEMA audit TO mod_acquisitions;

CREATE TABLE acquisitions.purchase_orders (
  id            uuid        PRIMARY KEY,
  supplier_name text        NOT NULL,
  status        text        NOT NULL CHECK (status IN ('open', 'sent', 'partially-received', 'received', 'cancelled', 'closed')),
  version       integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at    timestamptz NOT NULL DEFAULT now(),
  sent_at       timestamptz,
  cancelled_at  timestamptz,
  closed_at     timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_orders_supplier_name_length CHECK (char_length(supplier_name) BETWEEN 1 AND 200)
);

-- Listagem por estado, do mais novo para o mais antigo (UUIDv7 ordena no tempo).
CREATE INDEX purchase_orders_status_idx ON acquisitions.purchase_orders (status, id DESC);

CREATE TABLE acquisitions.purchase_items (
  id                uuid    PRIMARY KEY,
  purchase_order_id uuid    NOT NULL REFERENCES acquisitions.purchase_orders(id),
  work_id           uuid    NOT NULL,
  quantity          integer NOT NULL CHECK (quantity >= 1),
  unit_price_cents  integer NOT NULL CHECK (unit_price_cents >= 1),
  received_quantity integer NOT NULL DEFAULT 0,
  -- Segunda barreira da invariante "nunca recebe mais do que encomendou" (a primeira é o agregado PurchaseOrder).
  CONSTRAINT purchase_items_received_within_quantity CHECK (received_quantity BETWEEN 0 AND quantity)
);

CREATE INDEX purchase_items_order_idx ON acquisitions.purchase_items (purchase_order_id);

-- Cada confirmação de recebimento é um Receipt; as tabelas de recebimento só recebem acréscimos.
CREATE TABLE acquisitions.receipts (
  id                uuid        PRIMARY KEY,
  purchase_order_id uuid        NOT NULL REFERENCES acquisitions.purchase_orders(id),
  received_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX receipts_order_idx ON acquisitions.receipts (purchase_order_id, id);

CREATE TABLE acquisitions.received_copies (
  id               uuid PRIMARY KEY,
  receipt_id       uuid NOT NULL REFERENCES acquisitions.receipts(id),
  purchase_item_id uuid NOT NULL REFERENCES acquisitions.purchase_items(id),
  -- Código de barras único em todo o acervo físico (ADR-0006): o mesmo código não é recebido duas vezes.
  barcode          text NOT NULL UNIQUE
);

CREATE INDEX received_copies_receipt_idx ON acquisitions.received_copies (receipt_id);

GRANT SELECT, INSERT, UPDATE ON acquisitions.purchase_orders TO mod_acquisitions;
GRANT SELECT, INSERT, UPDATE ON acquisitions.purchase_items TO mod_acquisitions;
GRANT SELECT, INSERT ON acquisitions.receipts TO mod_acquisitions;
GRANT SELECT, INSERT ON acquisitions.received_copies TO mod_acquisitions;
GRANT INSERT ON audit.events TO mod_acquisitions;
