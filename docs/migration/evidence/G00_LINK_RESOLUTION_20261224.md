# Resolução documental de referências G00

`python scripts/reconcile_candidate_links.py --output dist/g00-candidate-links.json` resolveu referências documentais para os 144 candidatos do crosswalk V3.2. O script expande intervalos e a abreviação `PLAN10-06–08`, preservando referências documentais sem ID correspondente. Duas ocorrências de `GOAL` continuam sem vínculo de linha porque designam o documento inteiro.

`python -m unittest discover -s scripts -p test_reconcile_candidate_links.py` passou 2 testes, exit 0. O relatório gerado vincula os hashes da matriz e do crosswalk. Todos os vínculos continuam candidatos, com aceitação `NOT_VERIFIED` e revisão `PENDING_REVIEW`.

O script não determina equivalência semântica, aplicabilidade obrigatória, duplicidade de obrigações ou aprovação funcional. Os sete candidatos do adendo CLI separado e as demais origens ainda precisam ser reconciliados no ledger completo. O denominador permanece indefinido.

Atualização posterior do mesmo checkpoint — o script agora inclui os sete candidatos CLI do ledger unificado, totalizando 151 IDs únicos. Os sete possuem referências resolvidas. As duas referências documentais `GOAL` permanecem explícitas. O JSON inclui o hash do ledger e o teste de reconciliação foi incluído no CI. Os dois testes locais passaram. Os 151 candidatos não constituem denominador de progresso nem aprovação funcional.
