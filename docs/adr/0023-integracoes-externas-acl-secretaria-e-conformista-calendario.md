# ADR-0023: Integrações externas — ACL da Secretaria e Conformista do Calendário

- **Status**: Aceita
- **Data**: 2026-11-10

## Contexto e problema

A Circulação depende de dois sistemas externos à biblioteca:
1. A **Secretaria Acadêmica**, cujo payload (`discente { ra, nome_civil, sit_matricula, cod_curso }`) usa vocabulário legado sujeito a alterações.
2. O **Calendário Acadêmico**, cuja lista oficial de dias letivos (`{ dias_letivos: string[] }`) determina a data de devolução em +14 dias letivos (RN-05).

## Decisão

1. **Secretaria → Camada Anticorrupção (ACL)**: definir a porta de domínio `SecretariaPort` devolvendo o modelo limpo `AlunoDaSecretaria { matricula, nome, situacaoMatricula, codigoCurso, email }` e isolar os campos crus da Secretaria (`discente`, `ra`, `nome_civil`, `sit_matricula`, `cod_curso`) em `infraestrutura/secretaria-acl/`.
2. **Calendário → Conformista**: definir a porta `CalendarioAcademicoPort` aceitando diretamente a lista de datas letivas no formato do Calendário em `calcularDataPrevista(dataEmprestimo, PRAZO_PADRAO_EM_DIAS_LETIVOS, calendario)`, evitando camada de tradução desnecessária para um dado tabular estável.

## Consequências

- Positivas: alterações de status interno da Secretaria (`MATRICULADO` vs `ATIVO` vs `TRANCADO`) exigem ajuste em um único arquivo tradutor, preservando intactos os agregados e testes do domínio.
- Negativas: se o Calendário mudar radicalmente sua representação no futuro, o ponto de adaptação será atualizado no adaptador conformista.
