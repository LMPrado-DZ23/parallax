# D07/U14 — ensaio sintético local

Todos os pareceres e rótulos são exemplos sintéticos escritos para este ensaio. Não representam revisores reais, uma avaliação humana ou uma amostra de produção.

`adjustment.json` e `adjustment_labels.json` são o conjunto disponível para ajuste. `holdout.json` e `holdout_labels.json` são o conjunto reservado para pontuação. O avaliador verifica o manifesto SHA-256, rejeita IDs, cenários ou conteúdos normalizados repetidos e calcula as decisões antes de decodificar os rótulos de holdout. O manifesto fixa os bytes dos arquivos, inclusive dos rótulos.

Execute na raiz do checkout com Python local.

```powershell
python -B scripts/evaluate_d07_u14_holdout.py
python -B -m unittest discover -s scripts -p test_evaluate_d07_u14_holdout.py
```

O relatório JSON inclui hashes, versão do conjunto, decisão por caso, acertos e indicadores de aprovação humana e merge. Exit 0 indica sucesso do ensaio sintético, 1 indica divergência de pontuação e 2 indica entrada inválida.

Os rótulos estão disponíveis no checkout para reprodução. A separação é verificável por arquivo e por conteúdo, com detecção de duplicatas normalizadas. Ela não comprova ausência de contaminação semântica, independência de autores ou cegamento humano. Alterações nos dados exigem nova versão e atualização explícita do manifesto. O script não ajusta o mecanismo e não usa provedores externos.
