# G00 — revisão interna da cláusula V3.2 §10 — 2026-12-23

## Fontes e estado da revisão

- Normativo integrado §10, corpo linha 33: `integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, SHA-256 `AA9AD159E37E7386975ACDD4D4F50162A7A67874C2F`.
- Matriz V4.1: `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Rascunho no momento da revisão: SHA-256 `759C39CC41A0E6D1CCC3F60B19161E458C6EBD96876AAFD152B635DA76DC7697`.
- Revisor: agente interno independente; revisão somente de leitura, sem rede ou provedor. Não equivale às revisões obrigatórias de DeepSeek/Qwen.

## Conclusão provisória

As oito obrigações V32-10 têm sobreposição documental parcial nos IDs V4.1 citados; nenhuma fica comprovada por essa relação. O revisor listou oito obrigações, embora a primeira frase do retorno tenha contado sete. O checkout confirma oito linhas candidatas via `rg -n "V32-10-"`. Esse erro de contagem foi registrado; a tabela-resumo no candidato foi corrigida para 22 obrigações totais, todas com relação `PARTIAL` após a revisão de §09.

## Relação e lacunas que a revisão identificou

| Obrigação | Sobreposição observada na matriz | Lacuna que permanece; critério extra deve ser rotulado como proposto |
|---|---|---|
| CredentialBroker oficial | G02 identidade/autorização; U07 autenticação da rota e separação de shell; U10/D05 isolamento de conta/projeto. | Referência opaca do broker, ambiente mínimo e proibição de copiar tokens entre runtimes/contas/tenants não aparecem explicitamente. |
| Custo, quota, tokens e desconhecido | G05 reserva/liquidação/reconciliação e custo incerto; U08 política de rota; D06 reserva/fallback; N06 finalidade de avaliação. | Um esquema tipado que distinga custo incremental, quota de assinatura, tokens, estimativa e desconhecido, com origem/janela/proveniência, não aparece explicitamente. |
| Roteamento de candidato autorizado | G05 explica escolha entre rotas aptas; U07 prova rota por provedor/operação; U08 filtra segurança antes de qualidade/latência/custo. | A prioridade por conta autorizada com quota e candidatos locais/gratuitos verificados consta do V3.2 fornecido; desempate medido e explicação vinculada a proveniência são especificidade adicional proposta. |
| Gasto pago zero por padrão | G05 limita exposição e inclui custo incerto; D06 trata reserva/fallback. | Zero gasto incremental pago por padrão e fail-closed se preço/limite superior exigido for desconhecido não constam explicitamente nesses critérios. |
| Ledger de orçamento compartilhado | G05 cobre reserva/liquidação e concorrência; D06 rota/fallback; N06 separa orçamento de avaliação. | Ledger compartilhado persistente, caps atômicos em cada dimensão e composição de retries/revisores após restart não estão demonstrados. G04/U11 tratam execução durável, não ledger de orçamento; foram removidos como cobertura direta. |
| Não evadir quota | G05/D06 quota e fallback; U07/U08 política de rota e fallback proibido. | Proibição explícita de rodízio de contas para contornar limites/termos falta; evidência específica por adaptador é proposta adicional de teste. |
| Fallback modelo vs executor | U06 contrato/limites do agente; U07 separação provedor de texto/shell; U08 elegibilidade; G05/D06 escolha e fallback. | Estado, identidade, permissões e orçamento separados por modalidade e sem degradação silenciosa não constam explicitamente. G07 é avaliação/revisão, não prova esse fallback; removido da cobertura direta. `ROUTE-01` não é ID aceito na matriz e foi removido. |
| Política de egress por classe/destino | G02/U10 autorização e isolamento; U08 fallback proibido pela política; N04 limite de contexto de delegação. | Matriz completa classe × provedor/conta/runtime/destino, reavaliação em retry/fallback e fail-closed quando desconhecido não aparecem explicitamente. |

## Trechos de aceite exatos dos IDs centrais

- G02: “Resolver identidade pelo canal confiável, autorizar projeto, objeto e ação no serviço. Revalidar no uso e na integração.”
- G05: “Reservar exposição máxima antes do envio, liquidar uso e explicar escolha entre rotas aptas. Comprovar dois provedores reais independentes.”
- U07: “Provar rotas reais por provedor e operação; cobrir OAuth, API/ambiente e protocolos de inferência quando suportados. Catálogo, streaming e proxy local não concedem shell nem autoridade de agente.”
- U08: “Filtrar por segurança, depois classificar por qualidade, latência e custo.”
- U10: “Segregar contas, memória, cache, arquivos, logs, fila e artefatos por identidade e projeto.”
- D05: “Segregar identidade e projeto”; D06: “Conferir reserva e fallback”.
- N04: “Limitar contexto de delegação”; N06: “Distinguir avaliação, engenharia e produto”.

Todos os estados V4.1 permanecem `NOT_VERIFIED`. Esta é uma revisão de relação entre textos, não uma comprovação de software. Antes de fechar §10, ainda é necessário conferir cada ID atômico/critério contra a fonte canônica integral, inclusive itens `PLAN10-*`, e receber DeepSeek/Qwen se acessíveis sem custo adicional. O retorno interno não confirma `G07` como cobertura de fallback.

