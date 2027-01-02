# Estratégia e Divisão das Especificações (`specs/`)

Este diretório segue o fluxo **Spec-Driven Development (SDD)** do projeto ([ADR-0019](../docs/adr/0019-organizacao-das-specs-por-capacidade-e-historias.md)): **toda funcionalidade nasce como especificação verificável antes do plano, das tarefas, dos testes e do código**.

---

## Por que organizamos assim (padrão de mercado)

Em projetos modernos guiados por especificação, existem três abordagens possíveis:

| Abordagem | Problema quando usada sozinha | Nossa escolha |
|---|---|---|
| 1 spec monolítica para o sistema inteiro | Mistura contextos distintos, impede entregas incrementais e vira especificação em cascata | Rejeitada |
| 1 pasta `specs/` por micro-caso de uso isolado | Fragmenta agregados compartilhados (ex.: `inserirEmprestimo`, `inserirDevolucao` e `inserirReserva` atuam sobre o mesmo `Exemplar` e `Aluno`), multiplica planos redundantes e dificulta testar fluxos encadeados | Rejeitada no nível de pasta |
| **1 spec por capacidade coesa + 1 história por caso de uso + 1 fatia/teste por critério** | **Equilíbrio ideal do mercado**: cada `spec.md` fecha um ciclo de entrega e fronteira de módulo; cada `História N` isola 1 caso de uso com fluxo Cockpit + critérios `[n.n]`; cada critério gera 1 teste independente e cada história vira 1 ou mais fatias verticais (`fatias/<use-case>/`) | **Adotada** |

---

## Mapa das especificações

| Pasta | Módulo / Escopo | Histórias (Casos de uso) | Estado |
|---|---|---|---|
| [`001-esqueleto-e-autenticacao/`](001-esqueleto-e-autenticacao/spec.md) | Núcleo + Autenticação (`health`, `/api/v1/auth/*`) | H1 Saúde do serviço · H2 Sessão universitária (`bibliotecaria`/`aluno`) e `/api/v1/auth/me` | Implementada |
| [`002-acervo-e-catalogo/`](002-acervo-e-catalogo/spec.md) | `acervo` (Acervo) | H1 Inserir e alterar obra · H2 Buscar e visualizar obras em ≤ 1 s + `AcervoFacade` | Implementada |
| [`003-circulacao-emprestimos-reservas-multas/`](003-circulacao-emprestimos-reservas-multas/spec.md) | `circulacao` (Circulação — Core) | H1 Inserir empréstimo (`inserirEmprestimo`) · H2 Inserir devolução (`inserirDevolucao`) · H3 Inserir, retirar e expirar reserva (`inserirReserva`, `retirarExemplarReservado`, `expirarReserva`) · H4 Renovar (`renovarEmprestimo`) · H5 Inserir e excluir exemplar (`inserirExemplar`, `excluirExemplar`), quitar multa (`quitarMulta`) e visualizar aluno · H6 Excluir empréstimo registrado por engano (`excluirEmprestimo`) · H7 Visualizar e ajustar o valor diário da multa (`atualizarTabelaDeMulta`) · H8 Cancelar reserva (`cancelarReserva`) · H9 Relatório de reservas por aluno · H10 Relatório de obras mais emprestadas | Implementada |
| [`004-avisos-e-eventos/`](004-avisos-e-eventos/spec.md) | `avisos` (Avisos) | H1 Processar `ExemplarDevolvido` v1 e despachar e-mail idempotente · H2 Visualizar avisos | Implementada |
| [`006-aquisicao-de-exemplares/`](006-aquisicao-de-exemplares/spec.md) | `aquisicao` (Aquisição) + `circulacao` e `avisos` | H1 Inserir pedido de compra · H2 Enviar ao fornecedor · H3 Receber exemplares pelo código de barras · H4 Inserir na Circulação e atender a fila (`ExemplaresRecebidos` v1) · H5 Avisar o aluno (`ExemplarNovoReservado` v1) · H6 Cancelar antes do primeiro recebimento · H7 Visualizar pedidos e tela da bibliotecária · H8 Encerrar pedido recebido em parte · H9 Inserir exemplar à mão também atende a fila · H10 Relatório de compras por fornecedor | Implementada |
| [`007-auditoria/`](007-auditoria/spec.md) | `auditoria` | H1 Consultar trilha de auditoria (`auditoria.eventos`) | Implementada |

Não há pasta `005`. Ela era de um módulo Configuração, que só guardava o valor diário da multa; o valor é da Circulação, e a história foi para a spec 003 ([ADR-0035](../docs/adr/0035-valor-da-multa-na-circulacao.md)). As outras pastas ficaram com o número que tinham, porque o código e os testes o citam.

---

## Regra de rastreabilidade obrigatória

```text
spec.md (Critério [n.n] Dado/Quando/Então)
  ├── plan.md (decisão técnica, contratos, fronteiras e testes planejados)
  ├── tasks.md (T001..T00N em ordem: contrato → testes → domínio → fatia → UI → portões)
  └── Código & Testes
        ├── dominio/<entidade>.test.ts     ← invariantes puras citando [n.n]
        ├── fatias/<caso-de-uso>/*.test.ts ← comportamento da fatia citando [n.n]
        └── tests E2E / API / React        ← cenário completo citando [n.n]
```
