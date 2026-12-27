# Continuidade do Parallax V4.1

## Execução CLI e ACP — checkpoint 7a3afb9

`f240911` valida a estrutura e os caminhos dos diffs antes de concluir a tarefa.
`a9fcd23` vincula cabeçalhos Git de criação e exclusão ao mesmo alvo.
`7d20951` aguarda a limpeza da tarefa corrente, preservando a espera global
no encerramento. `ec92f36` testa essa separação. `35015a6` limita leituras
do registro de vínculos ACP a arquivos regulares de até 256 KiB. `7a3afb9`
aceita a criação válida sem cabeçalho Git após validação do parser.

EVIDENCE: testes CLI e parser | PASS 19/19 | exit 0.
EVIDENCE: testes CLI agentes e executor antes do último ajuste | PASS 102, SKIPPED 1 | exit 0.
EVIDENCE: testes de vínculos ACP | PASS 11, SKIPPED 1 no Windows | exit 0.
EVIDENCE: `npm run typecheck` | PASS | exit 0.

Os testes de CLI usam fixtures locais. Execução com contas reais e revisão
independente dos provedores seguem pendentes. Nenhum push ou custo externo.

## Cadastro de projetos — 1508ce7

Os commits `0582d36`, `59d4e45` e `1508ce7` restringem a inspeção Git à
subpasta registrada, serializam gravações entre instâncias e limitam a leitura
do registro a arquivos regulares de até 2 MiB. A suíte do inspetor passou 6/6.
A suíte do registro passou 8/9, com o teste de symlink ignorado no Windows.
Uma execução anterior apresentou EPERM na disputa de mkdir; o código passou
a aguardar esse erro transitório no Windows com prazo limitado. A recuperação
de lock após crash exige inspeção manual para evitar remover lock de outro processo.

## Cancelamento OAuth — e2986f8

O controlador exige confirmação `ok: true` do serviço antes de remover o
estado de cancelamento local. Em resposta inválida, preserva o estado para
inspeção ou nova tentativa. EVIDENCE: `npx vitest run src/main/dz23-mcp-provider-oauth.test.ts --reporter=dot` | PASS 13/13 | exit 0. O teste usa um serviço simulado e não homologa autenticação real.

## Recibo de retomada — ce67232

O desktop valida respostas de retomada e devolve somente identificadores e
estado públicos. O token de lease permanece interno. O teste focado passou
1/1 e `npm run typecheck` passou com exit 0. A suíte integral de sessão foi
repetida após a alteração e passou 39/39, exit 0. A homologação integral do
produto permanece pendente.

## Controle de pausa de missão — 938f347

O desktop valida o estado recebido em `mission_pause` e projeta apenas
`job_id`, `status` e `pause_requested`. Respostas malformadas são rejeitadas
antes de alterar o estado local. A regressão cobre recibos nulos, estado
desconhecido, job divergente e campo ausente, além da remoção de campos extras.

EVIDENCE: `npx vitest run src/main/dz23-mission-runtime-session.test.ts --reporter=dot` | PASS 38/38 | exit 0.
EVIDENCE: `npm run typecheck` | PASS | exit 0.

Esta verificação é local e não altera a contagem de requisitos V4.1.
G00 e a homologação global permanecem pendentes. Sem push ou custo externo.

## Atualização do gate de runtime

O gate registrou falhas nos testes de recuperação de exclusão e leitura
concorrente. A reprodução mostrou timeout explícito de 60 s na escrita
concorrente. Foram ampliados o prazo desse teste e o prazo de saída do
subprocesso de recuperação. Os dois casos passaram em
`dist/memory-repro-fixed.log`. O gate foi interrompido sem aprovação.

## Checkpoint local 2026-12-24

## Rechecagem local 2026-12-25

O gate integral foi interrompido após espera prolongada no arquivo de missões. A reprodução isolada identificou uma corrida no teste de cancelamento com lease externo. O teste agora aguarda o início do provedor simulado, verifica a resposta de pausa e libera os sinais na limpeza. Passou 1/1. Os três testes relacionados passaram 3/3. O bundle foi regenerado com `npm run check:agents-runtime-bundle`, exit 0, e seu smoke local passou. A aprovação integral do gate continua pendente.

O inventário `--include-untracked` comparou o checkout ativo DZ23 com o runtime integrado. Encontrou 279 caminhos idênticos, 98 diferentes e nenhuma ausência. Os dois testes do comparador passaram. A análise funcional das diferenças permanece necessária.

Foi adicionada uma fixture dos 41 contratos MCP do checkout ativo com hash do arquivo de origem. A comparação identificou um enum legado ausente em `account_status`, agora incluído no esquema. O arquivo de testes MCP passou 7/7. A prova de esquema não substitui testes de comportamento.

O gate completo foi reiniciado e segue em execução local com log `dist/runtime-gate-recheck.log`. A execução começou antes da adição do novo teste MCP, portanto será necessária uma verificação final do estado atualizado. Sem push ou chamadas pagas.

A suíte de missões atualizada concluiu 42/42, exit 0, em
`dist/audit-missions-final.log`. O gate integral atualizado está em
`dist/runtime-gate-final.log`. Os testes MCP do desktop estão em execução em
`dist/mcp-integration-final.log`. Conversas salvas pelo renderer ficam no
IndexedDB e não são expostas diretamente pelo MCP. O acesso a histórico
privado exige um contrato explícito de autorização antes de exposição.

Os testes MCP desktop concluíram 22/22, exit 0. A operação de histórico
persistido via MCP continua sem prova de paridade. Os contratos existentes
de conversa e debate não demonstram acesso a sessões salvas.

O gate integral registrou duas falhas de fixtures de swarm e uma de
inicialização stdio. Os três casos passaram isoladamente. Os prazos de teste
foram ampliados em `audit-410-tools.test.js` e `installation.test.js`.
O gate em execução começou antes desses ajustes e não comprova o estado final.
Essa execução foi interrompida após as falhas conhecidas. O log está em
`dist/runtime-gate-final.log`. Os três testes passaram novamente no estado
atual. O gate integral atualizado continua pendente.

A projeção de contas MCP passou a usar uma lista explícita de campos públicos.
O teste de compatibilidade e exclusão de campos privados passou 2/2.
`npm run check:agents-runtime-bundle` passou após regeneração.
O gate em `dist/runtime-gate-post-fixes.log` começou antes desta última
alteração de projeção. Revalidar os trechos alterados e o gate antes de homologar.

`node --test integrations/agents-runtime/test/mcp.test.js` passou 7/7
após a projeção explícita. `npm run build:web` passou com exit 0.
O gate em execução ainda não cobre integralmente a última alteração.

O gate registrou falha na espera de despacho do teste de reserva após
cancelamento. A espera específica foi ampliada e o caso passou isoladamente,
preservando as asserções de orçamento. O gate ativo começou antes desse ajuste.

Branch `codex/v41-parallax-integration`, HEAD `6c655cd97482f9b528b810910eab778e948a3cd3`. Há alterações locais não publicadas. O pacote Windows fresco passou no smoke de navegação e IPC local descrito em `evidence/WINDOWS_DISTRIBUTION_ISOLATED_20261224.md`.

O resolvedor `scripts/reconcile_candidate_links.py` relaciona 151 candidatos documentais à matriz sem conceder aprovação funcional. Dois vínculos documentais GOAL seguem sem ID de linha. Os dois testes do resolvedor passaram. O CI foi configurado para executá-los. O progresso obrigatório global permanece NOT_VERIFIED até revisão da decomposição e aceite dos requisitos. Próximo passo revisar equivalências e resíduos por candidato e vincular evidência executável aos requisitos obrigatórios. Revisões externas seguem pendentes.

Não houve push neste checkpoint. O GOAL atual restringe publicação e gastos.

O comando `npm test` concluiu com exit 0 neste checkout, com 97 arquivos aprovados, 871 testes aprovados e 2 ignorados. O Vitest registrou duração de 363,61 s e avisos de localStorage experimental do Node. Testes não equivalem à homologação integral da matriz.

O gate completo do runtime foi interrompido após mais de 20 minutos, sem resumo final, depois de falhas observadas em testes de paralelismo, cancelamento e retomada. A reprodução focada identificou espera insuficiente e timeout de subprocesso em dois casos. Foram ampliados limites de espera dos testes e adicionada liberação dos gates simulados na limpeza. A última execução focada dos três casos passou com exit 0, 3/3. O gate completo ainda precisa terminar com sucesso. A carga do sistema é uma hipótese para os tempos elevados, sem causa comprovada.

Na repetição, o gate completo voltou a registrar falhas e foi interrompido após ausência prolongada de saída. Log local em `dist/runtime-gate-v41.log`, sem resumo de erros completo. Uma reprodução com cobertura de dois casos de recuperação passou 2/2, exit 0, em `dist/runtime-coverage-repro.log`. A causa das falhas no conjunto permanece NOT_VERIFIED. Próximo passo executar grupos limitados com captura de erros e investigar interferência entre testes antes de repetir o gate.

`python -m pytest integrations/provider-bridge/tests/ -q --basetemp=dist/pytest-v41-final` concluiu com 483 aprovados, 2 ignorados e exit 0. Log local em `dist/provider-gate-v41.log`.

Na reprodução ampliada com cobertura, 10 testes passaram e 2 falharam na espera de estado terminal. Foram ampliadas as esperas específicas de idempotência e estagnação e o timeout do subprocesso de idempotência. A reprodução posterior desses dois casos passou, exit 0, em `dist/runtime-terminal-repro.log`. As asserções de comportamento foram preservadas. A causa definitiva da lentidão ainda é NOT_VERIFIED. O gate completo continua pendente.

`npm run typecheck` e `npm run lint` concluíram com exit 0 no estado local deste checkpoint. O gate integral do runtime não foi aprovado. Não houve push, publicação ou chamada paga.

A revisão local do resolvedor acrescentou um teste de abreviações e IDs inexistentes. `python -m unittest discover -s scripts -p test_reconcile_candidate_links.py` passou 3/3. A tentativa de delegar uma revisão adicional falhou pelo limite de agentes da sessão. A revisão independente deste trecho permanece pendente.

Destino: LMPrado-DZ23/parallax
Branch de trabalho: codex/v41-parallax-integration
Base anterior ao checkpoint: 8cc94e6f148bff9c317721c68c1e2db1af08c0b5

## Referência canônica
Consulte docs/migration/specs/v4.1/README.md, GOAL, PLANO, MATRIZ, PARECERES, CHANGELOG, validação documental e adendo de roteamento na mesma pasta. Preserve os IDs e critérios. Evidências em docs/migration/evidence/. Inventário em docs/migration/V41_FEATURE_INVENTORY_DRAFT.md.

## Objetivo
Parallax é um único produto com interface e identidade próprias, integrando as funções dos três projetos de origem. Preservar paridade funcional, contratos, autorização, testes e rollback. Inferência por API/OAuth e execução de agentes CLI têm contratos distintos.

## Estado e retomada
Este checkpoint contém implementação parcial de roteamento ACP, missões, consentimento, MCP e provider bridge. Não declarar release pronta. Consultar a matriz e os arquivos de evidência para status por requisito. Revisões externas e integrações reais só contam quando comprovadas. Não executar chamadas pagas sem autorização aplicável.
Ao retomar, verificar git status, branch e SHA, ler instruções locais, specs e evidências. Instalar dependências apenas conforme manifests e instruções do projeto. Consultar package.json e configuração Python para comandos atuais. Executar testes afetados e depois a suíte completa e build. Revalidar paridade requisito por requisito e registrar evidências novas com SHA. Manter executor e auditor independentes. Não fazer merge, release ou deploy sem autorização específica.

## Limitações
Resultados locais anteriores incluem suíte Python com 479 aprovados e 2 ignorados. Testes direcionados de MCP e consentimento passaram em verificações posteriores. A suíte completa TypeScript deve ser repetida para este checkpoint. CI remoto deve ser consultado após o push. Arquivos temporários e caches locais foram excluídos do checkpoint.
## Síntese local de pareceres pelo MCP — 6eacb26

O MCP expõe `review_synthesize` para opiniões fornecidas pelo cliente. A ponte local valida o formato e chama o serviço Python existente. A síntese não chama modelos, não executa merge e não verifica identidade dos revisores ou linhas de arquivos. O limite HTTP de entrada é 64 KiB.

Evidência local em 2488a0f e 6eacb26: `npm run typecheck` PASS, `npm test -- src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts` PASS 40/40, teste focado do sidecar Python real PASS 1/1. O teste MCP usa uma ponte controlada; o teste do sidecar é separado. Falta homologação integrada no aplicativo e revisão independente. Sem push ou chamadas pagas. A matriz canônica permanece sem denominador atômico aprovado, portanto percentual e prazo globais continuam NOT_VERIFIED.
### Regressão integral em 48df81c

`npm test -- --maxWorkers=1 --reporter=dot` terminou exit 1, com 1217 aprovados, 7 ignorados e 2 falhas. Os testes de cancelamento de missão e síntese MCP passaram em duas reexecuções focadas, sem retry automático. A causa da diferença na suíte integral permanece NOT_VERIFIED. As mensagens de asserção foram ampliadas para diagnóstico em nova ocorrência. O gate integral segue FAIL até nova execução aprovada. Logs brutos locais em `dist/v41-regression-48df81c.log`. Nenhuma promoção de requisito ou publicação.
### Gate local de regressão aprovado — dd65b41

`npm test -- --maxWorkers=1 --reporter=dot` terminou exit 0 em 2272,56 s, com 158 arquivos aprovados, 2 ignorados, 1220 testes aprovados e 7 ignorados. Log local `dist/v41-regression-dd65b41.log`. `npm run typecheck` e `npm run lint` passaram, com avisos de lint preexistentes. O registro de projetos agora serializa escritores por caminho no processo e mantém o lock em disco entre processos. O roteamento adaptativo recusa inferência automática sem capacidades declaradas, com 15/15 testes focados aprovados. O tempo de espera da síntese local foi ajustado e recebeu teste de regressão. Os testes ignorados, a ausência de revisão independente e a paridade integral continuam pendentes de homologação. Nenhuma promoção automática da matriz ou publicação.
