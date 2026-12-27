# G00 — perfis de execução e workspace

Esta fatia inicia §06 após S05-52. As seis propostas usam os aliases
`V32-06-PROFILE-*` do rascunho semântico existente. A aplicabilidade é
registrada separadamente dos cinco perfis. Os IDs são provisórios e os
pais V4.1 são relações de busca, sem equivalência aprovada.

O código de workspace oferece leitura e resolução de caminhos. O código de
validação de patches contém verificação de caminhos e execução em cópia
temporária, com caminhos de processo e contêiner. Esses pontos de entrada
não comprovam isolamento, autorização de escrita ou aprovação de integração.
As lacunas permanecem explícitas no JSON.

Há seis propostas, zero vínculos aprovados e zero provas funcionais
verificadas. O denominador canônico permanece indefinido. A matriz não foi
alterada. Broker, manifesto/base, credenciais/recursos, rede, cancelamento
de processos e aprovação de diff continuam como candidatos de §06 a
reconciliar. Revisão semântica independente e testes funcionais permanecem
pendentes.

## Reprodução offline

Use um checkout local com o commit DZ23 indicado no JSON. O leitor de objetos
Git desabilita protocolos e substituições de objetos. Os hashes de entrada
normalizam CRLF para LF e os hashes de blobs preservam os bytes originais.

```powershell
$env:G00_DZ23_SOURCE = 'C:\caminho\para\checkout-dz23'
python -B scripts/g00_execution_profiles_reconcile.py --source $env:G00_DZ23_SOURCE --output "$env:TEMP\g00-execution-profiles-new.json"
if ($LASTEXITCODE -ne 0) { throw 'Falha na geração' }
python -B -m unittest discover -s scripts -p test_g00_execution_profiles_reconcile.py -v
if ($LASTEXITCODE -ne 0) { throw 'Falha no gate G00' }
```

O teste de origem compara a proposta completa com a geração determinística.
Os testes documentais não executam runtimes ou validam isolamento.
