# Revisão da seção 05 do V3.2

A linha 18 de `docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` exige operações e condições por host. A tabela registra relações candidatas para a reconciliação. Cada referência ainda exige validação funcional e revisão.

| Obrigação | Referência candidata | Lacuna a verificar |
|---|---|---|
| MCP e CLI | G01, G09, INT-04 | Contratos reais de cada canal e versões |
| Plugin, skill, agente nativo, slash | G09, U13 | Suporte observado por host e documentação |
| Setup e ciclo de instalação | G09, PX-05 | Preservação de configuração e rollback por host |
| Delegação natural e explícita | G04, U11, U12 | Autorização e vínculo dos parâmetros à execução |
| Review e adversarial review | G07, G08, H04 | Base de comparação e acesso somente leitura |
| Rescue | G08, H05 | Patch mínimo autorizado e validação |
| Transfer, status, result | G03, G04, U05, U11 | Identidade, estado e continuidade por operação |
| Cancel, pause, resume | G04, U11, U22 | Estado real do processo e recuperação |
| Review gate | G05, G07, H10 | Default desligado, limites e encerramento |

Os nomes slash são propostas de experiência. A disponibilidade por host depende de evidência. Nenhum vínculo foi aprovado para o denominador. As referências acima são hipóteses de busca e exigem conferir os critérios individuais da matriz antes de qualquer alteração.
