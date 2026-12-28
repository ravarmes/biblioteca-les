-- O valor diário da multa passa para a Circulação, o contexto que cobra a multa (spec 003 História 7, ADR-0035).
-- A tabela muda de schema com a linha que tem: o valor vigente e a versão continuam os mesmos.
ALTER TABLE configuracao.tabelas_de_multa SET SCHEMA circulacao;
REVOKE ALL ON circulacao.tabelas_de_multa FROM mod_configuracao;
GRANT SELECT, UPDATE ON circulacao.tabelas_de_multa TO mod_circulacao;

-- O módulo Configuração deixa de existir: o schema dele sai, e a role perde o acesso que tinha à auditoria.
DROP SCHEMA configuracao;
REVOKE INSERT ON auditoria.eventos FROM mod_configuracao;
REVOKE USAGE ON SCHEMA auditoria FROM mod_configuracao;
-- A role `mod_configuracao` fica, sem privilégio nenhum neste banco. Ela é do servidor, e não do banco: outro banco
-- do mesmo servidor, ainda sem esta migration, precisa dela.
