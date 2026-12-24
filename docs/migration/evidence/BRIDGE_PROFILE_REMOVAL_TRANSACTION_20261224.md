# Remoção de perfis do gateway

A remoção agora inclui a chave de API, o cookie e a sessão OAuth do perfil. Se a exclusão de uma credencial ou a gravação da configuração falhar, o fluxo tenta restaurar as credenciais anteriores e informa falha de restauração quando não consegue confirmá-la. A invalidação do cache ocorre após a gravação.

EVIDENCE: `python -m pytest -q -p no:cacheprovider --basetemp <diretório temporário isolado>` em `integrations/provider-bridge` | PASS | 0 | 470 passaram, 2 ignorados. Os testes de remoção usam keyring em memória.

Após a revisão, a leitura usada na remoção passou a falhar explicitamente se o keyring estiver indisponível. Uma falha de leitura inicial impede a remoção. Testes adicionais cobrem essa condição e a propagação de erros do backend.

EVIDENCE: suíte Python completa após a correção | PASS | 0 | 472 passaram, 2 ignorados.

NOT_VERIFIED: comportamento com keyring real do sistema operacional. Nenhuma credencial real foi acessada.
