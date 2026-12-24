# Vinculação do callback OAuth ao perfil

O login iniciado pelo Parallax guarda um digest da identidade e configuração do perfil. O callback rejeita mudanças antes da troca do código e revalida o perfil sob os locks de provedor e configuração antes de persistir o token. O digest não é exibido e não contém o token de acesso.

EVIDENCE: `python -m pytest -q -p no:cacheprovider --basetemp <temporário isolado>` em `integrations/provider-bridge` | PASS | 0 | 479 passaram, 2 ignorados. Casos sintéticos cobrem mudança antes do callback e durante a troca.

NOT_VERIFIED: login real com provedor e keyring do sistema. Nenhuma chamada externa realizada. G00 e a paridade completa permanecem pendentes.
