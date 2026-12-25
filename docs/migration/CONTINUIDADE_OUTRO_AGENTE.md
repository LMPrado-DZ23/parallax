# Continuidade do Parallax V4.1

## Fonte e escopo

O produto de destino é `https://github.com/LMPrado-DZ23/parallax`. O objetivo é integrar na mesma interface as funções do Parallax, do runtime de agentes e do AI Bridge, preservando a paridade dos três. Não remover uma função sem prova de equivalência, migração e rollback.

As referências canônicas estão em `docs/migration/specs/v4.1/`. Leia o README, GOAL, PLANO, MATRIZ, PARECERES, CHANGELOG, validação documental e adendo de roteamento. Verifique `SHA256SUMS.txt`. Os inventários e evidências estão em `docs/migration/` e `docs/migration/evidence/`.

Há uma matriz de trabalho posterior em `docs/migration/evidence/G00_MATRIX_WORKING_20261224.csv`, copiada do diretório de saída do proprietário. Seu SHA-256 é `90e76ddd2dff006c29752254d94998d29f4656e2c374faab3246249d61215bf3`. Ela difere da especificação congelada nas células de evidência e estado de G00, marcado `PARTIAL`, e na referência de evidência de H14. Essa atualização registra inventário estático e ainda requer revisão independente. Preserve ambas as versões e consulte a reconciliação G00.

## Estado da cópia de trabalho

- Checkout local `C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification`.
- Branch `codex/v41-parallax-integration`, HEAD observado `6c655cd97482f9b528b810910eab778e948a3cd3`.
- Há alterações locais rastreadas e arquivos não rastreados. O HEAD sozinho não contém todo o trabalho. Preserve a árvore antes de trocar de máquina ou agente.
- O remoto configurado usa URLs de fetch e push com grafias diferentes do proprietário. Confirme o destino canônico antes de qualquer envio autorizado.
- A especificação congelada contém 132 IDs únicos, todos `NOT_VERIFIED`, e nenhum vínculo atômico preenchido. A matriz de trabalho registra G00 como `PARTIAL`. Não há percentual global homologado ou prazo confiável. Não converter contagem de testes em progresso da matriz.
- Revisão externa exigida por `REV-01` permanece pendente até recebimento verificável. Não simular aprovação.

## Retomada

1. Verifique as instruções do projeto, branch, SHA, `git status --short --branch`, `git diff --stat` e arquivos não rastreados. Não use reset, clean ou checkout destrutivo.
2. Leia `docs/migration/HANDOFF.md`, o inventário e as evidências recentes. Compare os arquivos presentes com a matriz e com os snapshots de origem.
3. Consulte os scripts reais de `package.json`. Execute testes focados da alteração, `npm test`, `npm run typecheck` e `npm run build` conforme o ambiente. Registre comandos, saída e código de retorno. Consulte as instruções Python e nativas antes de executar suas suítes.
4. Continue por fatias verticais com testes e revisão independente quando disponível. Registre IDs, evidências e pendências sem promover critérios não demonstrados.
5. Não faça chamadas pagas, push, publicação, deploy ou exclusão sem autorização vigente. O GOAL de continuidade autoriza trabalho local reversível e proíbe essas ações externas.

## Transferência segura

O checkpoint Git não inclui as alterações locais. Para transferir o trabalho completo, selecione e revise os arquivos de código e evidência, incluindo novos arquivos necessários, excluindo caches, temporários, credenciais, builds e dados pessoais. Use um commit revisado ou uma cópia segura autorizada. Verifique o conteúdo transferido e mantenha a cópia original até confirmar a restauração. Este documento não comprova que a árvore foi enviada ao GitHub.

## Checkpoint após revisão e distribuição

Branch `codex/v41-parallax-integration`, base `6c655cd97482f9b528b810910eab778e948a3cd3`. O trabalho permanece local e inclui arquivos não rastreados. Não houve push.

Os agentes corrigiram seleção de perfil ACP duplicado, conversão de seletor de ferramenta do bridge e recuperação de política durante importação SQLite. A correção de saída estruturada ACP mantém escalada bloqueada quando o efeito não pode ser comprovado. Consulte os diffs e os arquivos de evidência antes de promover requisitos.

Vitest de roteamento adaptativo passou 18/18. O teste HTTP com cobertura passou 20/20 após isolar a conexão de verificação e ampliar a janela do ensaio de shutdown. O bundle do runtime passou no smoke. Build e pacote Windows em `dist/release-v41-review-final/win-unpacked` passaram nos smokes locais de inferência, runtime e navegação Electron. Não houve despacho real de missão ou inferência. Consulte `evidence/WINDOWS_DISTRIBUTION_CURRENT.md`.

O gate integral anterior falhou no teste HTTP antes da correção. Nova execução com cobertura está em `dist/runtime-gate-after-review.log`. Verificar seu exit code e limites de cobertura antes de aprovar. Não repetir o gate em paralelo sem necessidade. A matriz ainda não tem denominador atômico aprovado e o progresso global permanece NOT_VERIFIED. REV-01 permanece pendente.

## Validação subsequente

Aplicativo `npm test` passou 871, 2 ignorados. Bridge Python passou 483, 2 ignorados. Lint e typecheck passaram. Gate anterior do runtime falhou em `usage errors, version and help` e `mission lease blocks a different harness`. Ajustei somente os limites temporais desses ensaios e os dois passaram com cobertura em `dist/two-failures-retest.log`. Nova execução integral da árvore atual iniciada em `dist/runtime-gate-current-tree.log`. Conferir exit code e cobertura antes de aprovar. Não houve push. Progresso global e prazo continuam NOT_VERIFIED.

## Integridade da especificação

A matriz canônica foi restaurada byte a byte do commit `b681a30` após detectar que a versão em `HEAD` correspondia a uma variante diferente. O hash restaurado é `03cfd5a2ebf4bb935a7ae97ecc014f2b96ff232aebf6b593e2eba8803c959704`. A variante de trabalho permanece em `evidence/G00_MATRIX_WORKING_20261224.csv` com hash `90e76ddd2dff006c29752254d94998d29f4656e2c374faab3246249d61215bf3`. O verificador `scripts/verify_v41_spec_snapshot.py` e dois testes foram adicionados ao CI e passaram localmente. A matriz contém 132 IDs e zero vínculos atômicos preenchidos.

## Validação de cobertura em andamento

O gate `runtime-gate-current-tree.log` terminou com exit 1. A cobertura de linhas foi 89,67% contra mínimo de 90%. Um subprocesso do ensaio de reconciliação excedeu o timeout de 10 s, confirmado pela ausência de status de saída. A reprodução isolada passou. O timeout do ensaio foi ampliado para 120 s.

Foram adicionados testes de contratos de workspace nativo, identidade, encerramento de processos, seleção de memória e CLI de missões. As reproduções focadas passaram. O addon Windows real passou 6/6 no teste de workspace. A disponibilidade de identidade de processo sob carga não foi comprovada em todas as execuções. O contrato retorna null quando a identidade não é comprovada.

O gate `runtime-gate-contract-final.log` iniciou antes dos últimos testes e registrou falha de timeout no ensaio CLI. O timeout foi ampliado e a reprodução passou. Conferir o resultado final e executar uma validação integral da árvore atual após estabilizar os testes. Não atribuir a cobertura de uma execução anterior aos novos testes. O progresso global segue NOT_VERIFIED e não houve push.

## Checkpoint de continuidade local
O gate runtime-gate-stable terminou com exit 1 e cobertura de linhas 91,00%. Três ensaios falharam por limites temporais e sincronização. As correções passaram em reproduções focadas. A execução integral posterior está em dist/runtime-gate-final.log e o resultado deve ser conferido antes de homologar. Logs em dist são locais e não acompanham este pacote. Revisões independentes DeepSeek/Qwen e reconciliação da matriz continuam pendentes. Nenhum push realizado. O commit de continuidade preserva o trabalho parcial para outro agente.

## Checkpoint local posterior a eb7b986

O CI remoto do commit eb7b986 passou nos quatro jobs, incluindo Windows e Linux. A árvore local contém alterações posteriores ainda não enviadas. O GOAL ativo proíbe push, publicação e deploy.

- Destinos de inferência: journal local de recibos e reconciliação de escritas incertas, com testes de persistência, corrupção, concorrência e recuperação. Integração real com instalações Claude/Codex permanece NOT_VERIFIED.
- Missões: leitura limitada do ledger com verificação de arquivo regular e identidade no handle. Teste de symlink passou em Linux isolado sem rede e com checkout somente para leitura.
- Diagnóstico: recibos de status inválidos não alteram o estado local.
- Interface: abas acessíveis com navegação por teclado. Tecnologia assistiva e foco em navegador real ainda precisam de homologação.
- Desktop: 877 testes passaram e 3 foram ignorados na suíte anterior à revisão final do journal. Testes direcionados posteriores passaram. Typecheck, lint e build passaram na árvore local revisada.
- A matriz tem 132 IDs e ainda não possui denominador atômico aprovado. Progresso global e previsão permanecem NOT_VERIFIED. Revisões DeepSeek/Qwen continuam pendentes.
- Próximo passo: validar os resultados dos agentes, executar regressão integrada sobre a árvore final e reconciliar critérios canônicos com evidências antes de qualquer aprovação.

## Validação integrada local do bloco de continuidade

A regressão desktop anterior registrou falhas de tempo e uma expectativa temporal frágil no MCP. Os ensaios foram ajustados individualmente, preservando as asserções funcionais. O cenário Docker real passou com a imagem local e manteve o limite de execução do sandbox em 60 s.

A execução conjunta em um worker registrada em dist/modified-block-final.log terminou com exit 0, 11 arquivos, 216 testes aprovados e 2 ignorados. O teste de rejeição de symlink foi exercitado separadamente em Linux isolado. A suíte completa paralela na árvore atual ainda não foi revalidada após os ajustes. O ensaio D07/U14 sintético passou 4/4 e os testes do avaliador passaram 7/7. A homologação humana permanece pendente.

O CI remoto de eb7b986 passou nos quatro jobs. Estas alterações locais posteriores não foram enviadas. Não houve aprovação do denominador atômico nem das revisões DeepSeek/Qwen. Não declarar release pronta.
