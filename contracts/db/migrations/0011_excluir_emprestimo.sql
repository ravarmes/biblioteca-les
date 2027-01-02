-- Empréstimo registrado por engano passa a se chamar excluído, e não cancelado (spec 003 História 6, ADR-0038).
-- Só os nomes mudam: nenhum registro é apagado, e cada exclusão continua com quem, quando e por quê.
ALTER TABLE circulacao.emprestimos DROP CONSTRAINT emprestimos_situacao_check;
UPDATE circulacao.emprestimos SET situacao = 'excluido' WHERE situacao = 'cancelado';
ALTER TABLE circulacao.emprestimos
  ADD CONSTRAINT emprestimos_situacao_check CHECK (situacao IN ('ativo', 'devolvido', 'excluido'));

-- A role do módulo continua só com SELECT e INSERT: o privilégio acompanha a tabela.
ALTER TABLE circulacao.cancelamentos_de_emprestimo RENAME TO exclusoes_de_emprestimo;
ALTER TABLE circulacao.exclusoes_de_emprestimo RENAME COLUMN cancelado_por TO excluido_por;
ALTER TABLE circulacao.exclusoes_de_emprestimo RENAME COLUMN cancelado_em TO excluido_em;
ALTER TABLE circulacao.exclusoes_de_emprestimo RENAME CONSTRAINT cancelamentos_de_emprestimo_pkey TO exclusoes_de_emprestimo_pkey;
ALTER TABLE circulacao.exclusoes_de_emprestimo
  RENAME CONSTRAINT cancelamentos_de_emprestimo_emprestimo_id_fkey TO exclusoes_de_emprestimo_emprestimo_id_fkey;
ALTER TABLE circulacao.exclusoes_de_emprestimo
  RENAME CONSTRAINT cancelamentos_de_emprestimo_motivo_check TO exclusoes_de_emprestimo_motivo_check;
