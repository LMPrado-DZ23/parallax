# G00 — setup, doctor e agents

Proposta documental limitada a `DRAFT-S05-07`, `08`, `09`, `23`, `24` e `25`.
Os identificadores são provisórios. Os pais V4.1 são relacionados para investigação,
sem equivalência aprovada. S05_CHANNELS_PROPOSED.json e a matriz permanecem intactos.

## Evidência e limites

O JSON associado registra o commit DZ23, hashes dos arquivos lidos desse objeto Git,
âncoras e linhas, casos do despacho CLI e hashes dos insumos locais. O despacho
contém `doctor` e não contém `setup` ou `agents`. O MCP expõe `account_status`.
O estado de conta de uma CLI não comprova identidade ou execução de agente nativo.
O probe de escrita do doctor produz efeito local temporário. A presença de uma CLI
não comprova versão compatível nem instalação de um host. A revisão de credenciais,
incluindo canário em logs, permanece pendente.

Cada linha continua `NOT_VERIFIED` e `PENDING_REVIEW`, sem ID canônico. Os vínculos
apontam para critérios futuros. Configuração reversível, preservação, idempotência,
atualização, desinstalação, rollback e documentação por host ficam fora desta fatia.
Os testes abaixo verificam a reconciliação documental, sem executar CLIs de agentes,
validar autenticação real ou homologar operações do Parallax.

## Reprodução offline

Na raiz do Parallax, aponte `G00_DZ23_SOURCE` para um checkout local do DZ23 que
contenha o commit indicado no JSON. O script usa `git show` desse commit e ignora
alterações da árvore de trabalho da fonte. Não há acesso à rede.
O preflight exige o commit e os três blobs de origem. A ausência de qualquer
objeto interrompe a execução com erro. O acesso a protocolos Git é desabilitado
para impedir busca automática de objetos em clones parciais.

Os hashes de insumos do Parallax usam os bytes UTF-8 com CRLF convertido para LF.
Os hashes de evidência da fonte usam os bytes originais dos blobs Git.

```powershell
$env:G00_DZ23_SOURCE = 'C:\caminho\para\checkout-dz23'
python -B scripts/g00_setup_doctor_agents_reconcile.py --source $env:G00_DZ23_SOURCE --output "$env:TEMP\g00-setup-doctor-agents.json"
if ($LASTEXITCODE -ne 0) { throw "Falha na geração" }
python -B -m unittest discover -s scripts -p test_g00_setup_doctor_agents_reconcile.py -v
if ($LASTEXITCODE -ne 0) { throw "Falha no gate G00" }
```

Sem a variável, o gate obrigatório falha. Os testes de contrato também verificam
referências e hashes sem depender da fonte. A fatia tem seis propostas e zero vínculos
aprovados ou requisitos verificados. O denominador canônico permanece indefinido.
