# G00 — revisão interna da cláusula V3.2 §11 — 2026-12-23

## Fontes e escopo

- Normativo integrado §11, corpo linha 36: `integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, SHA-256 `AA9AD159E37E7386975ACDD4D4F50162A7A67874C2F`.
- Matriz V4.1: `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Rascunho examinado: SHA-256 `759C39CC41A0E6D1CCC3F60B19161E458C6EBD96876AAFD152B635DA76DC7697`.
- Revisor: agente interno independente; somente leitura, sem rede/provedor. Não equivale às revisões obrigatórias de DeepSeek/Qwen.
- Follow-up de leitura após os ajustes de §11: sem issue adicional; candidato atualizado SHA-256 `254C48FE4F91C5E907A42FC163022A0F4F637538F34C9468705F03B6AB5F0026`.

## Resultado

As sete relações V32-11 são `PARTIAL` como cobertura documental: todas têm alguma sobreposição nos IDs citados e lacunas específicas. Isso não prova implementação. O principal risco de redação é atribuir à matriz critérios adicionais mais fortes que o texto atual contém. Em particular:

- Threat model por cada host/runtime/plugin/workspace/storage/provider, com ligação explícita ameaça→controle→teste→risco residual: a matriz cobre identidade, workspace, perfil e fronteiras de efeito, mas não a cobertura sistemática toda.
- Isolamento server-side: G02/U10/D05 são sobreposição real; isolamento em cada caminho e revogação de operação em voo devem ser tratados como lacunas apenas quando o campo exato de cada ID não os exigir já.
- Transporte: preservar a distinção local stdio/remoto. G09 não comprova sozinho a fronteira local; vincular a afirmação remota diretamente a D04/N10. Não inferir OAuth implementado.
- Ameaças negativas, entradas não confiáveis e approval gates: existência de nomes/temas não prova testes aprovados por superfície/origem nem cobertura de todas as categorias enumeradas.
- Redaction/retention/crypto: há sobreposição de redação, retenção, exportação, exclusão, restauração e auditoria. Escopo de criptografia/chaves e integridade por armazenamento só podem ser chamados de lacuna onde os critérios exatos não os cobrem; telemetria não prova imutabilidade.

## Consequência para o candidato

Nenhuma das sete linhas §11 deve ser marcada como `ABSENT` sem uma nova comparação textual. Manter `PARTIAL` é defensável como relação documental, mas a célula de residual precisa separar obrigações literais do V3.2 de critérios adicionais propostos. Todos os estados de implementação da matriz continuam `NOT_VERIFIED`. Não há aprovação de release nem fechamento de requisito.

