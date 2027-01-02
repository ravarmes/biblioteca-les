# Biblioteca Universitária: o exemplo do curso Laboratório de Engenharia de Software

O sistema da biblioteca universitária que serve de exemplo nos quatro capítulos do curso Laboratório de Engenharia de
Software (LES), em código que roda.
Ele segue a arquitetura de monólito modular, fatias verticais, contrato primeiro e um schema e uma
role por módulo no banco. A stack é uma só: **Node.js 22 + TypeScript** no backend (Hono e Kysely) e **React 19** no
frontend (Vite, Tailwind e TanStack).

> **Experimente sem instalar nada:** rode o projeto no seu próprio [Codespace](#rode-no-codespaces).

## O que o sistema faz

| Contexto | Subdomínio | O que faz |
|---|---|---|
| **Circulação** (`circulacao`) | principal | Exemplares, empréstimo (até 3 ativos por aluno, nenhum com multa pendente, prazo de 14 dias letivos), devolução com multa por atraso, renovação, reserva com fila (quem reservou primeiro leva e tem 3 dias para retirar; quem desistiu cancela), o valor diário da multa, que a bibliotecária ajusta, e dois relatórios: reservas por aluno e obras mais emprestadas |
| **Acervo** (`acervo`) | suporte | Cadastro e busca de obras |
| **Aquisição** (`aquisicao`) | suporte | Pedido de compra a um fornecedor, recebimento exemplar a exemplar pelo código de barras (nunca mais do que o encomendado) e encerramento do pedido recebido em parte; os exemplares recebidos seguem para a Circulação e, havendo fila, vão para quem reservou primeiro; e o relatório de compras por fornecedor |
| **Avisos** (`avisos`) | suporte | E-mail para quem reservou, quando o exemplar volta ou quando chega um exemplar novo, uma vez só por reserva |
| **Auditoria** (`auditoria`) | genérico feito em casa | A trilha de quem fez o quê, só para consulta |

As regras de negócio (RN-01 a RN-14), o mapa de contexto e a máquina de estados do exemplar estão em
[`docs/dominio.md`](docs/dominio.md).

O que veio antes do código, dos requisitos ao diagrama de classes, foi feito no
[IACASE](https://iacase.vargascode.com.br/). [`docs/case/`](docs/case/README.md) tem o projeto para abrir na
ferramenta e os documentos e diagramas exportados dele.

## Veja a arquitetura

As duas páginas estão publicadas no GitHub Pages: os links abaixo abrem a página. Os arquivos delas ficam em `docs/`.

### [O portal da arquitetura](https://ravarmes.github.io/biblioteca-les/architecture.html)

Os módulos são colunas, e o núcleo (`packages/core`) atravessa todos. A página abre na matriz módulos × camadas (clique
numa célula para ver o que ela contém) e tem sete quadros: visão geral, monorepo, dentro de um módulo, pipeline do
mediador, fronteira no banco, prova de extração e o código por contexto.

[![Portal da arquitetura: a matriz módulos × camadas](docs/img/portal-da-arquitetura.png)](https://ravarmes.github.io/biblioteca-les/architecture.html)

### [O código por contexto](https://ravarmes.github.io/biblioteca-les/architecture/07-codigo-por-contexto.html)

Os dois cortes do monólito modular no código: cada contexto vira um módulo, e cada caso de uso, uma fatia dentro dele. A
página mostra as pastas e as classes de cada contexto, quem chama quem e o agregado `Aluno`. Os conceitos de DDD do
curso (entidade, objeto de valor, agregado, invariante, regra de dependência) aparecem lado a lado com o código,
marcados `confere`, `parcial` ou `diverge`. Ela é também o quadro 07 do portal.

[![Os dois cortes: contexto delimitado = módulo = schema + role; fatia = caso de uso](docs/img/codigo-por-contexto.png)](https://ravarmes.github.io/biblioteca-les/architecture/07-codigo-por-contexto.html)

## Rode na sua máquina

Basta o Node.js 22. O banco vem junto: por padrão, a API usa o PostgreSQL em memória do
[PGlite](https://pglite.dev), criado a cada início com dados de demonstração. Tudo o que você fizer some quando a API
para.

```bash
git clone https://github.com/ravarmes/biblioteca-les.git
cd biblioteca-les
npm ci
npm run dev        # a API, em http://127.0.0.1:3001
npm run dev:web    # em outro terminal: o front, em http://localhost:5173
```

Abra <http://localhost:5173>. Para usar um PostgreSQL 18 de verdade, defina `DATABASE_URL=postgres://...`; os schemas, as
roles e as migrations estão descritos em [`contracts/db/README.md`](contracts/db/README.md).

## Rode no Codespaces

[![Abrir no GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/ravarmes/biblioteca-les)

O Codespace é uma máquina na nuvem com o VS Code no navegador. Este já vem com o Node.js 22 e instala as dependências ao
ser criado, o que leva alguns minutos na primeira vez. O uso sai da cota grátis da sua conta do GitHub: 120 horas-núcleo
por mês no plano Free, e a máquina de 2 núcleos gasta 2 por hora.

- **Para estudar e mexer no código:** `npm run dev` e, em outro terminal, `npm run dev:web`. O Codespaces avisa quando a
  porta 5173 abre, e o front aparece numa aba do navegador.
- **Para mostrar a outras pessoas:** `npm run demo`. O comando compila o front, sobe a API e o front na porta 5173, torna
  essa porta pública e mostra o endereço (`https://<codespace>-5173.app.github.dev`). Quem tiver o endereço abre o sistema no navegador,
  sem conta no GitHub. Os dados ficam em memória, os mesmos para todos, e voltam ao início quando o comando para
  (Ctrl+C).

O endereço leva o nome do Codespace e é o mesmo enquanto ele existir; o GitHub apaga o Codespace que fica 30 dias parado,
e um Codespace novo tem outro endereço. O endereço só funciona com o Codespace ligado, e ele desliga sozinho depois do
tempo sem uso, que é de 30 minutos por padrão e pode ir até 4 horas em
[github.com/settings/codespaces](https://github.com/settings/codespaces) ("Default idle timeout"). Se a porta não ficar
pública sozinha, na aba **PORTS**, clique com o botão direito na 5173 e escolha **Port Visibility → Public**.

### Contas de demonstração

O login pede só o e-mail, sem senha (é uma demonstração), e a tela de entrada lista as contas.

| E-mail | Quem é |
|---|---|
| `bibliotecaria@bib.edu.br` | Helena, a bibliotecária: balcão, acervo, valor da multa e auditoria |
| `ana@alu.edu.br` | Ana Beatriz Silva, aluna (RA `2026-0001`) |
| `bruno@alu.edu.br` | Bruno Costa Oliveira, aluno (RA `2026-0002`) |

O acervo começa com cinco obras e sete exemplares: `DDD-001`, `DDD-002`, `CA-001`, `CA-002`, `REF-001`, `DDIA-001` e
`ESM-001`.

### Experimente as regras

1. **O limite de 3.** Como bibliotecária, no balcão, empreste três exemplares para a RA `2026-0001` e tente o quarto. A raiz
   `Aluno` recusa (`limite-de-emprestimos-atingido`, RN-02).
2. **A camada anticorrupção.** Empreste um exemplar para a RA `2026-0003`. A Carla existe na Secretaria, mas com a matrícula
   trancada: a tradução diz que ela não está ativa, e o empréstimo é recusado (RN-06).
3. **A fila de reservas.** Empreste o `REF-001`, o único exemplar de *Refatoração*, para a Ana. Entre como Bruno e reserve a
   obra no catálogo. Volte como bibliotecária e devolva o exemplar: ele fica reservado para o Bruno (RN-07).
4. **Exemplar novo vai para a fila.** Repita o passo 3 até a reserva do Bruno, mas, em vez de devolver, entre como bibliotecária
   em **Aquisições**, abra um pedido de *Refatoração*, envie e receba um exemplar lendo um código de barras novo: o exemplar já
   nasce `reservado` para o Bruno, que recebe o aviso de exemplar novo (RN-13). Tentar receber mais do que o pedido é recusado
   (RN-11).
5. **Empréstimo registrado por engano.** Como bibliotecária, empreste um exemplar para a RA errada, consulte essa matrícula no
   balcão e clique em **Excluir empréstimo**. O motivo é obrigatório, não há multa, e o registro continua na auditoria
   (ADR-0034, ADR-0038).

## Os sistemas de fora são simulados

A Secretaria acadêmica, o Calendário acadêmico e o serviço de e-mail não existem aqui. Cada um é um adaptador falso
dentro do processo da API, atrás da porta que o domínio declara, como pede o princípio IX da
[constituição](docs/constitution.md).

- **Secretaria**: o `InMemorySecretaria`, em
  [`tradutor-da-secretaria.ts`](packages/modules/circulacao/infraestrutura/tradutor-da-secretaria.ts). Ele guarda os registros
  no formato da Secretaria (`ra`, `nome_civil`, `sit_matricula`...) e passa cada um pela camada anticorrupção
  (`traduzirAlunoDaSecretaria`). Tem três alunos: Ana e Bruno, matriculados, e Carla, com a matrícula trancada.
- **Calendário**: o `CalendarioConformistaClient`, em
  [`calendario-client.ts`](packages/modules/circulacao/infraestrutura/calendario-client.ts). Ele recebe `{ dias_letivos }`
  como o Calendário entrega, sem traduzir: é o conformista. Os dias letivos são os de segunda a sexta de 2025 a 2028, menos
  os feriados nacionais de data fixa.
- **E-mail**: o `InMemoryEnvioDeEmail` guarda as mensagens numa lista, sem enviar.

## Por onde começar, capítulo a capítulo

| Capítulo | Leia | Veja no código |
|---|---|---|
| 1 · DDD estratégico e requisitos | [`docs/dominio.md`](docs/dominio.md) e o [Documento de Requisitos](docs/requisitos/BIB-DocumentoDeRequisitos.pdf) | os módulos em [`packages/modules/`](packages/modules/) e a camada anticorrupção em [`tradutor-da-secretaria.ts`](packages/modules/circulacao/infraestrutura/tradutor-da-secretaria.ts) |
| 2 · DDD tático e arquitetura limpa | [o código por contexto](https://ravarmes.github.io/biblioteca-les/architecture/07-codigo-por-contexto.html) e o [Diagrama de Classes](docs/analise/BIB-DiagramaDeClasses.png) | [`circulacao/dominio/`](packages/modules/circulacao/dominio/): `Aluno`, `Exemplar`, `Emprestimo`, `Multa`, `Reserva` e as portas em `ports.ts` |
| 3 · Monólito modular e fatias verticais | [o portal da arquitetura](https://ravarmes.github.io/biblioteca-les/architecture.html) e [`specs/`](specs/README.md) | as fatias em [`circulacao/fatias/`](packages/modules/circulacao/fatias/), as fachadas em `publico/` e as regras de fronteira em [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs) |
| 4 · TDD | os critérios `[n.n]` de cada `specs/*/spec.md` | os `*.test.ts` ao lado do código e o [`stryker.config.mjs`](stryker.config.mjs) |

As decisões estão nas ADRs ([`docs/adr/README.md`](docs/adr/README.md)): 0001 a 0008 são as da biblioteca, 0009 a 0030,
as da arquitetura deste projeto, 0031 e 0032, as da Aquisição, 0033, a do idioma dos nomes no código, 0034, a do empréstimo registrado por engano, 0035, a do lugar do valor da multa, 0036, a dos relatórios, 0037, a das referências entre classes e tabelas, e 0038, a dos nomes dos casos de uso.

## Como as specs se dividem

Uma spec por capacidade de negócio (`specs/00N-<capacidade>/spec.md`); dentro dela, uma história por caso de uso, com
critérios `[n.n]` no formato Dado / Quando / Então; no código, uma fatia por caso de uso (`fatias/<caso-de-uso>/`) e um
teste por critério. Uma spec por micro-operação (`incluir-emprestimo`, `incluir-devolucao`...) separaria regras que dividem o mesmo
agregado e a mesma máquina de estados; uma spec só para o sistema todo atrasaria a validação. A decisão está na
[ADR-0019](docs/adr/0019-organizacao-das-specs-por-capacidade-e-historias.md) e em [`specs/README.md`](specs/README.md).

| Spec | Capacidade | Casos de uso |
|---|---|---|
| [`001-esqueleto-e-autenticacao`](specs/001-esqueleto-e-autenticacao/spec.md) | Núcleo HTTP, saúde e login | `/health/live`, `/health/ready`, login por e-mail (`bibliotecaria`, `aluno`), `/api/v1/auth/me` |
| [`002-acervo-e-catalogo`](specs/002-acervo-e-catalogo/spec.md) | Acervo | Incluir, alterar e visualizar obra, buscar no catálogo em até 1 s com cursor, `AcervoFacade` |
| [`003-circulacao-emprestimos-reservas-multas`](specs/003-circulacao-emprestimos-reservas-multas/spec.md) | Circulação | Incluir empréstimo, devolução (com a multa e a fila) e reserva, retirar, cancelar e expirar reserva, renovar, excluir empréstimo registrado por engano, incluir e excluir exemplar, quitar multa, ajustar o valor diário da multa, visualizar o aluno, relatar reservas por aluno e obras mais emprestadas |
| [`004-avisos-e-eventos`](specs/004-avisos-e-eventos/spec.md) | Avisos | Consumir `ExemplarDevolvido` v1, enviar e-mail sem repetir (`chaveDeIdempotencia`), visualizar avisos |
| [`006-aquisicao-de-exemplares`](specs/006-aquisicao-de-exemplares/spec.md) | Aquisição | Incluir, enviar, cancelar e encerrar pedido de compra, receber exemplares pelo código de barras, cadastrá-los na Circulação (`ExemplaresRecebidos` v1), atender a fila com o exemplar novo e avisar o aluno (`ExemplarNovoReservado` v1), relatar compras por fornecedor |
| [`007-auditoria`](specs/007-auditoria/spec.md) | Auditoria | Consultar a trilha `auditoria.eventos` |

## Mapa do repositório

```text
biblioteca-les-main/
├─ AGENTS.md · CLAUDE.md       Regras e glossário para os agentes de IA (e para quem revisa)
├─ .devcontainer/              O ambiente do Codespaces (Node.js 22) e o script da demonstração (demo.sh)
├─ docs/
│  ├─ dominio.md               Modelo estratégico: subdomínios, contextos, linguagem, mapa e regras
│  ├─ constitution.md          Os 10 princípios do projeto
│  ├─ fases.md                 Roteiro de fases, da fundação à prova de extração
│  ├─ architecture.md          A arquitetura em texto, com diagramas Mermaid
│  ├─ architecture.html        Portal visual: matriz módulos × camadas e 7 quadros
│  ├─ architecture/            Os quadros 01 a 07 (o 07 é o código por contexto) e as specs JSON dos diagramas 01 a 06
│  ├─ case/                    O projeto no IACASE, para abrir na ferramenta
│  ├─ requisitos/              Documento de Requisitos, Modelo Conceitual, Mapa de Contexto e estados, exportados do IACASE
│  ├─ analise/                 Cronograma, casos de uso, diagrama de classes e modelo do banco, exportados do IACASE
│  ├─ img/                     As imagens deste README
│  └─ adr/                     38 ADRs (0001–0008 da biblioteca; 0009–0030 da arquitetura Node e React; 0031–0032 da Aquisição; 0033 dos nomes em português; 0034 do empréstimo registrado por engano; 0035 do lugar da multa; 0036 dos relatórios; 0037 das referências entre classes e tabelas; 0038 dos nomes dos casos de uso)
├─ contracts/
│  ├─ openapi/                 Contrato OpenAPI 3.1.1, a fonte da verdade da API
│  ├─ internal/                Contrato interno entre módulos, quando extraídos para HTTP
│  └─ db/                      Migrations PostgreSQL 18 (schemas e roles por módulo) e a spec do runner
├─ specs/                      Specs 001 a 007, cada uma com spec.md, plan.md e tasks.md
├─ packages/
│  ├─ contract/                Esquemas Zod e tipos do contrato
│  ├─ core/                    Camada transversal: mediador, RFC 9457, banco e unidade de trabalho, migrator, cursor, auditoria
│  └─ modules/
│     ├─ acervo/               Acervo
│     ├─ circulacao/           Circulação, com a camada anticorrupção da Secretaria e o conformista do Calendário
│     ├─ aquisicao/            Aquisição: pedido de compra, recebimento e entrega à Circulação
│     ├─ avisos/               Avisos
│     └─ auditoria/            Consulta da auditoria
├─ apps/
│  ├─ api-node/                API HTTP: Hono, composição dos módulos (MODULES=* ou só alguns)
│  └─ web-react/               Front: React 19, Vite, Tailwind, TanStack e i18next em pt-BR
└─ tools/
   └─ docs-check/              Verificador de links e diagramas Mermaid dos .md
```

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe a API (porta 3001) |
| `npm run dev:web` | Sobe o front (porta 5173), que repassa `/api` para a API |
| `npm run demo` | Compila o front e sobe tudo na porta 5173; no Codespaces, torna a porta pública e mostra o endereço |
| `npm test` | Roda a suíte toda: domínio, fatias, SQL e migrations no PGlite, rotas HTTP e componentes React |
| `npm run typecheck` | Confere os tipos do TypeScript no monorepo inteiro |
| `npm run deps:check` | Confere as fronteiras entre módulos, o núcleo e as camadas (`dependency-cruiser`) |
| `npm run mutation` | Teste de mutação com o Stryker (meta: nota de 80% ou mais) |
| `npm run contract:lint` | Valida `contracts/openapi/openapi.yaml` com o Redocly |
| `npm run docs:check` | Valida os links relativos dos `.md` e os blocos Mermaid |
| `npm run build` | Confere os tipos e gera o build da API e do front |
