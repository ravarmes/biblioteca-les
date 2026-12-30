-- O banco passa a dizer o mesmo que o diagrama de classes sobre as referências entre as tabelas (ADR-0037).

-- O empréstimo guarda só o exemplar, e a obra é a do exemplar (RN-03).
-- `obra_id` repetia `exemplares.obra_id`, que nunca muda depois do cadastro: tirar a cópia não perde dado nenhum.
DROP INDEX circulacao.emprestimos_obra_situacao_idx;
ALTER TABLE circulacao.emprestimos DROP COLUMN obra_id;

-- Um empréstimo gera no máximo uma multa, na devolução com atraso (0..1 no diagrama).
ALTER TABLE circulacao.multas ADD CONSTRAINT multas_uma_por_emprestimo UNIQUE (emprestimo_id);
