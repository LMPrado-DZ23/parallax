# Verificação focal de orçamento, roteamento e tentativas de provedor — 2026-12-19

- Checkout: `work/parallax-unification`, branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Comando: `node --test --test-concurrency=4 --test-reporter=spec` com dez suítes de budget, reservation, routing, provider registry/adapter, attempt ledger, erro/retry, gateway fetch, Gemini routes e system provider attempts.
- Resultado: **PASS**, 105 testes, 0 falhas, 0 ignorados, exit 0, duração 80.37s.
- Cenários locais: reserva atômica por filesystem/SQLite, concorrência, teto antes da dispatch, preço/custo desconhecido negado, ledger de tentativas, efeitos incertos, retries/failover, rotação, gateway de credenciais e reconciliação de uso. Adaptadores são simulados/locales; nenhuma geração foi enviada a provedor real.
- Limite: não comprova duas rotas reais independentes, latência/cotas/falhas reais de provedores ou reconciliação após resposta de serviço externo. Não prova instalação nem UI de cada rota. G05 permanece `NOT_VERIFIED` sob o teto pago vigente.
- Sem chamada externa, custo, alteração do aplicativo instalado, commit ou push.
