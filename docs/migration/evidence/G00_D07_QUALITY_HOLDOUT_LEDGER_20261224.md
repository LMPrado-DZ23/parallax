# G00 — reconciliação limitada D07 / qualidade de pareceres

Estado `PARTIAL / NOT_VERIFIED`. Ledger auxiliar para preparação de G01/G02. Não altera a matriz, não aprova vínculos canônicos e não estabelece denominador de progresso.

## Proveniência

- Matriz congelada `docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- A cópia em `pre/outputs` apresentou SHA-256 `90E76DDD2DFF006C29752254D94998D29F4656E2C374FAAB3246249D61215BF3` na leitura desta rodada. A identidade byte a byte com o snapshot não está comprovada. Este ledger usa o snapshot versionado; reconciliar as duas cópias antes de qualquer vínculo canônico.
- D07 exige validar revisão em holdout, inclui caso negativo de maioria incorreta e exige achados e gabarito reservado. U14 é dependência relacionada, com amostras fixas, holdout separado e revisão humana.
- Implementação inspecionada `integrations/provider-bridge/ai_bridge/consensus.py`, SHA-256 `2A8ABF028906B6A95058875103980333322073563A83EE3BE3CCD1F6A5FDF007`.
- Testes `integrations/provider-bridge/tests/test_consensus.py`, SHA-256 `61A5E6621367B3EB7B141B8158174E6084646B224344E3BFAAFF48008FEC7DB1`.
- Branch `codex/v41-parallax-integration`, HEAD `eb7b986963c3becd734a5f7b9d2cdb94e11babf7`. Os hashes acima identificam os arquivos da working tree, que pode conter alterações locais.

## Critérios auxiliares

| ID local | Origem | Critério verificável | Evidência / limite | Estado |
|---|---|---|---|---|
| D07-L01 | D07 caso negativo | Pareceres divergentes não resultam em aprovação automática por maioria. | `test_consensus.py:67` exercita dois pareceres favoráveis e um contrário; `consensus.py:127` contém o ramo correspondente. Teste unitário com entradas sintéticas. | PARTIAL |
| D07-L02 | D07 caso negativo | Achado crítico ou alto impede aprovação mesmo com pareceres favoráveis. | `test_consensus.py:87,121`; `consensus.py:121`. Prova limitada aos achados fornecidos. | PARTIAL |
| D07-L03 | D07 critério | Pareceres favoráveis sem independência autenticada não comprovam revisão independente. | `test_consensus.py:55`; `consensus.py:136–139`. Não comprova a identidade real de revisores. | PARTIAL |
| D07-L04 | D07 evidência exigida / U14 | Comparar revisão com gabarito reservado e achados de amostras separadas do ajuste. | Nenhum holdout reservado foi executado nesta rodada. Exigir versão do conjunto, separação, parâmetros, resultados e revisão humana. | NOT_VERIFIED |
| D07-L05 | U14 caso negativo | Detectar amostra usada no ajuste e registrar sua substituição no holdout. | Nenhum registro de substituição foi verificado nesta rodada. Exigir ensaio com amostra contaminada e trilha de substituição. | NOT_VERIFIED |

## Execução local

`PYTHONDONTWRITEBYTECODE=1`, `PYTHONPATH=integrations/provider-bridge`; `python -B -m pytest -p no:cacheprovider --basetemp <diretório temporário novo> integrations/provider-bridge/tests/test_consensus.py -q` → 37 passaram, exit 0. Houve aviso de configuração do pytest-asyncio. A primeira execução sem basetemp isolado atingiu erro de permissão na limpeza do diretório temporário do pytest, apesar de executar os casos. Seu resultado foi descartado como aprovação do comando.

## Encaminhamento

G01 pode usar os casos unitários como evidência local parcial. G02 requer integração e evidência do protocolo de avaliação, inclusive holdout e revisão humana. D07 e U14 permanecem `NOT_VERIFIED` na matriz canônica. Os IDs locais são propostas para revisão, sem aprovação independente nem equivalência integral comprovada. Revalidar hashes e testes após mudanças nos arquivos citados.
