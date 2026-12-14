# Smoke C4 — Sintetizar com o provedor demo

Executado no app instalado (perfil real), sem custo: grupo com dois assentos do provedor
simulado.

## O que foi feito

1. Grupo com **Demo · Conciso** e **Demo · Conciso 2** ativos (Claude silenciado).
2. Template **Criar prompt** aplicado pelo popover de opções.
3. Mensagem: "Quero um prompt para revisar pull requests de um time pequeno."
4. Botão **Sintetizar**.

## Resultado observado

| Verificação | Resultado |
|---|---|
| blocos com rótulo "SÍNTESE FINAL" | **1** (exatamente um) |
| bloco destacado | sim, com borda e rótulo |
| botões no bloco | **Salvar .md** e **Refinar** presentes |
| participantes falam depois da síntese | não |

O texto em si é a resposta canônica do provedor simulado (ele não segue instruções), então
não contém o formato "PROMPT FINAL + variáveis". Isso é comportamento do demo, não do motor:
com um provedor real, o mesmo caminho recebe `session.synthesisPrompt` do template — coberto
por teste em `prompt.test.ts` (`a síntese usa o texto do modelo de objetivo quando existe`).

Evidência: `parallax-build/smoke-c4-demo.txt`, `parallax-build/smoke-c4-demo.png`.
