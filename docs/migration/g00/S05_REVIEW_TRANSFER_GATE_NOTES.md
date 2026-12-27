# G00 — revisão, rescue, transferência e gate

Esta proposta cobre DRAFT-S05-44 a 52. Os IDs são provisórios e os vínculos
com G09 são apenas relacionados. A matriz canônica permanece inalterada.

O JSON registra linhas e SHA-256 dos blobs locais no commit DZ23 fixado.
O despacho de revisão e a síntese lexical não comprovam isolamento de escrita,
comparação com SHA ou patch aprovado. Checkpoint e retomada não comprovam
transferência de sessão nativa. O ledger geral não comprova limites específicos
do gate. Os controles negativos e as provas exigidas são preservados por linha.

As nove propostas permanecem NOT_VERIFIED e PENDING_REVIEW, com zero vínculos
aprovados e zero provas funcionais verificadas. O denominador canônico não foi
definido. Revisão semântica e testes funcionais permanecem pendentes.

## Reprodução offline

Use um checkout local que contenha o commit fixado. O script lê objetos Git
com protocolos desabilitados, rejeita âncoras ausentes ou ambíguas e exige uma
saída nova. Hashes dos insumos normalizam CRLF para LF e hashes dos blobs usam
os bytes originais.

```powershell
$env:G00_DZ23_SOURCE = 'C:\caminho\para\checkout-dz23'
python -B scripts/g00_review_transfer_gate_reconcile.py --source $env:G00_DZ23_SOURCE --output "$env:TEMP\g00-review-transfer-gate-new.json"
if ($LASTEXITCODE -ne 0) { throw 'Falha na geração' }
python -B -m unittest discover -s scripts -p test_g00_review_transfer_gate_reconcile.py -v
if ($LASTEXITCODE -ne 0) { throw 'Falha no gate G00' }
```

O teste de origem compara a proposta inteira com a geração determinística.
Os testes são documentais e não executam provedores ou agentes.
