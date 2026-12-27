# Parallax — continuidade entre agentes

## Checkpoint local 3c5b844

Gate runtime `npm run test:gate` em `3c5b844`: exit 0, 1269 aprovados, 19 ignorados, cobertura de linhas 90,47%, branches 82,81%, funções 89,21%. Log local `dist/runtime-gate-3c5b844.log`. A correção final do teste de identidade aceita sondagem indisponível e compara identidades quando ambas são verificadas. O produto continua retornando null quando não há prova.

Desktop em `e7306c0`: exit 0, 1204 aprovados e 5 ignorados. Os commits posteriores alteraram o script de build nativo e testes. Build e typecheck passaram em e83a9dd. O teste Electron com IPC de histórico de produção passou 1/1. Docker real e provedores reais continuam sem homologação. O bundle `../parallax-handoff-final-local.bundle` foi verificado em 3c5b844, SHA-256 `548D082DE92BF8485C4744A11B71645B336F6F54439326DDC198F50FC2B4F3DD`.

O progresso funcional permanece NOT_VERIFIED. São 132 famílias, sem denominador atômico aprovado. DeepSeek e Qwen continuam pendentes em REV-01. G11 não está aprovado. Próximas ações incluem reconciliação funcional da matriz, revisão independente exigida e evidências de integração real por perfil. Sem push, publicação ou chamadas pagas.

## Checkpoint local e7306c0

Os commits 32030d1–e7306c0 integram histórico MCP com consentimento nativo e leitura do estado vivo. Auditorias independentes encontraram problemas de exclusão/importação, persistência atrasada, cancelamento e streaming. As correções incluem revogação antes de alterações destrutivas, cancelamento de diálogo e teste Electron com preload e handlers reais. Testes focados de histórico passaram 26/26 antes das últimas correções, e 8/8 nas correções. O teste Electron do IPC passou 1/1. Typecheck e build passaram em e83a9dd. O teste MCP após ajuste de timeout passou 22/22 em e7306c0.

A regressão desktop de a283514 terminou com 1203 aprovados, 4 ignorados e 1 timeout. O ajuste de timeout está em e7306c0 e a regressão integral desse commit roda em dist/desktop-regression-e7306c0.log. O runtime integral iniciado em 51edad7 continua em dist/runtime-gate-51edad7.log. Verificar exit code e cobertura quando terminar. Nenhum desses testes comprova homologação integral. O bundle local parallax-handoff-e7306c0.bundle foi verificado. Sem push ou custo adicional.

## Checkpoint local 32030d1

O histórico de conversa agora pode ser solicitado por MCP mediante consentimento nativo por conversa. O leitor limita a projeção a texto e papel, com revogação por navegação, encerramento e menu de privacidade. O teste Chromium usa perfil temporário e exige `PARALLAX_TEST_ELECTRON=1`. O ensaio real Docker exige `PARALLAX_TEST_DOCKER=1` e imagem local preparada. A ausência desses ensaios na suíte padrão não constitui homologação.

Typecheck, lint (com avisos) e build passaram localmente. O ensaio focado MCP/Docker passou 23 testes e ignorou um teste Docker. A regressão desktop integral para 32030d1 está em `dist/desktop-regression-32030d1.log`. O gate de runtime iniciado em 51edad7 está em `dist/runtime-gate-51edad7.log`. Conferir códigos de saída antes de promover evidências. A revisão DeepSeek/Qwen e a reconciliação atômica seguem pendentes. Não houve push.

## Destino e estado
Repositório: https://github.com/LMPrado-DZ23/parallax
Branch de trabalho: codex/v41-parallax-integration

O produto alvo é um único Parallax com as funções do Parallax, do runtime de agentes e do AI Bridge integradas à interface Parallax. Preservar funções e contratos dos três projetos. Inferência por API/OAuth e execução de agentes CLI são contratos distintos.

## Fontes de verdade
Leia docs/migration/specs/v4.1/README.md e os arquivos GOAL, PLANO, MATRIZ, PARECERES, CHANGELOG, VALIDACAO_DOCUMENTAL e adendo de roteamento da mesma pasta. Consulte docs/migration/CONTINUIDADE_OUTRO_AGENTE.md, HANDOFF.md, inventário e evidências em docs/migration/evidence/. Os arquivos canônicos possuem SHA256SUMS.txt.

## Retomada
1. Verifique git status, branch, SHA, diff e instruções AGENTS.md aplicáveis. Preserve alterações existentes.
2. Compare a matriz canônica com evidências executáveis. Há 132 famílias e o denominador atômico ainda não foi aprovado. Progresso global e previsão permanecem NOT_VERIFIED.
3. Execute os testes afetados antes de ampliar a regressão. Não declare release pronta a partir de testes focados.
4. Revisões independentes DeepSeek e Qwen do Plano e GOAL permanecem pendentes. Não simule aprovações nem faça chamadas pagas sem autorização.
5. Verifique as alterações locais e as evidências antes de qualquer migração. Não faça merge, deploy ou release sem autorização específica.

## Riscos abertos
A guarda SQLite do protocolo de locks foi testada entre participantes novos. A coexistência com escritores legados ainda exige validação e corte controlado. O suporte a versões mínimas de Node sem node:sqlite ainda exige resolução. A validação de metadados de snapshots e os testes de exclusão de memória precisam de regressão após as últimas alterações.

## Operação
O checkpoint registra trabalho em andamento. Consulte o resultado mais recente de cada teste nos registros de continuidade. Não inclua credenciais, caches, builds ou dados privados em commits. O GOAL ativo proíbe push, publicação, gastos e deploy. A sincronização remota depende de autorização que altere essa restrição.

## Checkpoint de integração local

O SHA remoto 477b573 teve CI com falhas em lint e bundle desatualizado. As correções posteriores estão na árvore local e precisam ser incluídas em novo checkpoint autorizado.

O fluxo de missão original ganhou planejamento explícito sem DAG, retomada com recibo persistido e recuperação de DAG pausado em outro processo. O teste multiprocesso usa provedores locais controlados. A autorização desktop e os provedores comerciais ainda exigem homologação real. A linhagem de retomadas subsequentes passou no teste multiprocesso 4/4, com limite de 100 gerações.

O runtime recebeu fallback de lock filesystem quando SQLite não está disponível. O fallback exige recuperação administrativa após morte do processo que segura o guard. A coexistência com versões legadas continua sem homologação. Não remover guards automaticamente por idade.

A regressão desktop registrou 951 aprovados, 2 ignorados e 1 falha na consulta inicial ao Docker. O reteste focado após ampliação do prazo passou 2/2. Typecheck passou. O lint após extração passou em 307 arquivos. O manifesto passou em 470 entradas e o smoke do bundle passou. Typecheck passou. A regressão integral deve ser repetida na árvore final. O CI remoto de 477b573 falhou e as correções posteriores estão locais.

Progresso global e prazo permanecem NOT_VERIFIED até reconciliação do denominador obrigatório. Revisões DeepSeek e Qwen permanecem pendentes. Nenhum custo externo autorizado para este bloco.

## Checkpoint local c2f2f67

Após a regressão do runtime com 1214 testes aprovados, 10 falhas e 19 ignorados, foram corrigidos descoberta de fixture, expectativas do guard de backup, estados terminais ACP e persistência do atraso de retry. Os retestes focados passaram. O gate completo está em execução em `dist/v41-runtime-gate-c2f2f67.log`; consultar o resultado final antes de aceitar a árvore. O log local é temporário e não deve ser versionado.

O último SHA remoto conhecido continua 477b573. Os commits posteriores são locais. O CI remoto anterior falhou. Não houve homologação completa nem revisão independente de provedores comerciais. As alterações locais não autorizam push.
# Atualização local após dba282a

O destino é LMPrado-DZ23/parallax, branch codex/v41-parallax-integration.
O catálogo de provedores é substituído atomicamente e o host revoga os destinos
anteriores se a atualização falhar. O teste focado de revogação passou 1/1.
O teste focado de sandbox Docker passou 1, com 1 ignorado. A suíte desktop
integral registrou falhas de timeout e ainda não comprova homologação.
Consulte os registros anteriores e execute os gates no SHA efetivamente retomado.
O GOAL vigente autoriza alterações locais e proíbe push, publicação e gastos.
A matriz global permanece NOT_VERIFIED. Preserve os arquivos não rastreados
existentes e não inclua caches ou credenciais em commits.

# Checkpoint local — 2026-12-26

- Branch `codex/v41-parallax-integration`, commit `f426b86`. Sem push ou deploy.
- MCP: criação de pacote portátil com entradas explícitas em `1138d66`; 29/29 testes focados, typecheck e build do plugin aprovados.
- Roteamento: inspeção limitada dos sinais de risco em `999ecaf`; 12/12 testes focados aprovados.
- AI Bridge: atualização de política protegida pelo lock de configuração no mesmo processo em `f426b86`. Suíte Python 513 aprovados e 2 ignorados, exit 0. Coordenação entre processos permanece não verificada.
- Build desktop aprovado. Gate runtime de `63459e5` terminou com exit 1 e cinco falhas registradas; não certifica a revisão atual.
- Matriz canônica: 132 famílias, todas NOT_VERIFIED, zero vínculos atômicos. Progresso global e prazo NOT_VERIFIED. DeepSeek e Qwen permanecem pendentes.
- Próximo passo: revisar as falhas do gate anterior, validar regressões no SHA atual e reconciliar os requisitos atômicos com evidências. A coexistência de versões de armazenamento permanece sem homologação.

# Reteste local após o checkpoint 7cf605e

- `node --test --test-concurrency=2 test/audit-410-tools.test.js test/hardening-runtime.test.js` em `integrations/agents-runtime`: 28/28, exit 0, log local `dist/v41-runtime-regression-current.log`. As cinco falhas do gate antigo não se reproduziram neste conjunto; não é aprovação do gate integral.
- A suíte desktop integral foi iniciada no SHA de código `f426b86`, log `dist/v41-desktop-tests-f426b86.log`; consultar o resultado do processo antes de promover qualquer requisito.
- A coexistência de locks legados e novos permanece em investigação. O teste de caracterização local não é ainda um contrato de migração homologado.


## Checkpoint local 6673880

Branch codex/v41-parallax-integration. Sem push, publicação, deploy ou chamadas pagas.

- Build de produção PASS antes dos últimos ajustes de backend e runtime.
- Desktop no código 6673880: npm test -- --run --maxWorkers=4 --reporter=dot --exclude '**/cli-patch-sandbox-integration.test.ts': 133 arquivos, 1108 testes aprovados, 2 ignorados, exit 0. Log local dist/desktop-parallel-6673880.log.
- O arquivo de integração Docker foi excluído apenas desta execução diagnóstica. Uma execução anterior atingiu 180 s em docker info. Homologação Docker NOT_VERIFIED. A execução integral anterior foi interrompida.
- Runtime: regressão de jobs pendentes no encerramento, 4 testes focados PASS. Suite runtime anterior no SHA 5226e04: 1246 PASS, 19 ignorados; repetir gate sobre a revisão final.
- MCP: janela de consentimento ampliada nas três rotas de início. Testes de transporte não comprovam execução externa.
- Codex Desktop: diagnóstico e restauração de perfil legado integrados. Conexão funcional segue NOT_VERIFIED.
- Atribuição de modelo em streaming: testes de autenticação Gemini preservados junto aos novos testes, 7 PASS.
- G00 mantém propostas provisórias, 132 famílias e 151 candidatos sem denominador atômico aprovado. Progresso global e prazo NOT_VERIFIED. G11 bloqueado. Revisões DeepSeek e Qwen pendentes.
- Próximo passo: revisar paridade funcional e evidência por requisito; executar gates finais sobre o mesmo SHA, incluindo Docker quando disponível.

## Checkpoint local após fe7cc61

- Branch codex/v41-parallax-integration. Sem push, publicação, deploy ou chamadas pagas.
- Build desktop PASS em ba108b5, log local dist/build-ba108b5.log. O endpoint adicionado depois é Python e recebeu testes próprios.
- dd24520: teste MCP executor/revisor PASS 1/1 com transporte em memória, executores controlados e SQLite real. Não comprova CLIs externas.
- fe7cc61: consulta autenticada de modelo individual no gateway, 2/2 testes focados PASS; agente reportou 46 testes de endpoint e regressão do proxy PASS.
- 449911e e fd931f0: correções de shutdown, fence e rejeição atômica, com reauditoria focada. Testes negativos preservam incerteza de escrita.
- Gate runtime de 10b96fb interrompido após falhas. Quatro casos foram retestados no código posterior e passaram, incluindo cobertura focal. Sem resumo de cobertura integral aprovado.
- G00: propostas documentais adicionais em 0792bb3, 28c33f7 e ba108b5. Continuam provisórias, sem vínculos canônicos aprovados. Matriz de 132 famílias NOT_VERIFIED, denominador atômico não aprovado. Percentual e prazo globais NOT_VERIFIED.
- Revisões DeepSeek/Qwen pendentes. Docker real, integração de CLIs reais, continuidade ACP no desktop e Codex Desktop seguem sem homologação. G11 bloqueado.
- Próximo passo: validar paridade funcional por requisito, resolver lacunas de integração e reexecutar gates sobre o SHA final. Preservar alterações locais não rastreadas.
