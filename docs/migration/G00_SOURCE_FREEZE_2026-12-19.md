# G00 — congelamento de fontes e comparação inicial — 2026-12-19

## Escopo e proveniência

| Papel | Repositório/ref | Commit | Tree SHA-1 | Estado observado |
|---|---|---|---|---|
| Baseline de origem Parallax | `LMPrado-DZ23/parallax`, `main` (remote `origin/main`) | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa` | `git ls-remote` confirmou `HEAD` e `refs/heads/main`; 147 arquivos rastreados. |
| Destino ativo | Checkout `work/parallax-unification`, `codex/v41-parallax-integration` | `8d431417d46bc350cce8addaf9552b6593a90d49` | — | 41 commits à frente e 0 atrás de `origin/main`; 95 entradas locais (31 modificadas, 64 não rastreadas), todas preservadas. A ref de trabalho não está publicada. |
| Fonte DZ23 | `LMPrado-DZ23/dz23-subagents-universal-mcp`, `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `e57af3118057abea5895ce2ba11c075d3fc31009` | Cópia rasa local `work/source-dz23-current`, limpa; 150 arquivos rastreados. `git ls-remote` confirmou `HEAD` e `main`. |
| Fonte AI Bridge | `LMPrado-DZ23/ai-bridge`, `main` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216` | Cópia rasa local `work/source-ai-bridge-current`, limpa; 84 arquivos rastreados. `git ls-remote` confirmou `HEAD` e `main`. |

As cópias rasas foram criadas somente para inspeção. Nenhum checkout-fonte foi editado. A árvore de trabalho do Parallax contém trabalho local anterior e permanece intocada além das alterações registradas nesta branch. Não houve commit, push, publicação ou deploy.

## Integridade do kit V4.1

SHA-256 dos seis documentos canônicos lidos em `pre/outputs`:

| Documento | SHA-256 |
|---|---|
| `PARALLAX_DZ23_GOAL_MASTER_V4.1.txt` | `DD6B42EF99E7FF666C845E51038D0D2874B827D1595941950653D11DCC7299F7` |
| `PARALLAX_DZ23_PLANO_MASTER_V4.1.txt` | `166D124255DE0E9BA58D414AE1F7BAA68B154CD40B7ABDD225E993517DB07149` |
| `PARALLAX_DZ23_MATRIZ_V4.1.csv` | `0F93DC27E22AC1D323A7EF7D7809BC556ACE2895EB5414F20C0E0C3F136B9B0A` |
| `PARECERES_V4.1.csv` | `FE1B8EEC2376926B9250F0AE3391F22F1B3B32A58665A3ED96EFDC26A92E5B17` |
| `CHANGELOG_V4.1.txt` | `07DEC5C34684862D03FA8716FD21ABBE08FEB844BAECE0F639D6E3A12BF2A20E` |
| `VALIDACAO_DOCUMENTAL_V4.1.txt` | `B80B35527B8535E0BC14055FD760DC7EC346D0444BFE09624DE602D9B8865DCA` |

Os SHAs confirmam a identidade das cópias consultadas; não certificam conformidade de implementação.

## Comparação de caminhos entre fontes e cópias integradas

| Fonte | Arquivos rastreados na fonte | Idênticos por SHA-256 no destino integrado | Modificados | Ausentes | Arquivos adicionais na cópia integrada |
|---|---:|---:|---:|---:|---:|
| DZ23 → `integrations/agents-runtime` | 150 | 63 | 87 | 0 | 245 |
| AI Bridge → `integrations/provider-bridge` | 84 | 67 | 17 | 0 | 5 |

O teste de paridade é por caminho e hash de arquivo, não por equivalência semântica. Em particular, os 87 arquivos DZ23 e 17 arquivos AI Bridge modificados exigem rastreamento de funções e revisão de contratos. Presença de todo caminho-fonte reduz risco de omissão física, mas **não prova** que uma função se comporte da mesma forma, que a UI a exponha ou que clientes e instaladores reais a executem.

## Evidências reproduzidas neste checkpoint

- `git ls-remote` dos três remotes → Parallax `531cbf3`, DZ23 `57233db`, AI Bridge `e5a76e0`; sem alterar refs locais ou remotas.
- `npm run check:goal-sources` em `integrations/agents-runtime` → PASS, 3 snapshots normativos, zero divergências.
- `node scripts/verify-g00-plan10-ledger.mjs docs/specification/DZ23_PLANO_MASTER_V3.1_HARNESS_AGNOSTIC_10_DE_10.txt` → PASS de proveniência: 18 critérios e 18 registros, hash de texto/linha sem divergência; `acceptance_verified=false`.
- `node scripts/verify-g00-v32-master-index.mjs` → PASS estrutural de índice para 16 cláusulas; não aprova crosswalk nem execução.
- `node scripts/verify-g00-atomization-parity.mjs C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs` → PASS estrutural: 823 IDs das quatro fontes de auditoria, sem ausentes/inesperados/divergência de recomendação; crosswalk auxiliar dos 86 candidatos U09/U10/U12 consistente. O próprio verificador e os drafts classificam os relatórios como insumos analíticos, não aceitação semântica nem denominador.
- Matriz V4.1: 131 linhas e 131 IDs únicos; estado `NOT_VERIFIED` em todas; 0 preenchimentos de `ID atômico vinculado`.
- Duas tentativas de revisão independente por subagente foram recusadas pelo limite de threads. Nenhuma revisão independente deste checkpoint é alegada.

## Decisão de status

G00 permanece aberto. Os 127 IDs originais mais `DEST-01…DEST-04` continuam como índices de cobertura; 54 linhas provisórias, 823 IDs de relatórios-fonte e 829 candidatos de draft não substituem o denominador. Ainda faltam reconciliação cláusula a cláusula das fontes, perfis e aplicabilidade, disposições de cada candidato, destinos atômicos, revisão independente dos hashes finais e comparação funcional. Percentual oficial e ETA em dias permanecem `NOT_VERIFIED`; o produto não está `RELEASE_READY`.

Limites locais confirmados: a unidade não tem o drive `D:` da memória compartilhada; o linker `link.exe`/`cl.exe` e `vswhere` não estão instalados nos caminhos padrão. O workflow `.github/workflows/release.yml` declara `windows-latest` e os passos de build/smoke do addon; esta branch ainda não está remota, portanto não existe CI desta revisão.

## Continuação G00 — revalidação e hashes normativos (2026-12-20)

### Estado revalidado

- `git ls-remote` somente leitura confirmou que as refs remotas ainda apontam a: Parallax `531cbf335d30c52bcfa5a916e218dae119d68a97`, DZ23 `57233db61b4317b9678e217c326d8f7db9fbdb5f`, AI Bridge `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`. Os clones fonte locais estão limpos nesses SHAs, com 147, 150 e 84 caminhos rastreados, respectivamente. O destino segue em `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`, com mudanças pré-existentes não commitadas; não atribuir tais mudanças ao SHA.
- Os arquivos normativos V3 presentes no destino integrado têm bytes iguais aos hashes declarados no Plano V4.1: Plano V3.1 `164a71476f9f1a1c89205bcdc89cf976a56698df3fa235a729acb22242905d66`; GOAL V3.1 `981cdb3657f31aa5c49207084e32d1c7f322bfeaf190aeb4e055c3adb06521df`; Adendo V3.2 `aa9ad159e37e7386975acdd4913264d5f21128eb8cc64d4f50162a7a67874c2f`. `check:goal-sources` PASS (3 snapshots, 0 divergências); ledger PLAN10 PASS em proveniência, 18/18 vínculos e `acceptance_verified=false`; índice V3.2 PASS, 16 cláusulas. Esses passes não demonstram aceitação funcional.
- `DZ23_ADENDO_V3.1_DELEGACAO_REAL_ENTRE_CLIS.txt` (fonte auxiliar CLI-01…CLI-05) não foi encontrado em `Documents\Codex`, na pasta local de anexos do Codex, no checkout DZ23 congelado nem no destino integrado. A busca foi por caminhos/nome; o requisito dessa fonte auxiliar permanece `NOT_VERIFIED` e precisa ser recuperado de um artefato original autorizado para validar CLI-01…CLI-05 contra seu hash planejado `5fc913930cb81942740a7addf123c71de4775e7e72ab815b8235f35f4510634e`.
- A memória compartilhada D: continua indisponível. Revisões DeepSeek/Qwen não foram obtidas; nenhum provedor foi chamado porque o GOAL fixa teto incremental R$ 0,00 e a ferramenta local AI Bridge declara execução de agentes desativada. Não simular parecer nem enviar código a serviço pago.

### Comandos e resultados

- `git ls-remote <cada um dos três remotes> HEAD refs/heads/main` → PASS, SHAs acima, exit 0; somente leitura.
- `Get-FileHash -Algorithm SHA256` nos três snapshots normativos integrados e nos correspondentes `pre/outputs` quando presentes → os três hashes coincidem com o Plano. A cópia do Adendo V3.2 está no destino integrado; o arquivo não está em `pre/outputs`.
- `npm run check:goal-sources` (em `integrations/agents-runtime`) → PASS, `checked=3 mismatches=0`, exit 0.
- `node scripts/verify-g00-plan10-ledger.mjs docs/specification/DZ23_PLANO_MASTER_V3.1_HARNESS_AGNOSTIC_10_DE_10.txt` → PASS de proveniência, `acceptance_verified=false`, exit 0.
- `node scripts/verify-g00-v32-master-index.mjs` → PASS estrutural, `clauses=16`, exit 0.

### Estado e próximo passo

G00 permanece aberto: a fonte auxiliar CLI-01…CLI-05 está ausente, a atomização semântica completa ainda não está homologada por revisores independentes, e as revisões multimodelo exigidas seguem pendentes. Matriz V4.1 permanece 131 IDs únicos, todos `NOT_VERIFIED`; progresso oficial 0/131. Próximo passo local: continuar reconciliação por trilha com as fontes disponíveis e não promover IDs; recuperar a fonte auxiliar somente de artefato original, sem reconstruí-la de memória.
## Revalidação dos SHAs de origem durante a continuação — 2026-12-19

- `git ls-remote origin HEAD refs/heads/main` confirmou novamente: Parallax `531cbf335d30c52bcfa5a916e218dae119d68a97`; DZ23 `57233db61b4317b9678e217c326d8f7db9fbdb5f`; AI Bridge `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`. Os checkouts limpos `work/source-dz23-current` e `work/source-ai-bridge-current` apontam aos mesmos SHAs e permanecem limpos.
- Destino continua `codex/v41-parallax-integration` em `8d431417d46bc350cce8addaf9552b6593a90d49`, `origin/main...HEAD = 0 41`; 107 entradas modificadas/não rastreadas no worktree, todas preservadas. A worktree DZ23 G03 separada contém mudanças locais e não foi usada como baseline limpa.
- Estes dados atualizam apenas a observação temporal do congelamento; não fecham a reconciliação semântica nem promovem G00. A matriz permanece 131/131 `NOT_VERIFIED`.
## Baseline limpo adicional Parallax — 2026-12-19

- Criado worktree detached somente leitura para o SHA Parallax `531cbf335d30c52bcfa5a916e218dae119d68a97` em `pre/work/source-parallax-main-clean`; `git status --porcelain` vazio, tree `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa`, 147 arquivos rastreados. O worktree ativo permaneceu na branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`, com 107 entradas locais preservadas.
- Revalidados em cópias limpas: DZ23 SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f`, tree `e57af3118057abea5895ce2ba11c075d3fc31009`, 150 arquivos; AI Bridge SHA `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, tree `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216`, 84 arquivos. Ambas com `git status --porcelain` vazio. Esta prova complementa o congelamento de hashes; não satisfaz reconciliação semântica, preservação independente dos 127 IDs V4.0 nem revisão de auditor.

## Revalidação read-only dos remotos e snapshots limpos — 2026-12-20

- `git ls-remote <repo> HEAD refs/heads/main` confirmou que os três remotos continuam nos SHAs congelados: Parallax `531cbf335d30c52bcfa5a916e218dae119d68a97`, DZ23 `57233db61b4317b9678e217c326d8f7db9fbdb5f`, AI Bridge `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`.
- `git rev-parse HEAD; git show -s --format=%T HEAD; git status --porcelain=v1` nas três cópias limpas confirmou os mesmos commits/trees documentados acima e estado limpo.
- Busca read-only direcionada por `.csv`, `.xlsx`, `.zip`, `.7z` e `.rar`, em `pre`, `Downloads` e `.codex/attachments`, por nomes contendo matriz/matrix/Parallax/DZ23 não encontrou cópia da matriz V4.0 de 127 IDs. O escopo não prova ausência em locais fora dessas raízes; a fonte histórica dos 127 IDs continua `NOT_VERIFIED` e não foi reconstruída.
- A matriz V4.1 foi lida com delimitador `;`: 131 linhas, 131 IDs únicos, 36 colunas; os 131 valores de `Estado V4` são `NOT_VERIFIED` e os vínculos de `ID atômico vinculado` permanecem vazios. Nenhum denominador foi alterado.

## Busca pela matriz V4.0 de origem citada na validação — 2026-12-19

- A validação documental V4.1 afirma que a matriz V4.0 avulsa coincide com bytes de um ZIP de origem e que continha 127 IDs/21 colunas, mas não registra o nome/caminho desse ZIP nem os IDs no texto disponível.
- Busca read-only por CSVs e arquivos `.zip`, `.7z` e `.rar` em `C:\Users\lmpra\Documents\Codex\2026-12-09\pre` e `C:\Users\lmpra\Downloads`: nenhum ZIP/7z/RAR foi encontrado no escopo do task `pre`; no Downloads apareceu apenas `useSend-main.zip`, sem relação demonstrada. CSVs relevantes encontrados no escopo incluem a matriz V4.1 e `PARECERES_V4.1.csv`; nenhuma matriz V4.0.
- Os dois documentos textuais V4.0 (`PARALLAX_GOAL_MASTER_V4.0_EXECUCAO_UNIFICADA_10_DE_10.txt` e `PARALLAX_PLANO_MASTER_V4.0_INTEGRADO_10_DE_10.txt`) existem, mas não contêm por si só um CSV com os 127 IDs. Assim, a afirmação de preservação integral dos 127 permanece `NOT_VERIFIED`; não reconstruir ou presumir o conjunto por título.
- Estado: G00 continua aberto. Próxima etapa em paralelo: reconciliar cláusulas funcionais presentes nos três snapshots limpos contra todas as 131 linhas V4.1 e registrar lacunas, sem promover a matriz nem substituir o conjunto original ausente.

## Revalidação do ambiente do checkout ativo — 2026-12-20

- `Get-Item node_modules` confirmou que o checkout ativo não possui uma árvore de dependências própria: é um Junction para `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`.
- O ambiente de execução observado é Node `v26.13.1`, npm `11.20.0`. `npm ls --depth=0 --json` saiu 0, mas expôs 515 entradas superiores e 484 marcadas `extraneous`; isso confirma que a árvore vem de outro conjunto de dependências e não corresponde estruturalmente à instalação limpa desta revisão. A equivalência de todos os pacotes usados contra `package-lock.json` é `NOT_VERIFIED`.
- Não foi executado `npm ci` nem alterado o Junction, para preservar o outro checkout. Instalação isolada e reexecução de gates dependem de autorização conforme o AGENTS.md fornecido pelo proprietário. Os comandos de build/lint/testes anteriores deste checkout permanecem evidência de execução local com ambiente compartilhado, não homologação reproduzível do Parallax V4.1.
- Consequência de G00: revalidar build, testes e pacote com dependências isoladas deste lockfile; conservar os resultados anteriores como histórico, sem apagá-los nem tratá-los como prova limpa. Isso não modifica SHAs de origem nem fecha G00.

## Auditoria do checkout ativo e capacidades observadas — 2026-12-20

- Três subagentes distintos fizeram revisão read-only de fatias disjuntas (Parallax core, agents-runtime, AI Bridge). Nenhum executou testes nessa auditoria, editou código ou encontrou base para promover qualquer linha da matriz canônica. A marcação `NOT_VERIFIED` e todos os 131 vínculos atômicos pendentes foram preservados.
- Candidatos para reconciliação parcial: `INT-04` tem catálogo e testes de descoberta (não provam path/version troca, autenticação ou execução); `U07` tem transporte/gateway coberto por fixtures (não prova rota autenticada real); `U11` tem testes focados de restart/redrive, mas a última suíte integral ficou FAIL; `INT-10` tem testes offline do contrato MCP, sem host/CLI real. Destinos `DEST-01..04`, `H13`, `G10/H15`, `PLAN10-02/03` continuam sem prova ponta a ponta suficiente. São pistas documentais, não vínculos atômicos canônicos.
- A instância local conectada `mcp__ai_bridge` foi consultada somente em health e descoberta: bridge `1.0.0`, Win32, `execution_enabled=false`; inventário `total=30`, `discovered=17`, `unavailable=12`, `executable=0`. Nenhum job foi submetido. Isso comprova somente a descoberta exposta por uma instância ambiental separada, não execução pelo checkout Parallax; ver `docs/migration/evidence/AI_BRIDGE_LOCAL_MCP_DISCOVERY_2026-12-20.md`.
- Consequência: a integração precisa provar a execução/admissão real de CLI e revisão independente, enquanto perfis instalados, autenticação e suporte a tarefa permanecem estados separados. Nenhuma matriz/denominador/estado V4.1 foi alterado.

## Busca complementar da matriz V4.0 no Google Drive — 2026-12-20

- Pesquisa somente leitura no Drive conectado, sem baixar nem alterar arquivos, com consultas `PARALLAX DZ23 MATRIZ V4.0`, `Parallax matriz 127 requisitos V4.0`, `DZ23 PLANO MASTER V4.1 matriz origem`, `PARALLAX MATRIZ`, `MATRIZ V4.0`, `matriz V4`, `PARALLAX V4.1`, `PARALLAX_DZ23`, `unificação Parallax DZ23` e `MATRIZ PARALLAX`.
- Nenhuma consulta retornou uma matriz Parallax V4.0. Uma consulta ampla retornou documentos antigos `PROMPT_MASTER` e avaliações DZ23, mas seus metadados não identificam a matriz de 127 IDs nem provam sua equivalência; não foram usados para reconstruir o conjunto.
- Resultado limita-se ao Drive acessível e às consultas listadas; não prova ausência em outros drives, contas ou nomes não relacionados. A fonte histórica e a preservação independente dos 127 IDs continuam `NOT_VERIFIED`. Não alterar o denominador nem promover G00 por esta busca.

## Leitura estruturada da matriz V4.1 e correção da observação de parsing — 2026-12-20

- Uma auditoria read-only paralela afirmou que uma leitura automática encontrou 131 registros, mas somente duas colunas. Revalidei o CSV canônico `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv` com `Import-Csv -Delimiter ';' -Encoding utf8`: cabeçalho com 35 separadores, 36 colunas reconhecidas, 131 registros, 131 IDs `ID` únicos, `Estado V4` = `NOT_VERIFIED` em 131/131, `ID atômico vinculado` preenchido em 0/131 e `Vínculo atômico` preenchido em 131/131 (valores candidatos, não aprovação).
- Portanto, a observação de duas colunas não foi reproduzida e não deve ser usada como diagnóstico do arquivo. A contagem/estrutura de 131 × 36 é confirmada; o conteúdo histórico dos 127 IDs V4.0 segue NOT_VERIFIED porque o CSV/ZIP V4.0 fonte não foi encontrado.
- Não alterei o CSV nem o denominador. G00 permanece aberto até recuperar a origem dos 127 IDs e completar a reconciliação cláusula→ID→critério→evidência e revisão independente.

## Continuação local após suíte integrada — 2026-12-20

- Busca dirigida em `Downloads` e `Documents\Codex` por `PARALLAX.*MATRIZ`, `MATRIZ.*PARALLAX`, `MATRIZ_V4.0` e CSV/TXT/ZIP/7z encontrou apenas `pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv`. Os dois textos V4.0 existentes descrevem G00–G11, U01–U24 e referências D/N, mas não enumeram os 127 IDs. O crosswalk histórico exato continua NOT_VERIFIED; não foi reconstruído por inferência.
- Revisão independente estática mapeou U02/U03/U07/U08/U09/U10/U11/U13/U16, G01/G02/G04/G05/G08/G09 aos módulos atuais e concluiu que a presença de código/testes locais não satisfaz a evidência ponta a ponta. A sugestão seguinte foi verificar `mission_list` entre UI e MCP com o mesmo projeto autorizado e uma recusa fora do escopo. Isso é uma fatia candidata, ainda não um requisito verificado.
- Revisor estático apontou duplicação da declaração do catálogo CLI e acoplamento da versão ACP. A declaração Parallax agora reexporta o tipo e o catálogo do runtime; `acp-session.test.js` agora exige igualdade entre `SERVER_VERSION` e `package.json.version`. `npm run typecheck` e teste ACP focado passaram. O comentário sobre o reexport do monorepo não demonstrou falha no bundle: o runtime distribuído inicia em `integrations/agents-runtime/src/index.js`; teste de consumidor TypeScript instalado/externo continua NOT_VERIFIED.
- `npm test` Parallax → 59 arquivos, 507 PASS, 1 skip; `python -m pytest tests -q --basetemp ...` AI Bridge → 279 PASS; `npm run check:goal-sources` → 3 snapshots, 0 divergências. A suíte runtime integral antes do teste de versão passou 975/1004 (29 skips); o teste novo passou isoladamente 21/21. A suíte integral runtime não foi rerodada após esse teste pequeno.
- A matriz canônica permanece **131 IDs, 36 colunas, 131 `NOT_VERIFIED`, 0 vínculos atômicos preenchidos**. Estes resultados não fecham G00 nem promovem estados. Não houve commit, push, chamada a provedor, instalação ou publicação.

## Revalidação G00 — crosswalk de arquivos rastreados e correção do critério (2026-12-20)

- Fontes limpas fixadas: Parallax main `531cbf335d30c52bcfa5a916e218dae119d68a97`; DZ23 main `57233db61b4317b9678e217c326d8f7db9fbdb5f`; AI Bridge main `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`. Snapshot adicional DZ23 `codex/goal-v3.1-g03`: `2a2c8085b7e41a52154f54d48647158780845191`, limpo e shallow.
- Crosswalk por caminho relativo dos arquivos rastreados, comparando SHA-256 de origem com a pasta integrada correspondente (é somente comparação de bytes, não de comportamento): Parallax 147 origem = 127 idênticos + 20 alterados + 0 ausentes; DZ23 G03 363 = 299 idênticos + 64 alterados + 0 ausentes; DZ23 main 150 = 62 idênticos + 88 alterados + 0 ausentes; AI Bridge main 84 = 65 idênticos + 19 alterados + 0 ausentes. O destino Parallax possui outros caminhos rastreados além da origem Parallax, incluindo runtime e bridge integrados. Nenhum número equivale a paridade funcional.
- O snapshot G03 é shallow; não há base histórica suficiente para um diff confiável com main. Não alegar que os 64 arquivos diferentes são regressões, avanços ou equivalências sem comparação semântica e histórica.
- Corrigido na matriz V4.1 o critério G00 para nomear os três repositórios (Parallax, DZ23 Subagents e AI Bridge), em vez de “dois checkouts”. A correção não acrescenta/remove IDs nem colunas. Hash SHA-256 da matriz corrigida: `02268E6FC2ABD7B1AE0D2E3B914A00A56011BD30B2CF1DC2138C9CBB1A71557A`.
- Validação estrutural após a correção: 131 linhas de requisito, 131 IDs únicos, 36 colunas, 131 estados `NOT_VERIFIED`. Nenhum ID foi promovido; G00 segue aberto. Parecer independente permanece pendente; duas novas tentativas de spawn foram recusadas por limite de threads, sem revisão recebida.
## Aditamento de requisito ROUTE-01 — 2026-12-20

- O proprietário pediu roteamento adaptativo por complexidade e custo para APIs/OAuth e CLIs executoras/revisoras, incluindo executor e auditor independente.
- A busca na matriz anterior (131 IDs) não encontrou critério de complexidade, seleção do mais barato apto ou aplicação conjunta a inferência e CLI. Incluído `ROUTE-01` como MUST sem editar nem remover qualquer ID prévio. Especificação: `outputs/PARALLAX_V41_ADENDO_ROTEAMENTO_COMPLEXIDADE.txt`.
- A validação após adição confirmou 132 requisitos, 132 IDs únicos e 36 colunas. Os 132 estão `NOT_VERIFIED`. Progresso funcional recalculado: 0/132 (0%).
- Essa alteração registra o requisito; não implementa roteamento nem comprova economia. A implementação permanece trabalho aberto sob G05/G07/G08/G09/G11, com testes e revisão independente necessários.
## Revalidação do freeze de fontes e kit documental — 2026-12-21

### Repositórios e árvores limpas de origem

- `git ls-remote https://github.com/LMPrado-DZ23/parallax.git HEAD refs/heads/main` — PASS, ambas `531cbf335d30c52bcfa5a916e218dae119d68a97`.
- `git ls-remote https://github.com/LMPrado-DZ23/dz23-subagents-universal-mcp.git HEAD refs/heads/main` — PASS, ambas `57233db61b4317b9678e217c326d8f7db9fbdb5f`.
- `git ls-remote https://github.com/LMPrado-DZ23/ai-bridge.git HEAD refs/heads/main` — PASS, ambas `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`.
- Snapshots locais revalidados: Parallax clean detached no SHA `531cbf335d30c52bcfa5a916e218dae119d68a97`; DZ23 clean `main` no SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f`; AI Bridge clean `main` no SHA `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`. O snapshot separado `source-dz23-goal-g03-snapshot` está em `2a2c8085b7e41a52154f54d48647158780845191`, branch `codex/goal-v3.1-g03`, preservado e não usado como baseline atual.
- Destino ativo permanece `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. O worktree é extenso e dirty; o SHA identifica somente HEAD e não inclui as alterações locais. Sem commit ou push.

### Hashes do kit presente em `pre/outputs`

- Plano V4.1: `166D124255DE0E9BA58D414AE1F7BAA68B154CD40B7ABDD225E993517DB07149`.
- GOAL V4.1: `DD6B42EF99E7FF666C845E51038D0D2874B827D1595941950653D11DCC7299F7`.
- Matriz V4.1 atual: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`; 132 registros, 132 IDs únicos e 36 colunas. Todos os estados continuam `NOT_VERIFIED`; todos os vínculos atômicos permanecem pendentes. ROUTE-01 segue `PENDENTE_G00`.
- Pareceres: `FE1B8EEC2376926B9250F0AE3391F22F1B3B32A58665A3ED96EFDC26A92E5B17`.
- Changelog atual: `D3748CCDD4C7CBF34948EFBFC0A10C566BA520EC9E8F837E9DF0FCFE8A8B728B`.
- Validação documental atual: `F2C5FE3C2B55A10700008AB6DEC8FABA027CEF22305579AE82E2CE744E7FA620`.
- CHANGELOG e VALIDAÇÃO continham, cada um, exatamente um byte NUL no campo que apresenta o SHA da matriz. A matriz comprovou que o primeiro dígito esperado é `0`; foi substituído somente esse byte NUL por ASCII `0`, mantendo tamanho e todos os outros bytes. Ambos agora contêm o SHA atual da matriz e têm zero NUL. As mudanças estão fora do repositório Parallax e não foram commitadas.

### Divergências ainda abertas

- `outputs/baseline_manifest.json` continua deliberadamente `IN_PROGRESS_NOT_FROZEN`; seus hashes documentais ainda apontam para captura anterior, inclusive matriz com 131 IDs, e o estado de worktree registrado não corresponde ao extenso worktree atual. Não o regravei parcialmente: requer novo snapshot íntegro de todas as árvores, estado/staged/untracked e hashes do kit.
- O conjunto histórico dos 127 IDs V4.0 ainda não foi comparado com a matriz V4.1. Os quatro `DEST-01…DEST-04` e `ROUTE-01` existem, mas isso não prova preservação independente do conjunto original.
- Revisões DeepSeek/Qwen não foram obtidas; a instância AI Bridge registrada no freeze tem execução de agentes desativada. A tentativa de subagente neste turno foi recusada por limite de threads. Nenhum parecer foi inventado.
- Portanto G00 segue `NOT_VERIFIED`, e nenhum ID da matriz foi promovido. Próximo passo G00: capturar manifesto íntegro com scripts disponíveis e continuar crosswalk semântico das três origens; preservar o trabalho atual e não sincronizar nem publicar.

## Revisões independentes após liberar threads concluídas — 2026-12-21

- As seis threads anteriores foram confirmadas concluídas e encerradas para liberar slots. Depois disso foram iniciadas duas auditorias read-only disjuntas.
- Auditoria ACP (`Curie the 3rd`) retornou parecer técnico: fluxo adaptativo integrado parcialmente; achados centrais são identidade/custo de perfil apenas declarados, escalada ACP ainda ausente e contexto inicial isolado do reviewer não comprovado. O auditor não alegou chamada de CLI/provedor.
- Auditoria documental (thread separada) retornou somente a recusa improcedente sobre sistemas eleitorais. Ela não analisou G00; resultado descartado, sem inferência de status e sem usar como aprovação/reprovação documental.
- DeepSeek e Qwen: continuam sem parecer. A instância local AI Bridge registrada no freeze tinha execução desabilitada. Não houve gasto, chamada de provedor ou envio de código a esses serviços.
- Estado de ROUTE-01 não muda: `NOT_VERIFIED`, 132 IDs no denominador. Próxima lacuna de implementação é escalada ACP limitada com persistência de evidência/efeito e contexto review isolado; não declarar identidade real diversa baseada apenas em declaração.

## Inventário local de capacidade para pareceres DeepSeek/Qwen — 2026-12-21

- `mcp__dz23_subagents__account_status({refresh:true})` — PASS, consulta de estado local sem geração: Qwen Code instalado, mas sem login de conta nesta captura; DeepSeek não aparece como CLI de conta verificado na lista. Codex aparece logado, mas não substitui o modelo/revisor exigido.
- `mcp__dz23_subagents__provider_inventory({})` — PASS, inventário de configuração sem chamadas de rede/provedor: existem entradas DeepSeek API e Qwen token-plan configuradas; suas classificações retornadas não garantem custo zero. Nenhum valor de chave foi retornado ou gravado neste relatório.
- Como o GOAL atual proíbe gastos adicionais, nenhum `delegate`, `consensus`, `verify_model` ou chamada de inferência foi feita. DeepSeek e Qwen continuam sem parecer da versão atual dos documentos.
- A conclusão é apenas disponibilidade/configuração: não prova que a autenticação funciona, nem preço zero. Rever somente quando houver mecanismo de custo efetivamente zero e contexto autorizado.

## Checkpoint G00 — revalidação canônica e inventários independentes (2026-12-21)

### Estado Git atual confirmado

- Destino: `work/parallax-unification`, `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`, upstream `origin/main`; merge-base/origin/main `531cbf335d30c52bcfa5a916e218dae119d68a97`, delta `origin/main...HEAD = 0 41`; worktree tem 234 entradas staged/unstaged/untracked. Não alterei nem limpei essas entradas. A branch continua local.
- Baseline Parallax limpo: `work/source-parallax-main-clean`, detached HEAD `531cbf335d30c52bcfa5a916e218dae119d68a97`, igual a `origin/main`, status vazio.
- Origem DZ23 limpa: `work/source-dz23-current`, branch `main`, HEAD `57233db61b4317b9678e217c326d8f7db9fbdb5f`, igual a `origin/main`, status vazio.
- Origem AI Bridge limpa: `work/source-ai-bridge-current`, branch `main`, HEAD `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, igual a `origin/main`, status vazio.
- Reconfirmação read-only com `git ls-remote <origin> HEAD refs/heads/main` retornou exatamente estes SHAs para os três repositórios. A worktree do destino não é cópia limpa: seu HEAD cobre os commits publicados até Parallax `531cbf3` mais 41 commits locais, além das 234 entradas não commitadas.
- Snapshot JSON novo fora do checkout: `outputs/baseline_manifest_2026-12-21.json`, SHA-256 `23167BECE5B792C505EB8E74525E3FE4E3265D42E2335610643E27038616AA24`. Estado declarado `IN_PROGRESS_NOT_FROZEN`; inclui SHAs, estado Git, hashes do kit e contagem da matriz. Preserva o manifesto anterior em vez de substituí-lo.

### Inventário read-only independente das origens

- Parallax (`531cbf3`): Electron/React/Vite, conversa multi-provider/streaming, sessões/grupos, comparação, OAuth, execução CLI, MCP, modo servidor/web, attachments, redaction/encrypted storage, ZIP e distribuição desktop. Revisor mapeou funções e nomes de testes; não executou testes nesta auditoria. OAuth, chamadas de modelos, CLIs, UI visual, build/instalador continuam fora da evidência ao vivo.
- DZ23 (`57233db`): contrato MCP stdio/HTTP, autenticação/escopos/rate limit, delegação/swarm/consenso/roteamento/budget, missões DAG e recuperação, memória/journal/locks, workspace/Git read-only, provedores API e CLIs, CLI operacional e sandbox/dashboard. Evidência identificada nos caminhos/testes de origem, sem execução nesta auditoria. A origem declara limites como falta de multitenancy e ausência de OAuth 2.1/OIDC no HTTP.
- AI Bridge (`e5a76e0`): catálogo de provedores, OAuth/refresh/PKCE, descoberta, proxy OpenAI/Anthropic e SSE, roteamento/fallback, configurações de Claude Code/Desktop e Codex Desktop, UI/IPC e empacotamento. Os testes inspecionados são principalmente fixtures e simulam upstreams; sem login ou endpoint vivo nesta auditoria. Não foi identificada implementação de runtime MCP/agentes geral. O README declara MIT, porém a árvore rastreada não contém arquivo LICENSE — lacuna a resolver antes da distribuição de código dessa origem.
- Distinção arquitetural confirmada pelo inventário: AI Bridge tem conectividade de inferência e configuração de destinos; isso não é equivalente à execução/orquestração MCP do DZ23. O Parallax é a origem da identidade/interface única e tem capacidades próprias que também precisam constar na paridade.

### Comandos e resultados desta continuação

- `git ls-remote` dos três repositórios, refs `HEAD`/`refs/heads/main` — PASS, SHAs acima, exit 0.
- `node integrations/agents-runtime/scripts/verify-g00-plan10-ledger.mjs integrations/agents-runtime/docs/specification/DZ23_PLANO_MASTER_V3.1_HARNESS_AGNOSTIC_10_DE_10.txt` — PASS estrutural de proveniência; 18 source items/backlinks/gate records, `acceptance_verified=false`, exit 0.
- Suites Parallax integrada em `8d43141`: 63 arquivos, 547 pass, 1 skip, exit 0; executada antes das últimas mudanças apenas em JS do runtime.
- Suite completa runtime integrada: 1058 testes, 1028 pass, 0 fail, 30 skip, exit 0; execução começou antes da última mudança de binding de evidência, portanto não é prova full-suite pós-correção.
- Regressão final depois da correção de vínculo de rota: 4 arquivos runtime, 52 pass, 0 fail, 0 skip, exit 0. Revisão independente read-only confirmou este escopo específico, sem falha concreta restante no vínculo.
- A suite completa da origem DZ23 está em execução na sessão local iniciada com `node --test --test-reporter=dot`; ainda sem resultado final neste checkpoint. Parallax origem e AI Bridge origem não foram testados: o clone Parallax não tem `node_modules`, o checkout Bridge não tem ambiente `.venv`; não instalei dependências.

### Situação documental e lacunas de G00

- Matriz V4.1 atual: 132 linhas de dados, 132 IDs únicos, 36 colunas, 132 `NOT_VERIFIED`; SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`. Este estado inclui ROUTE-01 e não coincide com snapshots antigos que registravam 131; o manifesto novo reflete 132. Nenhum requisito foi promovido.
- SHA-256 da evidência ROUTE-01 após registrar testes/revisão: `D99DB2329D39EE3E208A1A47A85DBA905F8832011F93DBCD4980BEF1EEF2F591`.
- Os três inventários independentes descrevem origens. O crosswalk função-origem → módulo integrado → teste para cada origem ainda está em execução; presença física dos caminhos não será aceita como paridade.
- A preservação do conjunto dos 127 IDs V4.0 ainda precisa de comparação independente com o artefato V4.0 original; manifesto e relatório anteriores registram essa lacuna. Pareceres DeepSeek/Qwen V4.1 também continuam pendentes.
- G00 permanece `NOT_VERIFIED`; nenhum gate funcional muda por este inventário. Próximo passo: integrar os três crosswalks, resolver lacunas de licença/funcionalidade e atualizar a evidência de G00 sem tocar na matriz até satisfazer critérios atômicos e revisão exigida.

## Atualização de execução de testes fonte/worktree e observação de dependências — 2026-12-21

- A suite completa da origem DZ23, sob ambiente de credenciais sanitizado por processo, concluiu PASS: 293 testes, exit 0; `git status` permaneceu limpo. A falha anterior foi determinística e ambiental: `test/advanced.test.js` limpa `GROQ_API_KEY`, mas a fixture original não limpa `TOGETHER_API_KEY`; a variável herdada prevaleceu sobre `TogetherAIAPI_KEY`. A integração já cobre a remoção/restauração dos dois nomes.
- A suite completa da origem AI Bridge, sob ambiente de credenciais sanitizado e `--basetemp` fora da árvore, concluiu PASS: 227 passed, exit 0; `git status` permaneceu limpo. O teste não fez chamadas externas.
- O teste Vitest de origem Parallax foi tentado com o config idêntico por SHA e root da árvore-fonte: 18 arquivos/211 testes passaram e 1 foi ignorado; 7 arquivos falharam antes de coletar testes por dependências não resolvidas no root fonte sem `node_modules`. Nenhuma dependência foi instalada e nenhuma pasta foi alterada para contornar a resolução. Suite de origem completa segue `NOT_VERIFIED`.
- A suite completa do destino Parallax foi novamente executada após as correções atuais, com cwd/root explicitamente na worktree `work/parallax-unification`: PASS, 63 arquivos, 547 pass, 1 skip, exit 0. O binário Vitest veio de um junction para `Documents\Codex\dyad\parallax-inventory\node_modules`; config/testes consultados foram da worktree Parallax. Entre os 706 caminhos `node_modules` registrados nos dois locks, foram comparadas versões e integrities: zero diferenças; 114 pacotes opcionais por plataforma não estão fisicamente instalados e zero pacotes obrigatórios estão ausentes. O conteúdo físico de cada pacote não foi rehashado.
- Durante a primeira execução da suite fonte DZ23, o log de falha incluiu valor de formato de credencial vindo de `TOGETHER_API_KEY`; não houve chamada externa. O valor não é repetido neste artefato. Rotacionar a chave se o log tiver sido exposto fora desta sessão.
- O teste integral do runtime destino (1028 pass/30 skips) iniciou antes da última correção de validação de rota; somente 52 testes focados foram repetidos após a correção. Full-suite pós-correção do runtime permanece `NOT_RUN`.
- Nenhum desses resultados promove IDs. A matriz segue 132 `NOT_VERIFIED` e G00 continua aberto.

## Revalidação somente leitura das refs congeladas — 2026-12-21

- Parallax: cópia `work/source-parallax-main-clean` em commit
  `531cbf335d30c52bcfa5a916e218dae119d68a97`, tree
  `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa`, status limpo; `git ls-remote`
  confirmou `HEAD` e `refs/heads/main` no mesmo commit.
- DZ23: cópia `work/source-dz23-current` em commit
  `57233db61b4317b9678e217c326d8f7db9fbdb5f`, tree
  `e57af3118057abea5895ce2ba11c075d3fc31009`, status limpo; `git ls-remote`
  confirmou `HEAD` e `refs/heads/main` no mesmo commit.
- AI Bridge: cópia `work/source-ai-bridge-current` em commit
  `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, tree
  `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216`, status limpo; `git ls-remote`
  confirmou `HEAD` e `refs/heads/main` no mesmo commit.
- Comandos read-only executados em cada cópia: `git rev-parse HEAD`,
  `git rev-parse 'HEAD^{tree}'`, `git status --porcelain`; remoto:
  `git ls-remote <repo> HEAD refs/heads/main`. Todos exit 0.
- Esta revalidação confirma que os SHAs de origem documentados continuam atuais.
  Não fecha o crosswalk semântico, licenças, provas funcionais ou revisão
  independente; G00 permanece aberto e a matriz canônica permanece 132/132
  `NOT_VERIFIED`.

## Evidência adicional de reconciliação global MCP — 2026-12-21

- Implementação local de abertura e decisão de reconciliação global registrada em `docs/migration/evidence/G01_MCP_SYSTEM_BUDGET_RECONCILIATION_2026-12-21.md`.
- MCP/bridge/host: 46 testes em 4 arquivos PASS; typecheck, build e `git diff --check` PASS. `npm run check:goal-sources` confirmou 3 snapshots sem divergência.
- Integração com cliente externo, confirmação Electron interativa, pessoas distintas e mutação de reserva real continuam NOT_VERIFIED. Nenhum ID da matriz foi promovido.

## Evidência adicional — abertura/decisão de reconciliação de tarefa via MCP — 2026-12-21

- Artefato: `docs/migration/evidence/G01_MCP_MISSION_RECONCILIATION_OPEN_DECIDE_2026-12-21.md`.
- MCP público/bridge/host e runtime local: 47/47 + 42/42 testes PASS; typecheck/build/diff-check PASS. Somente `confirmed_not_applied` está exposto para decisão.
- Redrive faturável não foi exposto nesta fatia. Cliente MCP externo e UI Electron interativa permanecem NOT_VERIFIED. Sem alteração de status da matriz; 132 requisitos continuam NOT_VERIFIED.

## Evidência adicional — apagamento de memória via MCP público — 2026-12-21

- Artefato: `docs/migration/evidence/G01_MCP_MEMORY_ERASURE_2026-12-21.md`.
- Contrato MCP/bridge/host e runtime: 48/48 + 27/27 testes PASS; typecheck/build/diff-check PASS.
- A confirmação nativa não foi exercitada em Electron aberto; nenhum dado real foi apagado. Challenge/erasure e backup foram testados em stores temporários. Sem alteração da matriz; 132 requisitos seguem NOT_VERIFIED.

## Correção de evidência — composição Electron do apagamento MCP — 2026-12-21

- Revalidei a integração e encontrei que os testes anteriores não cobriam a main Electron. Acrescentei os grants dedicados e o caminho nativo de consentimento em `src/main/index.ts`, com prévia fresca e bloqueio antes da confirmação.
- Evidência pós-correção: typecheck PASS, quatro arquivos Vitest 48/48 PASS, build PASS, `git diff --check` PASS. UI aberta/cliente externo seguem NOT_VERIFIED; sem exclusão real e sem alteração da matriz.

## Evidência adicional — redrive de tarefas via MCP — 2026-12-21

- Artefato: `docs/migration/evidence/G01_MCP_MISSION_TASK_REDRIVE_2026-12-21.md`.
- Redrive de reconciliação e de DLQ expostos como ações one-shot com grant específico e consentimento nativo. MCP/host/bridge: 49/49 testes; runtime reconciliação + DLQ: 56/56; typecheck e build PASS.
- Sem chamadas reais a provedor. Homologação visual Electron, cliente externo e independência humana de revisão permanecem NOT_VERIFIED. Sem alteração da matriz (132 NOT_VERIFIED).

## Revalidação G00 do kit, refs e worktree atual — 2026-12-22

O destino está em `codex/v41-parallax-integration`, HEAD `18b4669f04e77f452256b41321986fb3c3cf51ed`, 46 commits à frente da origem remota; nenhuma atualização foi enviada. A worktree está suja: `git status --porcelain=v1 --untracked-files=all` retornou 2.869 registros (16 staged, 89 unstaged, 2.764 untracked). O hash do texto de status capturado antes de anexar esta evidência é `2f55b3be74193d44c38d51c8edd980b130081076ecbb1cbe6eb84d8c78baa5ef`. Preservar integralmente as alterações.

As refs remotas somente leitura permanecem Parallax `531cbf335d30c52bcfa5a916e218dae119d68a97`, DZ23 `57233db61b4317b9678e217c326d8f7db9fbdb5f` e AI Bridge `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`. O kit V4.1 atual foi re-hashado; o relatório detalhado e os seis hashes estão em `docs/migration/evidence/G00_CURRENT_WORKTREE_MATRIX_RECONCILIATION_2026-12-22.md`.

A matriz atual tem 132 IDs únicos, 36 colunas, 132 `NOT_VERIFIED` e zero vínculos atômicos; SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`. A contagem bruta é 0/132, porém o percentual oficial segue `NOT_VERIFIED`, conforme GOAL §150/§499, até reconciliar e congelar o denominador atômico. Registros antigos de 0/131 e HEAD `8d431417…` não representam a worktree atual e serão corrigidos no checkpoint mais recente. DeepSeek/Qwen REV-01 seguem `PENDENTE_NOT_EXECUTADA`. A estimativa anterior de 20–40 dias úteis foi retirada por falta de base de cronograma; ETA oficial permanece `NOT_VERIFIED`.
