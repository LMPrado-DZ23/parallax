# V3.2 §16 — missão inicial e universalidade do produto (G00 draft)

**Status:** análise de fonte e crosswalk candidato; não canônico, incompleto, `NOT_VERIFIED`. Não fecha a semântica de G00, aplicabilidade, aceite nem denominador.

## Proveniência

| Fonte | Âncora | SHA-256 observado | Escopo |
|---|---|---|---|
| Adendo V3.2 versionado | §16, `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:50–51` | `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F` | Fonte da cláusula. Hash da cláusula lógica: `746524e0606b6b463db68a772a605031fa74b18754d773a4a293418e7de09d79`. |
| Plan Master V3.1 versionado | §1 line 7; G01 line 18; U01 lines 31–32; U02 lines 34–35; U03 lines 37–38; U06 lines 46–47; U23 line 90 | `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66` | Snapshot de fonte, não prova de implementação. |
| GOAL Master V3.1 versionado | §10 line 45 | `981CDB3657F31AA5C49207084E32D1C7F322BFEAF190AEB4E055C3ADB06521DF` | Mantém o executor substituível e o DZ23 permanente. |

Hashes e localizadores identificam snapshots, não decidem equivalência ou aceite. O adendo avulso em Downloads não foi comparado byte a byte com a cópia versionada.

## Decomposição literal da §16

| ID analítico (não normativo) | Obrigação da fonte | Categoria candidata | Critério de verificação candidato | Relação V3.1 / restante V3.2 | Estado |
|---|---|---|---|---|---|
| V32-16-M01 | Ler os dois documentos V3.1 e este adendo. | MISSION_GATE | Registrar e ler as versões/hashes do Plan Master, GOAL Master e deste adendo; reconciliar as fontes antes de decisões de implementação. | GOAL §10 linha 45; G00 source reconnaissance. | NOT_VERIFIED |
| V32-16-M02 | Localizar o checkout e o progresso existente. | MISSION_GATE | Branch, HEAD, status/diff, checkpoint e estado atual confrontados; mudanças preexistentes preservadas. | GOAL §10 linha 45; Plan G00. | NOT_VERIFIED |
| V32-16-M03 | Auditar codex-plugin-cc e DZ23 no SHA atual. | MISSION_GATE / EVIDENCE | Referência identificada por commit/tag/hash e licença; checkout DZ23 e diff ligados ao SHA; comparação reproduzível sem alegações de superioridade sem benchmark. | V3.2 §01 reforça SHA/licença/API e proíbe alegar superioridade sem benchmark. | NOT_VERIFIED |
| V32-16-M04 | Verificar licenças e interfaces oficiais de Gemini CLI, Qwen Code, Codex e Claude Code. | MISSION_GATE / EVIDENCE | Para cada produto: fonte oficial, versão/referência, licença de código separada dos termos de serviço, método/API/CLI suportado, autenticação e limitações registrados; claims por perfil baseados em teste real. | Plan U02 e U23; V3.2 §§04, 10, 14.4; a pesquisa documental não prova integração DZ23. | NOT_VERIFIED |
| V32-16-M05 | Mapear o que já existe e o que falta. | MISSION_GATE / EVIDENCE | Matriz G00–G11/U01–U24/A01–A09 e artefatos atuais comparada ao SHA; estado `IMPLEMENTED`/`LOCAL_VERIFIED`/etc. sustentado por evidência apropriada, sem inferência por nomes de arquivos. | Plan G00/G01; V3.2 §13 rastreabilidade. | NOT_VERIFIED |
| V32-16-M06 | Integrar A01–A09 ao GOAL existente, sem criar GOAL concorrente. | MISSION_GATE / GOVERNANCE | Cada A01–A09 ligado ao requisito/aceite existente ou mantido como residual explícito; preservar G00–G11/U01–U24; decisão e conflitos registrados. | V3.2 §01 e §13; `G00_V32_AH_SOURCE_LEDGER_DRAFT.md` conserva somente os links A→G/U declarados pela fonte. | NOT_VERIFIED |
| V32-16-M07 | Implementar cedo a primeira fatia vertical segura. | MISSION_GATE + PRODUCT_OUTCOME candidate | Executar host A→DZ23→runtime B→patch isolado→teste→resultado→integração autorizada; comprovar isolamento/autorizações e resultado por teste de ponta a ponta. “Cedo” deve ser avaliado contra o histórico/checkpoints da execução, não inferido do diff final. | V3.2 §13; G05–G09 e U06/U11/U16 são candidatos relacionados, sem equivalência aprovada. | NOT_VERIFIED |
| V32-16-M08 | Continuar as demais subentregas conforme dependências e gates. | MISSION_GATE | Checkpoint de dependências/status mostra fatias concluídas, pendentes, bloqueios comprovados e trabalho independente executado; não finalizar apenas com relatório. | V3.2 §13 e §15; GOAL §10. | NOT_VERIFIED |
| V32-16-P01 | “O executor atual é substituível; o produto permanece universal.” | PRODUCT_OUTCOME | Demonstrar o mesmo núcleo e contratos públicos operando com múltiplos harnesses e runtimes autorizados, com adapters adicionáveis/removíveis sem editar regras do domínio; provar substituição real de runtime em missão e matriz de capacidade honesta. Nenhum fornecedor obrigatório para iniciar o núcleo local. O critério amplo precisa ser congelado por perfil antes de homologar. | Strong overlap candidates: Plan §1 line 7; U01 lines 31–32; U02 lines 34–35; U03 lines 37–38; U06 lines 46–47; U23 line 90; GOAL §10 line 45; V3.2 §§02–04. Objetos próximos, mas escopos/aceites não são automaticamente idênticos. | NOT_VERIFIED — preserve residual until field-level reconciliation and independent decision. |

## Comparação de possíveis destinos de P01

| Candidato | Trecho/aceite explícito da fonte | Semelhança com P01 | Diferença ou prova ainda exigida | Decisão atual |
|---|---|---|---|---|
| Plan §1 | Harness/model/provider/environment intercambiáveis; executor de implementação não é dependência do produto. | Declara o mesmo princípio arquitetural geral. | Não enumera critérios por operação/runtime nem demonstra execução intercambiável; precisa de teste/artefato. | RELAÇÃO CANDIDATA, não equivalência aprovada. |
| Plan U01 | Núcleo sem SDK de harness/provider; dependências nas bordas; adicionar test adapter sem alterar regras do domínio; remover adapter sem impedir outros; núcleo local sem fornecedor obrigatório. | Converte independência em fronteiras e ensaios de arquitetura. | Não prova a promessa inteira de universalidade do §16; requer testes de arquitetura/remoção e perfis reais. | STRONG OVERLAP CANDIDATE; manter P01 residual até comparar todos os campos. |
| Plan U02 | Matriz por host e operação, versões, OS, auth, capabilities e restrições; Codex/Claude/terceiro no gate real. | Evidencia a parte harness-facing da universalidade. | Não trata por si só a substituição do runtime executor nem todos os provedores; gate do V3.2 H03 impõe outros pares e mínimos. | RELATED/PARTIAL candidate. |
| Plan U03 | M1–M4 usam o mesmo domínio, políticas e contratos de estado; cada modo tem teste de missão/falha/retomada. | Universalidade também atravessa quatro modos. | “Executor substituível” não se reduz a modo operacional; M1–M4 têm aceites próprios. | RELATED/PARTIAL candidate. |
| Plan U06 | Agentes via native harness ou provider/worker são alternativas explícitas, sem equivalência presumida. | Trata o contrato universal de agent/runtime. | U06 inclui roles/registry/permission scopes; substituibilidade estrutural de §16 é mais ampla. | RELATED/PARTIAL candidate. |
| Plan U23 | Novo adapter sem alterar domínio, suporte sem SDK proprietário obrigatório; matriz e compatibilidade por versão/operação. | Aceite explícito muito próximo de P01. | U23 soma compatibilidade N/N-1, migração, rollback e plataformas; registrar se estes campos são escopo adicional, não presumir duplicata. | STRONG OVERLAP CANDIDATE, exact equivalence NOT_VERIFIED. |
| GOAL §10 | Executor substituível e DZ23 permanente. | Repete a proposição arquitetural. | GOAL orienta execução da missão; relação GOAL/Plan não substitui análise de critérios nem é outra unidade automática. | SOURCE MATCH; parent-unit/disposition NOT_VERIFIED. |
| V3.2 §§02–04 | Harness-agnostic; modelos/agentes disponíveis; separar HostAdapter/ModelProvider/AgentRuntime; matriz por host/runtime/provider. | Decompõe o princípio de §16 em resultados e contratos. | Pode compartilhar cobertura, porém cada capability/adapter/profile requer prova independente. | RELATED; nenhuma linha fundida. |

## Evidência e limites

- O índice mestre aponta para esta análise, mas não a substitui.
- Pesquisa de documentação oficial, discovery local ou `agent_task_adapter=false` são evidência de capacidade/detecção, não prova de execução host→DZ23→runtime.
- O inventário local atual detecta Claude Code, Codex CLI, Gemini CLI e Qwen Code como instalados e classifica todos `agent_task_adapter=false`; isso impede claim de runtime real, mas não decide se a arquitetura universal está implementada.
- O protótipo ACP atual não está injetado na composição de produção; o executor e proxy permanecem drafts locais até o launcher e o isolamento serem comprovados.
- Não adicionar P01 ao denominador como átomo novo nem removê-lo como duplicata antes da matriz completa G/U/A/H e da decisão independente no SHA exato.

**Resultado do crosswalk:** oito deveres de missão/evidência e um resultado de produto foram identificados em splits analíticos, sem criar requisitos normativos adicionais. O resultado “produto universal/executor substituível” tem sobreposição textual forte com Plan §1/U01/U23 e GOAL §10, mas permanece uma decisão de equivalência pendente. G00 não fechado; percentual/denominador `NOT_VERIFIED`.
