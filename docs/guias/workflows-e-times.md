# Workflows e times

**Workflows** encadeiam passos do Claude Code num grafo: cada passo roda um agente, uma instrução
solta ou um membro de time, e o resultado de um passo alimenta o próximo. **Times** são
organogramas de agentes com cargo, que recebem tarefas da Pamis e delegam entre si. Para montar
o primeiro, siga [Workflows e times: primeiros passos](workflows-primeiros-passos.md).

Tudo roda na sua máquina, com o Claude Code instalado e o seu login: a Pamis não tem servidor
nem chave de API própria.

## Onde fica

| Tela | O que tem |
| --- | --- |
| **Workflows** (`/workflows`) | abas Workflows e Execuções; estado do Claude Code |
| **Agentes e Skills** (`/catalog`) | abas Agentes e Skills, com o filtro de time |
| Editor (`/workflows/<id>`) | canvas com paleta, propriedades, Problemas e Opções |
| Execução (`/workflows/runs/<id>`) | o grafo com o estado de cada nó, passos, logs e custo |
| **Times** (`/teams`) | lista de times; cada time com Organograma, Tarefas, Entrada, Fila e Configuração |
| Tarefa | selo do time, blocos **Time** e **Workflow**, botão **Rodar workflow** |
| Lista de tarefas | selo do time, filtro **Time**, **Enviar ao time…** no lote |

A barra de status mostra as execuções ativas, e a paleta (++ctrl+k++) leva às execuções e aos
times.

## Nós

| Nó | Faz |
| --- | --- |
| **Início** | ponto de entrada; mostra o gatilho que vale |
| **Agente** | roda um agente com o prompt; skills extras só neste passo |
| **Instrução** | roda o Claude Code sem agente, com uma instrução solta |
| **Membro** | chama um cargo do time (o agente dele, com cargo e responsabilidade); só em workflow de time |
| **Condição** | escolhe a saída Sim ou Não: por regra pronta (deu certo, falhou, contém o texto, expressão regular) ou por IA |
| **Pergunta** | para a execução e manda uma pergunta ao Feed: Confirmar ou negar (segue por Sim ou por Não) ou Texto (a resposta vira a saída); prazo opcional |
| **Fim** | encerra a execução como ok ou falhou |

Uma ligação que volta a um nó anterior passando por uma Condição vira **laço**, com limite de 1 a
10 voltas. No limite, a execução pausa e pergunta o que fazer.

## Variáveis no prompt

| Variável | Valor |
| --- | --- |
| `{{entrada}}` | o texto dado ao rodar (no time, em cadeia, a saída do workflow anterior) |
| `{{anterior}}` | a saída do passo anterior |
| `{{no.<id>.saida}}` | a saída de um nó específico |
| `{{task.nome}}`, `{{task.notas}}` | a tarefa da execução (gatilho "Pela task" ou entrega ao time) |
| `{{time.nome}}`, `{{membro.cargo}}` | o time e o cargo do membro |

## Gatilhos

- **Manual**: botão Rodar (central, editor, tarefa) ou o MCP.
- **Pela task**: o workflow aparece no campo Workflow da tarefa e no Rodar a partir dela.
- **Agenda**: Diário, Dias da semana ou Intervalo em horas. Só com o app aberto (na bandeja vale);
  hora perdida roda uma vez ao abrir; com execução ativa ou erro no grafo, a vez é pulada.
- **Tarefa recebida**: o workflow está na entrada de um time.

## Execução

- O app roda no máximo **2 execuções ao mesmo tempo**, uma por time e uma por workflow fora de time;
  as outras esperam na fila.
- **Pasta**: a da tarefa (ou do projeto dela), depois a do workflow, a do projeto do workflow, a do
  time e por fim a pasta pessoal. O modal Rodar mostra a que vale, e "Copiar comando" abre o
  `claude --resume` nessa pasta.
- **Permissões**: Restrita (padrão: só as ferramentas liberadas) ou Acesso total, que pede
  confirmação a cada execução. Na Restrita, quando o passo precisa de uma ferramenta fora da lista,
  ele pergunta no **Feed** e espera: Permitir libera só aquela vez, Negar faz o passo seguir sem
  ela, e "Sempre permitir … neste workflow" grava a regra no workflow, e nenhum passo dele volta a
  perguntar por ela, nem na execução em curso. As regras ficam em Opções do workflow →
  Permissões → **Ferramentas permitidas**, com a execução que as liberou e o link para o pedido no
  Feed; ali dá para remover uma regra ou adicionar outra à mão (ex.: `Bash(npm run lint:*)`). Se o app fechar com o pedido aberto, o passo retoma pela
  sessão do Claude Code quando você responder.
- **Limites**: tempo limite e teto de gasto por passo (Opções do workflow) e, no time, teto de
  gasto por execução. O teto é aproximado: o Claude Code confere depois do turno.
- Execuções e logs ficam **7 dias** depois de terminar e então são apagados. Os logs não entram no
  backup.
- **Aguardando você**: na Pergunta (ou quando um passo pergunta pelo Feed), a execução fica em
  "Aguardando você", sem processo aberto. Responda no Feed, na tela da execução ou por um cliente
  MCP. O tempo esperando não conta no limite do passo; a fila do time espera junto, mas a vaga das 2
  execuções fica livre. Com prazo, sem resposta a pergunta expira: Confirmar segue por Não, Texto
  termina como falhou. Cancelar a execução expira as perguntas dela.
- Fechar o app com execução rodando ou pausada: ao abrir, ela aparece como **falhou**. A que está
  aguardando você continua aguardando, e segue quando você responder.

## Times

- **Organograma**: cada membro tem cargo, responsabilidade, agente e um chefe. Membro sem chefe é
  **líder**; "Desligar do chefe" faz dele líder do próprio ramo.
- **Delegação**: um membro com **Pode delegar** passa trabalho a um **subordinado direto**, um por
  vez. Os limites do time valem para a execução inteira: profundidade (padrão 3), delegações (10) e
  teto de gasto (US$ 5).
- **Modo iterativo**: desligado por padrão, o membro trabalha sozinho até o fim. Ligado no painel
  do membro, ele pode parar e perguntar a você quando faltar uma decisão que só você pode tomar
  (pela tool `ask_user`): a pergunta chega no Feed, Confirmar ou texto, e o passo espera a resposta
  sem contar no limite de tempo. O cartão do membro mostra "Modo iterativo: pergunta a você".
- **Entrada**: os workflows que rodam quando o time recebe uma tarefa, em ordem, **em cadeia** (a
  saída de um vira `{{entrada}}` do próximo; uma falha cancela o resto da cadeia) ou **isolados**.
- **Fila**: uma tarefa por vez por time. A tarefa vai para Executando quando a vez dela chega, para
  Aguardando se algo pausa ou falha e para Próximas quando o recebimento termina bem. Tarefa
  bloqueada por dependência não pode ser entregue.
- **Agentes do Claude Code**: o membro pode usar um agente instalado no Claude Code. Agente da pasta
  `.claude` de um projeto só existe quando o passo roda na pasta desse projeto; fora dela o passo
  falha com o motivo.

## Excluir

- Workflow com execução ativa não é excluído; ao excluir, o histórico de execuções sai junto e as
  tarefas que usavam o workflow ficam sem workflow.
- Time com tarefas, workflows ou execução ativa não é excluído.
- Membro usado em nó Membro não é apagado; os subordinados de quem sai passam ao chefe dele.
- Agente ou skill em uso não é apagado.

## Pelo MCP

Um assistente conectado ao [servidor MCP](../integracoes/mcp.md) monta e roda tudo isso:
`list_workflows`, `workflow_guide`, `write_workflow`, `manage_agents`, `manage_teams`,
`run_workflow` e `workflow_runs`. Lista em [Ferramentas MCP](../comandos/ferramentas-mcp.md#workflows-e-times).

## Dados e privacidade

Workflows, times e execuções ficam só no banco local. Não vão ao Notion, ao Jira nem ao Google.
Cada passo fala com o app por um token MCP próprio, que vale só enquanto o passo roda.
