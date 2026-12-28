# ADR-0007: Valor diário da multa em tabela configurável e auditada

- **Status**: Aceita — o lugar da tabela mudou na [ADR-0035](0035-valor-da-multa-na-circulacao.md): ela é da Circulação
- **Data**: 2026-11-10
- **Contexto**: Fundação da Biblioteca e RN-04.

## Contexto e problema

Deixar a multa diária (R$ 1,00 por dia de atraso) fixada como constante no código obrigaria um novo deploy toda vez que a universidade reajustar a tarifa anual. Ao mesmo tempo, alterações sem registro abririam brecha para fraudes ou divergências financeiras.

## Decisão

Manter o valor diário da multa em uma **tabela configurável** no banco (`configuracao.tabelas_de_multa`, valor inicial **100 centavos = R$ 1,00 / dia**), gerida por fatia própria (`atualizarTabelaDeMulta`) com controle otimista (`versao`) e **registro obrigatório na auditoria** (`auditoria.eventos` com ator, data, valor anterior e valor novo).

Na apuração de devoluções, a Circulação consulta o valor vigente via fachada de `configuracao` (`TabelaDeMultaFacade.valorDiarioAtualCentavos()`) e grava o valor congelado no registro da multa (`Multa`) criada no momento da devolução, garantindo que reajustes futuros não alterem multas passadas.

## Consequências

- Positivas: flexibilidade administrativa sem deploy e rastreabilidade completa de quem alterou a tarifa, quando e de quanto para quanto.
- Negativas: requer leitura transacional da configuração durante o preparo (`prepare`) de `devolverExemplar` para evitar chamadas aninhadas entre schemas diferentes.
