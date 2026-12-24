# G00 — proposta de adjudicação das etiquetas V3.2 §05 — RASCUNHO

Data: 2026-12-23
Fonte: `docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:18`
SHA-256 da fonte: `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`
Rascunho submetido: `G00_ATOMIC_DECOMPOSITION_V32_SECTION05_DRAFT_2026-12-23.md`, SHA-256 `A4164057BCDF0E35B61FF70AEC644DF6F31A1F575278030354E942FEF18AC3C5`.

## Escopo e regra de decisão

Esta é uma adjudicação documental provisória das 52 etiquetas temporárias. Ela não altera o GOAL, Plano, matriz ou ledger canônico e não afirma implementação. “Resultado distinto” significa somente candidato a unidade testável; ainda precisa de origem → candidato V4.1 → critério → evidência, aplicação por perfil e revisão independente. Critérios de segurança e controle podem ser obrigatórios como negativos sem serem contados como resultados autônomos.

| Etiquetas | Disposição provisória | Justificativa e relação que deve ser preservada |
|---|---|---|
| DRAFT-S05-01 | Resultado distinto — canal MCP | Contrato e superfície MCP têm cliente, schema e autorização próprios. Evidência pode ser compartilhada com CLI, mas a prova de cada canal permanece separada. |
| DRAFT-S05-02 | Resultado distinto — CLI DZ23 | CLI tem instalação, versão, argumentos, saída e ciclo de vida próprios. Um alias de comando não prova o contrato MCP nem execução. |
| DRAFT-S05-03 | Resultado distinto condicionado — plugin | Só se aplica a hosts que comprovem suporte ao mecanismo de plugin. Ausência de suporte é estado de capacidade, não PASS. |
| DRAFT-S05-04 | Resultado distinto condicionado — skill | Não fundir com plugin: descoberta, invocação e escopo são mecanismos distintos e precisam de prova do host. |
| DRAFT-S05-05 | Resultado distinto condicionado — agente nativo | Manter separado de skill/plugin; identidade/capacidade do agente exigem observação do host. |
| DRAFT-S05-06 | Resultado distinto condicionado — UX slash | Mapear UX por host; não exigir nem prometer sintaxe idêntica. A condição do host deve acompanhar a cobertura. |
| DRAFT-S05-07…22 | 16 resultados candidatos separados: `setup`, `doctor`, `agents`, `delegate`, `review`, `adversarial-review`, `rescue`, `swarm`, `transfer`, `status`, `result`, `cancel`, `pause`, `resume`, `budget`, `explain` | Os nomes são proposta de UX e não nomes canônicos universais. Cada operação produz resultado observável diferente; preservar distinção de permissão, efeito e estado. Testar a operação sem exigir o mesmo alias em todos os hosts. Candidatos agregados existentes devem ser divididos por resultado antes de qualquer backlink. |
| DRAFT-S05-23…27 | Resultados distintos: detectar versão; detectar instalação; detectar autenticação; não revelar credenciais; configurar reversivelmente | Não assumir que uma detecção prova a outra. A não exposição de credenciais é um controle de privacidade próprio. Configuração reversível é resultado operacional diferente da detecção. |
| DRAFT-S05-28…32 | Resultados distintos de ciclo de vida: instalação idempotente; atualização; desinstalação; rollback; documentação por host | São operações com estado anterior/posterior e falhas diferentes. Compartilhar utilitários ou manifests não autoriza fundir critérios. Aplicabilidade depende do host/OS anunciado. |
| DRAFT-S05-33 | Resultado distinto — modo natural | A interpretação de linguagem natural precisa resultar em envelope de alvo/role/tarefa/escopo autorizável. Não equivale à seleção explícita; ambiguidade deve bloquear dispatch. |
| DRAFT-S05-34…37 e 42…43 | Subchecks de um envelope explícito de despacho, não seis átomos demonstrados | Runtime/modelo, papel, tarefa, escopo, prazo e política são campos que precisam ser validados e vinculados ao dispatch. Só separar campos em átomos se a reconciliação provar resultados independentes e critérios próprios; manter todos como checks negativos obrigatórios no envelope. |
| DRAFT-S05-38…39 | Resultados distintos — wait/background | Espera síncrona e retorno de job recuperável têm estados, timeout e persistência diferentes. Background sem daemon/store compatível não pode alegar durabilidade. |
| DRAFT-S05-40…41 | Resultados distintos — fresh/resume | Fresh não restaura contexto anterior; resume exige checkpoint/identidade e reconciliação de efeitos. Provas e falhas são diferentes. |
| DRAFT-S05-44 | Controle transversal de revisão read-only por padrão | Manter como critério de segurança/negativo do perfil de review. A escolha do default também deve ser observável, mas o teste de escrita negada é controle de um fluxo de revisão, não uma nova operação funcional contada em duplicidade com G08/U09/U21. |
| DRAFT-S05-45 | Resultado distinto — revisão adversarial | Foco e base SHA vinculam achados a uma revisão concreta; não fundir com revisão genérica nem com rescue. Mutação da base invalida a conclusão. |
| DRAFT-S05-46 | Resultado distinto — rescue | Proposta de patch mínima é outro resultado e exige escopo/aprovação. A escrita só pode ser considerada após G08 e não é provada por uma resposta textual. |
| DRAFT-S05-47 | Resultado distinto — transfer | Checkpoint transferido não é sinônimo de sessão nativa transferida. Evidência deve nomear estado e capacidade preservados no destino. |
| DRAFT-S05-48…49 | Uma configuração candidata do review gate: opcional e desligado por padrão | Os dois controles compõem um estado inicial/configuração observável; manter os casos enabled/disabled e upgrade como subchecks, sem contar duas vezes o mesmo toggle. A relação com gate de debate não é equivalência automática. |
| DRAFT-S05-50 | Resultado distinto — limite de ciclos | Contagem/limite do gate é uma regra executável própria; sem valor normativo, limite numérico segue decisão/configuração, não pode ser inventado. |
| DRAFT-S05-51 | Resultado distinto — limite de orçamento | Separado do limite de ciclos e do comando `budget`; custo desconhecido/excesso requer decisão explícita do Plano/G05. |
| DRAFT-S05-52 | Resultado distinto — encerramento finito | Gate precisa terminar e registrar a decisão. Pode compartilhar infraestrutura de parada com debate, mas critérios não são automaticamente iguais. |

## Relações provisórias com o ledger candidato

- Superfícies/integrações/commands: `V32-05-CANONICAL-SURFACES` e `V32-04-CAPABILITY-VERIFICATION` — **PARTIAL**, não cobrem por si cada canal/host/resultado.
- Setup/ciclo de vida: `V32-05-SETUP-LIFECYCLE` — **PARTIAL**; decompor detecção, privacidade, reversibilidade e cada operação do ciclo de vida.
- Modos/dispatch: `V32-05-NATURAL-EXPLICIT-DELEGATION`, `V32-05-WAIT-BACKGROUND`, `V32-05-FRESH-RESUME`, `V32-05-DEADLINE-POLICY` — sobreposições parciais; campos não são links aprovados.
- Review/rescue: `V32-05-REVIEW-RESCUE`, `V32-06-PROFILE-REVIEW`, `V32-06-DIFF-APPROVAL` — separar os três resultados e manter controles de escrita no G08.
- Transfer/status/result e cancel/pause: `V32-05-TRANSFER-STATUS-RESULT`, `V32-05-CANCEL-PAUSE` — candidatos agregados que precisam de decomposição por operação.
- Gate: `V32-05-REVIEW-GATE` e `V32-07-BOUNDED-DEBATE` — temas relacionados; não são equivalentes sem critérios e testes próprios.

## Pendências para auditoria

1. Confirmar cada justificativa contra as linhas V3.2 e os candidatos fonte com hashes congelados; corrigir qualquer agrupamento que não tenha critério/autorização independente.
2. Pesquisar os 132 pais V4.1 e registrar candidatos e resíduos em nível exato. Relação textual/semântica não preenche `ID atômico vinculado` sem adjudicação.
3. Aplicar perfil/host/OS sem descartar obrigações condicionais; definir applicability evidence.
4. Deduplicar cross-batch com V3.1, adendo CLI, PLAN10, A01–A09, H01–H18 e demais fontes; preservar histórico e aliases.
5. Obter revisão independente sobre esta tabela completa. Até lá, esta adjudicação é `DRAFT / NOT_VERIFIED`, não denominator-ready; o percentual canônico permanece `NOT_VERIFIED`.

Nenhuma fonte, código, matriz ou estado funcional foi modificado por esta proposta.

## Revisão recebida e tratamento — 2026-12-23

Um revisor externo ao autor retornou `REVISAR / PARTIAL`, mas informou que não localizou o rascunho original e afirmou que a linha 18 da fonte era apenas o título. A alegação de linha **não se reproduz** no checkout canônico revalidado: `rg -n "^05\. EXPERIÊNCIA|^Ofereça operações MCP" docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` mostra o título na linha 17 e o parágrafo integral na linha 18; hashes registrados acima correspondem à fonte e aos dois rascunhos. Assim, a revisão não prova erro de localização nesta árvore, mas a impossibilidade de o revisor observar o rascunho impede considerar a revisão completa.

As demais cautelas foram preservadas como pendências válidas:

- os agrupamentos 34–37/42–43, 23–27, 28–32 e 48–49 são hipóteses de classificação, não prova de atomicidade;
- controles de teste como bloquear despacho ambíguo, invalidar revisão por mudança de base ou registrar decisão final precisam ser marcados como critério derivado/teste proposto, salvo quando outra cláusula normativa os exigir literalmente;
- aplicabilidade por host/OS e backlinks exatos permanecem sem revisão completa.

Portanto, o veredito continua `DRAFT / NOT_VERIFIED`; a revisão recebida não aprova o ledger, as unidades, os backlinks ou o denominador. Uma revisão com acesso ao arquivo exato desta árvore ainda é necessária.
