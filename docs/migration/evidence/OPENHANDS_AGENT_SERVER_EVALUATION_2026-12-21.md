# OpenHands Agent Server / Agent Canvas — avaliação de encaixe no Parallax — 2026-12-21

## Pergunta

OpenHands tornaria o Parallax mais completo ao integrar agentes CLI como executores e revisores? Avaliação documental atual, comparada ao checkout local. Não é prova de execução nem autorização para adicionar um quarto runtime.

## Evidência consultada

Fontes oficiais acessadas em 2026-12-21:

- OpenHands Agent Canvas README: https://github.com/OpenHands/OpenHands
- Arquitetura Agent Canvas: https://github.com/OpenHands/OpenHands/blob/main/docs/architecture.md
- Agentes ACP: https://github.com/OpenHands/OpenHands/blob/main/docs/ACP_AGENTS.md
- Exemplo ACP em Docker: https://github.com/OpenHands/OpenHands/blob/main/examples/acp-docker/README.md
- Manifest de `@openhands/agent-canvas`: https://github.com/OpenHands/OpenHands/blob/main/package.json

O README atual define o Agent Canvas como frontend/control center, com backend Agent Server separado. A arquitetura declara que o Canvas não executa ações, não oferece sandbox e não hospeda credenciais fora do backend configurado. O Agent Server/SDK é outro repositório e implementa a API canônica; Automations também é um serviço/repositório separado. O manifest atual registra licença MIT e requisito Node >=24 para o pacote Canvas; isso não determina sozinho o custo de embutir o Agent Server Python nem as licenças de todos os componentes transitivos.

A documentação ACP atual descreve Claude Code, Codex, Gemini CLI, Pi/OpenCode em backend local, além de comando ACP customizado. O backend local pode consultar modelos reportados pelo provedor por `POST /api/acp/models`. Em Docker, exemplos transferem credenciais para o secret store do Agent Server e o SDK as materializa para o CLI na inicialização. A documentação alerta que CLIs concorrentes do mesmo provedor compartilham HOME/data-dir no container e podem disputar arquivos; o isolamento de data-dir por conversa ainda não é exposto pelo TypeScript client documentado. Estas são capacidades declaradas/documentadas, não reprodução feita neste checkout.

## Comparação com o Parallax local

- O Parallax já tem composição ACP offline e isolada por container, seleção de dois perfis, estágio de alterações, revisor read-only, consentimento nativo, binding e MCP. Arquivos relevantes: `src/main/index.ts`, `src/main/dz23-acp-profile-catalog.ts`, `src/main/dz23-acp-adaptive-route.ts`, `integrations/agents-runtime/src/acp-runtime-composition.js` e testes adjacentes.
- O fluxo ACP atual do Parallax não passa credenciais API/OAuth para containers e não tem rede. Isso reduz o risco de exfiltração, mas também impede usar diretamente muitas CLIs que precisam de login remoto.
- Agent Server poderia preencher a lacuna de execução de CLI autenticada e descoberta de modelos; não resolve por si só as políticas DZ23 de consentimento, permissões por missão, escopo do workspace, orçamento, isolamento do auditor, recuperação, cancelamento, propostas staged, decisão de rota, nem prova de identidade/faturamento.
- Um backend OpenHands com credenciais/rede muda materialmente o boundary de segurança do ACP atual. O segredo seria armazenado/resolvido pelo Agent Server e teria de ser restrito ao CLI/conversa autorizada. Não se pode ligar tal backend ao caminho offline atual sem separar perfis/modos e revalidar a ameaça de exfiltração, egress, concorrência de HOME, logs, backup e remoção de credenciais.
- Incorporar Agent Canvas como UI conflita com a decisão do proprietário de manter a identidade, layout e interface Parallax. O Canvas completo e o seu Agent Server também recriariam camada de conversa/backend concorrente. Não recomendo incorporá-los como produto visual/orquestrador.

## Decisão técnica provisória

**Não adotar o OpenHands inteiro nem importar Agent Canvas.** Manter o Parallax como interface e autoridade de missões. Avaliar somente um adaptador backend opcional para Agent Server, se um experimento isolado provar que ele habilita um CLI/subscription requerido que a implementação ACP atual não consegue executar e que a governança Parallax consegue envolver sem perder controle.

A licença MIT do Canvas torna a inspeção/reutilização do código possível sob seus termos, mas não justifica dependência. A via de menor acoplamento seria um processo/backend Agent Server versionado e opcional, acionado pelo runtime Parallax por contrato local tipado; a interface e o estado canônico de missão continuariam em Parallax. A compatibilidade de versão, autenticação local, CORS, segredo, cancelamento e lifecycle precisam de implementação e testes. Nenhuma API de Agent Server foi chamada ou integrada nesta avaliação.

## Menor experimento que reduz a incerteza

1. Em worktree throwaway e sem tocar no fluxo principal, fixar uma release concreta do Agent Server/SDK e sua imagem por digest, além do commit do Canvas/docs usados.
2. Usar apenas um CLI instalado e uma conta de teste cuja autenticação/custo esteja autorizado; nenhuma credencial deve ir a provedor adicional além do próprio CLI configurado. Se isso exigir cobrança, não executar sem autorização específica.
3. Expor ao serviço uma pasta temporária descartável com um arquivo-canário. Verificar descoberta/autenticação do CLI, início e cancelamento, que o canário e arquivo fora do escopo não sejam modificados, e limpeza/restauração de segredos e volumes.
4. Capturar contratos e logs sanitizados. O Agent Server não decide o modelo autorizado, não abre acesso global ao workspace, não confirma aplicação de patch e não inicia o auditor.
5. Fazer o DZ23 iniciar o auditor separadamente com apenas especificação, diff e evidências selecionadas, nunca resposta/raciocínio do executor, e testar bloqueio com identidade igual ou desconhecida.
6. Comparar tarefas idênticas contra o ACP Parallax atual, incluindo latência, dependências de distribuição, memória, superfície de segurança e comandos de manutenção. Descartar se não houver ganho concreto ou se o isolamento/autoridade não puderem ser reconstituídos.

## Critérios de aceite para eventual integração

- Uma única UX/identidade Parallax e sem perda do fluxo ACP offline atual.
- Adaptador versionado; health/readiness, timeout, cancelamento, shutdown e limpeza verificáveis.
- ACL do backend limita projeto, arquivos, rede e segredos à missão consentida; endpoint local autenticado contra páginas/processos não confiáveis.
- Nenhum segredo do Agent Server aparece no renderer, logs, exportações ou perfil compartilhado com inferência.
- O Parallax controla rota, consentimento, política, tarefa, binding/recovery e aprovação de patches. OpenHands não pode iniciar trabalho fora do request aprovado.
- Executor e auditor usam sessões e contextos isolados; evidência de diversidade real suficiente ou estado explícito `NOT_VERIFIED` que impeça alegar independência.
- Testes negativos para path escape, rede, credential leak, concorrência de autenticação, provider identity desconhecida, custo desconhecido, cancelamento e falha parcial.
- Build de distribuição reproduzível, licença/SBOM verificados e rollback que remove o adaptador sem migrar estado canônico.

## Resultado

OpenHands tem potencial para completar **a camada de conexão/execução ACP autenticada**; não é um substituto completo do Parallax/DZ23. Ganho líquido ainda **NOT_VERIFIED**. Nenhuma dependência foi instalada, nenhum backend foi iniciado, nenhuma credencial/provedor foi usado e nenhum arquivo da matriz V4.1 foi promovido.
