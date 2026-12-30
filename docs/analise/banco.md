# Modelo do banco

<!-- Gerado pelo comando npm run banco, a partir de contracts/db/migrations.
     Não edite: mude o banco numa migration nova e rode o comando de novo. -->

Um diagrama por schema, que é o banco de um módulo. `PK` é a chave primária e `FK`, a chave estrangeira. A chave estrangeira só existe
dentro do schema: o `id` que vem de outro módulo é uma coluna comum. Quando o nome da coluna deixa reconhecer a
tabela, como em `obra_id` e `obras`, a nota ao lado diz de quem é.

## acervo

```mermaid
erDiagram
  obras {
    uuid id PK
    text titulo
    jsonb autores
    text assunto
    text isbn
    integer versao
    timestamptz criado_em
    timestamptz atualizado_em
  }
```

## aquisicao

```mermaid
erDiagram
  exemplares_recebidos {
    uuid id PK
    uuid recebimento_id FK
    uuid item_do_pedido_id FK
    text codigo_de_barras
  }
  itens_do_pedido {
    uuid id PK
    uuid pedido_id FK
    uuid obra_id "id de acervo.obras, sem FK"
    integer quantidade
    integer preco_unitario_centavos
    integer quantidade_recebida
  }
  pedidos {
    uuid id PK
    text nome_fornecedor
    text situacao
    integer versao
    timestamptz criado_em
    timestamptz enviado_em
    timestamptz cancelado_em
    timestamptz encerrado_em
    timestamptz atualizado_em
  }
  recebimentos {
    uuid id PK
    uuid pedido_id FK
    timestamptz recebido_em
  }
  recebimentos ||--o{ exemplares_recebidos : recebimento_id
  itens_do_pedido ||--o{ exemplares_recebidos : item_do_pedido_id
  pedidos ||--o{ itens_do_pedido : pedido_id
  pedidos ||--o{ recebimentos : pedido_id
```

Identificadores de outro schema, sem chave estrangeira:

- `itens_do_pedido.obra_id` guarda o `id` de `acervo.obras`

## avisos

```mermaid
erDiagram
  envios {
    uuid id PK
    uuid evento_id
    uuid reserva_id "id de circulacao.reservas, sem FK"
    uuid obra_id "id de acervo.obras, sem FK"
    text titulo_obra
    uuid aluno_id "id de circulacao.alunos, sem FK"
    text matricula_aluno
    text email_destinatario
    text chave_de_idempotencia
    text assunto
    text corpo
    text situacao
    timestamptz criado_em
  }
```

Identificadores de outro schema, sem chave estrangeira:

- `envios.reserva_id` guarda o `id` de `circulacao.reservas`
- `envios.obra_id` guarda o `id` de `acervo.obras`
- `envios.aluno_id` guarda o `id` de `circulacao.alunos`

## circulacao

```mermaid
erDiagram
  alunos {
    uuid id PK
    text matricula
    text nome
    text email
    integer versao
    timestamptz criado_em
    timestamptz atualizado_em
  }
  cancelamentos_de_emprestimo {
    uuid emprestimo_id PK, FK
    text motivo
    uuid cancelado_por
    timestamptz cancelado_em
  }
  emprestimos {
    uuid id PK
    uuid exemplar_id FK
    uuid aluno_id FK
    text data_emprestimo
    text data_prevista
    text data_devolucao
    integer quantidade_renovacoes
    text situacao
    integer versao
    timestamptz criado_em
    timestamptz atualizado_em
  }
  exemplares {
    uuid id PK
    uuid obra_id "id de acervo.obras, sem FK"
    text codigo_de_barras
    text situacao
    integer versao
    timestamptz criado_em
    timestamptz atualizado_em
  }
  multas {
    uuid id PK
    uuid aluno_id FK
    uuid emprestimo_id FK
    integer dias_de_atraso
    integer valor_diario_centavos
    integer valor_centavos
    text situacao
    timestamptz criado_em
    timestamptz quitada_em
    integer versao
  }
  reservas {
    uuid id PK
    uuid obra_id "id de acervo.obras, sem FK"
    uuid aluno_id FK
    uuid exemplar_atribuido_id FK
    text situacao
    timestamptz criado_em
    timestamptz expira_em
    integer versao
  }
  tabelas_de_multa {
    text id PK
    integer valor_diario_centavos
    integer versao
    timestamptz atualizado_em
  }
  emprestimos ||--o| cancelamentos_de_emprestimo : emprestimo_id
  exemplares ||--o{ emprestimos : exemplar_id
  alunos ||--o{ emprestimos : aluno_id
  alunos ||--o{ multas : aluno_id
  emprestimos ||--o| multas : emprestimo_id
  alunos ||--o{ reservas : aluno_id
  exemplares |o--o{ reservas : exemplar_atribuido_id
```

Identificadores de outro schema, sem chave estrangeira:

- `exemplares.obra_id` guarda o `id` de `acervo.obras`
- `reservas.obra_id` guarda o `id` de `acervo.obras`

## auth

```mermaid
erDiagram
  accounts {
    uuid id PK
    text email
    text display_name
    text role
    text matricula_aluno
    boolean active
    timestamptz created_at
  }
  sessions {
    text id PK
    uuid user_id FK
    text csrf_token
    text role
    text display_name
    text email
    text matricula_aluno
    timestamptz created_at
    timestamptz expires_at
  }
  accounts ||--o{ sessions : user_id
```

## auditoria

```mermaid
erDiagram
  eventos {
    uuid id PK
    timestamptz ocorrido_em
    text request_id
    uuid ator_id
    text papel_ator
    text acao
    text tipo_recurso
    text recurso_id
    text resultado
    text motivo
    jsonb alteracoes
    text trace_id
  }
```
