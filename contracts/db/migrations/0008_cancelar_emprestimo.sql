-- Cancelar empréstimo registrado por engano (spec 003 História 6, ADR-0034).
-- O empréstimo não é apagado: ganha a situação `cancelado`, e o cancelamento guarda quem, quando e por quê.
ALTER TABLE circulacao.emprestimos DROP CONSTRAINT emprestimos_situacao_check;
ALTER TABLE circulacao.emprestimos
  ADD CONSTRAINT emprestimos_situacao_check CHECK (situacao IN ('ativo', 'devolvido', 'cancelado'));

CREATE TABLE circulacao.cancelamentos_de_emprestimo (
  -- A chave é o próprio empréstimo: cada um é cancelado no máximo uma vez.
  emprestimo_id uuid        PRIMARY KEY REFERENCES circulacao.emprestimos(id),
  motivo        text        NOT NULL CHECK (char_length(motivo) BETWEEN 1 AND 200),
  -- Id da conta de quem cancelou, sem FK para `auth.accounts` (ADR-0016).
  cancelado_por uuid        NOT NULL,
  cancelado_em  timestamptz NOT NULL
);

-- Só acréscimo: o módulo lê e insere, e não altera nem apaga um cancelamento já gravado.
GRANT SELECT, INSERT ON circulacao.cancelamentos_de_emprestimo TO mod_circulacao;
