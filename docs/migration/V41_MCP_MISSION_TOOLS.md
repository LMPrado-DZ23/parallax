# Parallax MCP: projetos e missões locais

Este documento descreve as ferramentas MCP que conectam um cliente stdio ao registro
de projetos e ao runtime local do Parallax Desktop. Elas complementam as ferramentas
de conversa e inferência existentes; não transformam uma resposta de modelo em uma
execução de tarefa.

## Ferramentas disponíveis

| Ferramenta | Entrada | Efeito |
| --- | --- | --- |
| `conversation_history_request` | `conversation_id` | Solicita consentimento nativo para leitura do texto visível desta conversa, incluindo novas mensagens. Retorna uma capacidade temporária após aprovação. |
| `conversation_history_read` | `conversation_id`, `capability` | Lê apenas os papéis e textos da conversa autorizada. Não inclui prompts de sistema, anexos, raciocínio ou configuração de provedores. |
| `conversation_history_revoke` | `capability` | Revoga a autorização individual. O menu Privacidade do desktop revoga todas as autorizações de histórico. |
| `cli_inventory` | Sem argumentos | Lista CLIs conhecidas e resultado de detecção local sem lançar os executáveis. Detecção não significa capacidade de executar tarefas. |
| `list_projects` | Sem argumentos | Lista IDs, nomes e disponibilidade de projetos registrados no app; não retorna caminhos locais. |
| `acp_profiles` | Sem argumentos | Lista IDs opacos e versões de perfis ACP; não retorna caminhos de executáveis, imagens ou credenciais. |
| `mission_list` | `project_id`, `limit` opcional (1–200), `cursor` opcional (dígitos) | Lê resumos limitados das missões do projeto registrado. |
| `mission_status` | `project_id`, `mission_id` | Lê status, uso e metadados de propostas; omite conteúdo de arquivos staged. |
| `mission_claim` | `mission_id`, `identity`, `lease_ms` e `lease_token` opcionais | Adquire ou renova lease cooperativa da missão no workspace de runtime atualmente selecionado. `project_id` é injetado pelo processo principal; o cliente MCP não escolhe outro projeto. O token retornado deve ser tratado como segredo operacional. |
| `mission_release` | `mission_id`, `token` | Libera a lease com o token recebido de `mission_claim`, sempre no workspace de runtime selecionado. |
| `mission_staged_proposals` | `mission_id` | Lê metadados e hashes das propostas staged no runtime selecionado. O conteúdo não é incluído no manifesto. |
| `mission_staged_proposal_read` | `mission_id`, `task_id`, `path`, `part` (`base` ou `proposal`) | Retorna a versão selecionada de um arquivo em Base64, com hash e digest da proposta; cada parte tem limite de 256 KiB no runtime. Não aplica arquivos. |
| `mission_staged_proposals_discard` | `mission_id`, `expected_digest` | Solicita descarte das propostas staged. Exige confirmação nativa, digest atual e todas as tarefas em estado terminal; não altera arquivos do workspace. |
| `budget_reservations_list` | `limit`, `offset` opcionais | Lê uma página limitada de reservas de chamadas ainda não liquidadas no workspace de runtime selecionado. Não libera reservas nem chama provedores. |
| `mission_start_provider` | `request_id` UUID e `request` completo de missão provider | Solicita missão API/OAuth usando os alvos e orçamento declarados. O app valida o pedido e exige consentimento nativo antes de abrir o gateway. Repetir o mesmo `request_id` e payload reutiliza o ID derivado da missão. |
| `mission_start_acp` | `request_id` UUID, `project_id`, `goal`, `executor_profile_id`, `reviewer_profile_id`, `acceptance_criteria` opcional (até 10 itens) | Solicita uma missão ACP local com executor e revisor distintos. Exige aprovação no diálogo nativo do app. |
| `mission_pause` | `project_id`, `mission_id` ou `job_id` com `lease_token` opcional | Solicita pausa de missão Parallax ou job ativo da sessão selecionada; exige confirmação nativa. |
| `mission_resume` | `project_id`, `mission_id` ou `job_id` com `lease_token` opcional | Retoma missão Parallax com confirmação nativa. Para sessão Parallax o lease fica interno; para job avulso do runtime, o novo lease só é retornado após aprovação. Provedores podem gerar cobranças. |
| `mission_cancel` | `project_id`, `mission_id` ou `job_id` com `lease_token` opcional | Solicita cancelamento de missão Parallax ou job ativo da sessão selecionada; exige confirmação nativa. Chamadas já enviadas podem continuar cobradas. |

IDs de projeto e perfis devem vir das ferramentas de listagem. O runtime revalida o
registro do projeto, os perfis cadastrados e os critérios no processo principal do
app; o cliente MCP não fornece caminhos de workspace, comandos ou credenciais.

## Consentimento, isolamento e repetição

`cli_inventory` retorna aliases, categoria, rótulos, basename dos caminhos encontrados,
estado de instalação, adaptadores e capacidade declarada. O bridge rejeita neste
momento qualquer adaptador de execução de tarefa ou capacidade diferente de
`discovery_only`; assim a ferramenta não apresenta CLIs descobertas como executores
funcionais. O inventário provém da descoberta estática no runtime e não executa
`--version`, `--help` ou comandos do binário.

`mission_start_acp` só é atendida quando o Parallax Desktop está aberto. O app mostra
o projeto, a pasta autorizada, o objetivo, os critérios e os perfis selecionados em
um diálogo nativo. Cancelar o diálogo não inicia a missão.

`mission_start_provider` também depende do Desktop aberto e usa a validação principal
de `dz23-mission-consent` antes de consultar credenciais ou abrir o gateway. O diálogo
expõe alvos, preços declarados e limites contábeis locais; esses limites não representam
um teto de fatura do provedor. O MCP bridge valida o envelope, enquanto a validação
completa do plano, alvos e orçamento ocorre no processo principal. Nenhum provedor é
chamado pelos testes de transporte desta operação.

O perfil executor pode preparar alterações em staging isolado. O perfil revisor é
distinto e somente leitura. A missão ACP não recebe credenciais API/OAuth e roda sem
rede; uma tarefa que dependa de serviço remoto não funciona nesse modo. Nenhuma
proposta é aplicada nem commitada automaticamente.

Pausa, retomada e cancelamento MCP também exigem confirmação nativa do proprietário.
Cada ação é novamente vinculada ao projeto registrado e ao ID da missão no processo
principal. A retomada valida que o job exato está pausado; após timeout ou estado
incerto, a sessão exige reconciliação antes de repetir.

As ferramentas de lease só ficam disponíveis para a concessão do workspace de runtime
selecionado, com os escopos `mission:lease` e `memory:write`. O app injeta o ID do
projeto dessa concessão; o cliente não pode escolher nem ampliar o escopo de projeto.
Leases coordenam harnesses cooperantes e não são mecanismo de autenticação. `identity`
é informativo. O token de claim é devolvido ao chamador para renovação/liberação e não
deve ser gravado em logs.

As ferramentas de propostas staged também usam somente o workspace de runtime
selecionado. O manifesto retorna caminhos e hashes; `mission_staged_proposal_read`
retorna uma parte por vez em Base64 para manter as respostas MCP dentro do limite do
bridge. O descarte valida o digest atual antes de abrir a confirmação nativa e o
runtime revalida o estado terminal antes da mutação.

O cliente deve reutilizar o mesmo `request_id` UUID ao repetir a mesma chamada. O app
deriva um ID de missão estável do identificador e do conteúdo validado do pedido; um
início repetido de missão ativa consulta o mesmo job. Um resultado de início incerto
deve ser reconciliado antes de tentar outro pedido.

## Bridge local

O servidor stdio comunica-se com o processo principal do app por um endpoint HTTP
temporário ligado somente a `127.0.0.1`, usando um bearer aleatório guardado no
diretório local do Parallax. O bridge valida loopback, token, formato e tamanho das
mensagens, limita operações concorrentes e remove seu descritor ao encerrar, se ele
ainda for o dono daquele arquivo. Falhas são retornadas sem caminhos internos ou
detalhes de credenciais.

## Verificação e limites conhecidos

- `src/main/dz23-mcp-runtime-bridge.test.ts` cobre autenticação local, validação de
  pedidos, projeção de projetos/perfis, omissão de conteúdo staged e despacho da
  solicitação ACP e ações de ciclo de vida por callbacks controladas.
- `src/mcp/runtime-bridge.test.ts` cobre o limite de tamanho de resposta do cliente.
- `src/mcp/server.test.ts` exercita os nomes, schemas e chamadas de ferramenta por
  um cliente MCP em transporte em memória, incluindo claim/release com callbacks
  controladas.
- `src/mcp/runtime-bridge.integration.test.ts` conecta o servidor MCP às rotas HTTP
  reais de loopback do bridge, com callbacks de desktop controladas.
- `src/mcp/packaging.test.ts` verifica o servidor stdio empacotado e os nomes
  declarados no MCP Bundle.

Essas provas não demonstram ainda a interação completa com uma janela Electron real,
Docker real, executores ACP reais ou clientes MCP comerciais. Essa homologação segue
`NOT_VERIFIED`; a presença do tool no manifesto não prova que uma missão real foi
iniciada ou concluída.
