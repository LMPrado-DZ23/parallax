# G00 — evidência de implementação para sessão nativa V3.2 — 2026-12-23

## Escopo e entradas congeladas

Esta verificação distingue sessão de missão pertencente ao Parallax, sessão de protocolo ACP, contexto portátil e sessão nativa de um host/provedor. É inspeção local do checkout; não prova integração real com host externo.

- Checkout: branch `codex/v41-parallax-integration`, HEAD `fe3ee7c910433f9c6efdb05d2aba32625662eb4f`.
- Fonte normativa V3.2: `integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`.
- Matriz V4.1 externa ao checkout: `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Candidato G00 revisado semanticamente antes das correções de §09–§11: `G00_V32_09_11_SEMANTIC_RECONCILIATION_DRAFT_2026-12-22.md`, SHA-256 então `05255F08207EC51CD68CCB009483894E24A5988D76F7F7B38F7CEA37A2FBF902`; versão após incorporar o resultado §09 e antes de corrigir contagem/mapeamentos §10: `759C39CC41A0E6D1CCC3F60B19161E458C6EBD96876AAFD152B635DA76DC7697`; versão após correções §10 e antes de explicitar residuais §11: `21C9FC0B2F7D827FB356D0D1F2790AF337038D551564D4E8891158578E3B0E90`; versão revisada no follow-up §11 `254C48FE4F91C5E907A42FC163022A0F4F637538F34C9468705F03B6AB5F0026`; versão atual, com registro consolidado de evidência `A901268EF043722DED35943E7311066E2B78A3E637B9FA049966A019118CCC71`.

## Evidência observada no código

1. `src/main/dz23-mission-runtime-session.ts:210-235` retoma um job de missão pausado como novo `job_id`. O método exige que o job pertença à sessão viva do Parallax ou tenha sido explicitamente recuperado e vinculado ao `mission_id` local; valida `project_id`, `mission_id`, novo job e lease interno. Isso é controle de job de missão do Parallax. Não é prova de handle de sessão nativa do Claude/Codex/outro host vinculado a principal, conta e projeto.
2. `src/main/dz23-owned-mission-job-control.test.ts:40-60` prova, com doubles de teste, que o lease não é devolvido e que uma resposta de retomada fora do projeto/mission esperado é rejeitada. O teste não prova integração nativa de host nem conta/principal externo.
3. `integrations/agents-runtime/src/acp-session.js:60,199-209` cria uma sessão ACP por `session/new` e guarda a string `sessionId` no campo privado da instância. Em `:112` expõe esse ID para o consumidor da integração; os demais usos localizados associam eventos, prompts, leitura/escrita e cancelamento à mesma instância/sessão ACP. Isso prova o ciclo da sessão do protocolo ACP nesta implementação, não persistência/retomada nativa após reinício, nem vínculo com principal/conta/projeto de host externo.
4. `src/main/claude-code.test.ts:67-73` verifica que `session_id` recebido do CLI não é repassado pelo parser. Esse teste reduz exposição do campo, mas não demonstra continuidade de sessão.
5. O inventário de código pesquisado não encontrou operação `session/load` ou `session/resume` no adaptador ACP consultado. O comando foi `rg -n "session/(load|resume)|loadSession|resumeSession|sessionId" integrations/agents-runtime/src/acp-session.js integrations/agents-runtime/test/acp-session.test.js src/main --glob '*.ts' --glob '*.js'`; os resultados incluem criação ACP (`session/new`) e operações da instância ativa, mas nenhuma operação de carregar/retomar sessão nativa por referência persistida. O escopo da busca está limitado a esses caminhos.
6. `integrations/agents-runtime/docs/G00_V32_CLAUSE09_SESSIONS_HANDOFF_CROSSWALK_DRAFT.md:15-29` distingue explicitamente a referência opaca de sessão nativa do checkpoint portátil, mantém todos os itens `NOT_VERIFIED` e condiciona `HANDOFF_CONTEXT_ONLY` à ausência de importação nativa oficial comprovada. É documento candidato, não evidência de implementação.

## Classificação de evidência

- Retomada de missão/job própria do Parallax: **implementada localmente; testes de unidade/integração citados existem**, sem que isso comprove continuidade nativa de host.
- Sessão ACP ativa: **implementada localmente**; a evidência localizada cobre `session/new` e operações na instância ativa.
- Handle nativo persistido e opaco, ligado conjuntamente a principal/conta/projeto e validado antes de resume/access: **NOT_VERIFIED**. A inspeção não encontrou prova positiva suficiente.
- Importação/exportação de transcript nativo e retomada após restart entre hosts: **NOT_VERIFIED**.

## Revisão independente

- Revisor sem participação na implementação: conferiu a semântica de V3.2 §09 contra os critérios completos de U04/U05/D04 e confirmou **PARTIAL** para a relação combinada, enquanto a obrigação central de binding continua ausente da aceitação explícita. Recomendou não tratar U04/U05 como cobertura substantiva, e separar como propostas adicionais as condições que excedem a matriz. Parecer: `G00_V32_NATIVE_SESSION_CANDIDATE_REVIEW_2026-12-23.md`, SHA-256 `B18B97AE0ACC4ACB84F5A9E0BAF4085B90E4900898CA0DDE9845730EACE92C53`.
- Segundo revisor independente, limitado ao código: confirmou que a retomada existente usa `job_id` de missão e escopo Parallax (`mission-manager.js:469`, `src/main/dz23-mission-runtime-session.ts:210-235`), enquanto `acp-session.js:60,202,404` mantém e confere o `sessionId` ACP na instância ativa. Não encontrou prova de handle persistido com binding conjunto principal/conta/projeto nem testes desse contrato. Também distinguiu credenciais OAuth/CLI e handoff portátil de sessão nativa.
- Ambos os pareceres são consultivos e locais; não houve chamada de provedor, revisão de DeepSeek/Qwen nem alteração de matriz.

O candidato G00 recebeu uma correção limitada derivada da revisão: a relação combinada foi atualizada para `PARTIAL`, e os critérios de expiração/revogação/redaction foram identificados como adições propostas. A matriz não foi alterada e os estados de implementação continuam `NOT_VERIFIED`.

Não se infere ausência absoluta em todos os hosts ou caminhos dinâmicos a partir da busca local. Para passar de `NOT_VERIFIED`, seria necessário identificar host/runtime, versão e interface oficial, e executar prova positiva e negativa com identidade, conta, projeto, expiração/revogação e restart. A fixture ACP ou um job Parallax não substitui essa prova.

## Consequência para G00

Esta evidência sustenta manter a lacuna de sessão nativa aberta e não marcar U04/U05/D04 como funcionalmente verificados. Ela não altera a matriz, o denominador, a classificação semântica `PARTIAL`/`ABSENT` do cruzamento documental nem qualquer estado de requisito. A reconciliação canônica ainda precisa aprovar o vínculo atômico e o destino de qualquer requisito novo sem apagar os 132 IDs V4.1 existentes.
