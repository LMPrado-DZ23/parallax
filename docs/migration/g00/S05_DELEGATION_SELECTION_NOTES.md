# G00 — modo natural e seleção explícita de delegação

A proposta cobre DRAFT-S05-33 a 43, na ordem do rascunho §05. Os IDs são
provisórios. Os vínculos a G09 são RELATED_NOT_EQUIVALENT e não alteram a
matriz canônica. A seleção de review, rescue, transfer e gate começa em 44
e permanece fora desta fatia.

## Evidência documental e limites

O JSON registra âncoras, linhas e SHA-256 dos blobs do commit DZ23 fixado.
O schema de `delegate` contém seleção de alvo e papel. O despacho MCP prepara
contexto e workspace e chama o roteador. A autorização por escopos de ferramenta
e o prazo configurado são observáveis no código. `mission_resume` é uma operação
separada. Esses pontos não demonstram interpretação natural com confirmação,
seleção UX de wait/background/fresh/resume, identidade de sessão retomada,
persistência de prazo por operação ou bloqueio de escrita fora do escopo.
Cada linha mantém seu controle negativo e a prova requerida do rascunho.

Todas as linhas permanecem NOT_VERIFIED e PENDING_REVIEW, sem ID canônico.
A proposta contém 11 linhas, zero vínculos aprovados e zero provas funcionais
verificadas. O denominador canônico permanece indefinido. A revisão semântica
independente e os testes funcionais correspondentes continuam pendentes.

## Reprodução offline

Aponte a variável para um checkout Git local que contenha o commit fixado.
O script lê objetos Git com protocolos desabilitados e rejeita âncoras ausentes
ou ambíguas. Os hashes dos insumos normalizam CRLF para LF. Os hashes dos blobs
preservam os bytes originais. O arquivo de saída deve ser novo.

```powershell
$env:G00_DZ23_SOURCE = 'C:\caminho\para\checkout-dz23'
python -B scripts/g00_delegation_selection_reconcile.py --source $env:G00_DZ23_SOURCE --output "$env:TEMP\g00-delegation-selection-new.json"
if ($LASTEXITCODE -ne 0) { throw "Falha na geração" }
python -B -m unittest discover -s scripts -p test_g00_delegation_selection_reconcile.py -v
if ($LASTEXITCODE -ne 0) { throw "Falha no gate G00" }
```

O teste de origem compara a proposta inteira com a geração determinística.
Os testes são documentais e não executam provedores ou agentes.
