# ADR-0015: Estrutura de módulo em fatias verticais híbridas

- **Status**: Aceita
- **Data**: 2026-11-10

## Contexto e problema

Arquiteturas puramente em camadas horizontais espalham um caso de uso por quatro pastas distantes; fatias verticais puras sem camada de domínio espalham invariantes duplicadas entre handlers.

## Decisão

Adotar **fatias verticais híbridas** dentro de cada módulo (`packages/modules/<modulo>/`):

- `publico/`: única porta de entrada para outros módulos e rotas internas (`/internal/v1/*`), além dos DTOs públicos e eventos publicados.
- `dominio/`: agregados, entidades, objetos de valor, serviços puros de domínio, eventos e interfaces de repositório/portas externas (sem dependência de framework HTTP ou Kysely).
- `infraestrutura/`: implementações Kysely/SQL, repositórios `InMemory*` de teste e adaptadores externos (ex.: ACL `tradutor-da-secretaria.ts` e `calendario-client.ts`).
- `fatias/<caso-de-uso>/`: tudo que pertence a um único caso de uso junto (`endpoint.ts`, `command.ts` ou `query.ts`, `handler.ts`, e opcionalmente `read.sql.ts`).
- `module.ts`: função `registrar<Modulo>Module` registrando as rotas na composição.

## Consequências

- Positivas: invariantes centralizadas no domínio (evitando duplicação) e casos de uso isolados para leitura, evolução e revisão independente por IA ou humano.
- Negativas: exige verificação contínua pelo `dependency-cruiser` para impedir atalhos de `dominio/` para `infraestrutura/` ou `fatias/`, ou entre módulos sem passar por `publico/`. Nenhuma regra barra uma fatia que importa outra do mesmo módulo: isso fica para a revisão.
