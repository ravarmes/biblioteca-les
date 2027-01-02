# Registros de Decisão Arquitetural (ADRs)

Conjunto de decisões do projeto **Biblioteca Universitária** em formato MADR.

- **ADRs `0001`–`0008`**: decisões de fundação da biblioteca — incluindo o histórico da substituição de SMS por e-mail (`0004` → `0008`).
- **ADRs `0009`–`0030`**: decisões arquiteturais e de processo do projeto, sobre a stack única **Node.js + TypeScript (Hono)** e **React**.
- **ADRs `0031`–`0032`**: decisões do módulo de Aquisição ([spec 006](../../specs/006-aquisicao-de-exemplares/spec.md)), aceitas junto com a spec, já implementadas.
- **ADR `0033`**: idioma dos nomes no código; substitui a `0030`.
- **ADR `0034`**: cancelar o empréstimo registrado por engano.
- **ADR `0035`**: o valor diário da multa é da Circulação; altera a `0007` e a `0017`.
- **ADR `0036`**: relatórios como fatias de leitura.
- **ADR `0037`**: como uma classe referencia outra, no diagrama e no banco; o empréstimo não guarda a obra.
- **ADR `0038`**: nomes dos casos de uso (incluir, alterar, excluir e visualizar); muda os nomes da `0034`.

## Índice consolidado

### Bloco 1 — Decisões de Fundação da Biblioteca

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0001](0001-registrar-decisoes.md) | Registrar decisões arquiteturais em Markdown no repositório | Aceita | Governança / `docs/adr/` |
| [0002](0002-login-da-universidade.md) | Autenticação integrada ao login da universidade (OIDC + sessão local) | Aceita | Autenticação / `core` |
| [0003](0003-banco-postgresql.md) | Banco relacional PostgreSQL 18 único com fronteira lógica | Aceita | Dados / Infra |
| [0004](0004-aviso-por-sms.md) | Envio inicial de avisos de reserva por SMS | **Substituída pela [ADR-0008](0008-aviso-por-email.md)** | `avisos` |
| [0005](0005-busca-no-proprio-banco.md) | Busca textual no próprio banco PostgreSQL do Acervo (RNF ≤ 1 s) | Aceita | `acervo` |
| [0006](0006-codigo-de-barras.md) | Identificação física de exemplares por código de barras único | Aceita | `circulacao` |
| [0007](0007-multa-em-tabela.md) | Valor diário da multa em tabela configurável e auditada | Aceita (o lugar da tabela mudou na [ADR-0035](0035-valor-da-multa-na-circulacao.md)) | `circulacao`, `auditoria` |
| [0008](0008-aviso-por-email.md) | Avisos de exemplar reservado disponíveis por e-mail (idempotente) | Aceita (substitui [ADR-0004](0004-aviso-por-sms.md)) | `avisos` |

### Bloco 2 — Arquitetura Modular, Banco, API e Frontend (Padrões do Projeto)

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0009](0009-monolito-modular-com-extracao-provada.md) | Monólito modular com `MODULES=*` e fachadas substituíveis | Aceita | Todo o backend |
| [0010](0010-papeis-e-permissoes.md) | Modelo de papéis (`bibliotecaria`, `aluno`) e política centralizada | Aceita | `core`, módulos |
| [0011](0011-sessao-e-contexto-de-autenticacao.md) | Sessão HTTP em cookie com anti-CSRF e modo bearer/dev local | Aceita | `core`, `api-node`, `web-react` |
| [0012](0012-auditoria-versus-telemetria.md) | Separação estrita entre auditoria de negócio e telemetria operacional | Aceita | `core`, `auditoria` |
| [0013](0013-captura-atomica-da-auditoria-no-mediador.md) | Mediador de casos de uso grava auditoria na mesma transação | Aceita | `core`, todos os módulos |
| [0014](0014-contrato-openapi-zod-e-rfc9457.md) | Contrato OpenAPI 3.1.1 primeiro, validação estrita Zod e erros RFC 9457 | Aceita | `contracts/openapi`, `contract` |
| [0015](0015-estrutura-do-modulo-fatias-verticais-hibridas.md) | Módulos com fatias verticais híbridas (`publico/`, `dominio/`, `infraestrutura/`, `fatias/`) | Aceita | `packages/modules/*` |
| [0016](0016-fronteira-no-banco-schema-e-role-por-modulo.md) | Fronteira física no banco: um schema e uma role `NOLOGIN` por módulo | Aceita | `contracts/db`, `core` |
| [0017](0017-distribuicao-de-dados-entre-schemas.md) | Distribuição de tabelas entre os schemas dos módulos | Aceita (o schema `configuracao` saiu na [ADR-0035](0035-valor-da-multa-na-circulacao.md)) | `contracts/db` |
| [0018](0018-runner-de-migrations-especificado.md) | Runner especificado de migrations SQL em UTF-8, checksum SHA-256 e lock consultivo | Aceita | `contracts/db`, `core` |
| [0019](0019-organizacao-das-specs-por-capacidade-e-historias.md) | Organização das specs: capacidade → história por caso de uso → critério `[n.n]` | Aceita | `specs/`, SDD |
| [0020](0020-paginacao-por-cursor-e-convencoes-da-api.md) | Paginação opaca por cursor (`limit`, `cursor`, `nextCursor`) e convenções HTTP | Aceita | `contracts/openapi`, `core` |
| [0021](0021-concorrencia-otimista-versao-no-corpo.md) | Controle otimista com `versao` no corpo e resposta `409 version-conflict` | Aceita | `acervo`, `circulacao` |
| [0022](0022-acesso-a-dados-kysely-e-postgres-local.md) | Acesso a dados via Kysely com driver PostgreSQL 18 (`pg`) e runtime embutido `PGlite` | Aceita | `core`, `infraestrutura` |
| [0023](0023-integracoes-externas-acl-secretaria-e-conformista-calendario.md) | Fronteiras externas: ACL para Secretaria e Conformista para Calendário | Aceita | `circulacao` |
| [0024](0024-eventos-de-dominio-e-avisos-idempotentes.md) | Evento `ExemplarDevolvido` v1 pós-commit e despacho idempotente por `chaveDeIdempotencia` | Aceita | `circulacao`, `avisos` |
| [0025](0025-objetos-de-valor-agregados-e-maquina-de-estados.md) | Objetos de valor validados na borda do domínio e invariantes nos agregados | Aceita | `acervo`, `circulacao` |
| [0026](0026-stack-nodejs-typescript-hono-e-ferramental.md) | Stack Node.js 22+, TypeScript estrito, Hono e `@hono/node-server` | Aceita | `apps/api-node`, `packages/` |
| [0027](0027-frontend-react-tanstack-shadcn-e-msw.md) | Frontend React 19, Vite, Tailwind, componentes acessíveis, TanStack, i18next `pt-BR` e MSW | Aceita | `apps/web-react` |
| [0028](0028-disciplina-de-testes-criterios-e-mutacao-stryker.md) | Pirâmide de testes ligada a `[n.n]`, limites extremos e mutação ≥ 80% no Stryker | Aceita | Todo o repositório |
| [0029](0029-fluxo-spec-kit-e-governanca.md) | Fluxo Spec Kit adaptado, revisão por risco e verificação de fronteiras e docs | Aceita | `specs/`, `tools/`, `AGENTS.md` |
| [0030](0030-idioma-dos-identificadores-e-documentacao.md) | Código e contrato em inglês (com exceção da ACL crua); documentação, UI e testes em `pt-BR` | **Substituída pela [ADR-0033](0033-nomes-do-negocio-em-portugues.md)** | Todo o repositório |

### Bloco 3 — Aquisição de exemplares (spec 006)

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0031](0031-integracao-da-aquisicao-por-eventos.md) | Integração da Aquisição por eventos: `ExemplaresRecebidos` v1 para a Circulação e `ExemplarNovoReservado` v1 para os Avisos | Aceita | `aquisicao`, `circulacao`, `avisos` |
| [0032](0032-exemplar-novo-atende-a-fila-de-reserva.md) | Todo exemplar novo (recebido ou cadastrado) atende a fila de reserva e já nasce `reservado` | Aceita | `circulacao` |

### Bloco 4 — Idioma do código

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0033](0033-nomes-do-negocio-em-portugues.md) | Nomes do negócio em português no código, no banco e na API; padrão e infraestrutura técnica em inglês | Aceita (substitui [ADR-0030](0030-idioma-dos-identificadores-e-documentacao.md)) | Todo o repositório |

### Bloco 5 — Correção de enganos do balcão

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0034](0034-cancelar-emprestimo-registrado-por-engano.md) | Empréstimo registrado por engano é cancelado, com motivo e sem multa, e o registro continua no histórico | Aceita (os nomes mudaram na [ADR-0038](0038-nomes-dos-casos-de-uso.md)) | `circulacao` |

### Bloco 6 — Fronteiras dos contextos

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0035](0035-valor-da-multa-na-circulacao.md) | O valor diário da multa é da Circulação, e o módulo Configuração deixa de existir | Aceita (altera as [ADR-0007](0007-multa-em-tabela.md) e [ADR-0017](0017-distribuicao-de-dados-entre-schemas.md)) | `circulacao` |

### Bloco 7 — Relatórios

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0036](0036-relatorios-como-fatias-de-leitura.md) | Relatório é uma fatia de leitura do módulo dono dos dados, com período obrigatório e totais calculados no servidor | Aceita | `circulacao`, `aquisicao` |

### Bloco 8 — Referências entre classes e tabelas

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0037](0037-referencias-entre-classes-e-tabelas.md) | A referência entre classes segue o agregado e o contexto, no diagrama e no banco, e o empréstimo não guarda a obra | Aceita | `circulacao`, `docs/analise`, `contracts/db` |

### Bloco 9 — Nomes dos casos de uso

| Número | Decisão | Status | Módulo(s) / Área |
|---|---|---|---|
| [0038](0038-nomes-dos-casos-de-uso.md) | O caso de uso se chama incluir, alterar, excluir ou visualizar + conceito, em cadastro e em processo; o empréstimo registrado por engano é excluído, não cancelado | Aceita (muda os nomes da [ADR-0034](0034-cancelar-emprestimo-registrado-por-engano.md)) | Todo o repositório |
