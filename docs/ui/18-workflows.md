# Workflows — rota `/workflows`

Central dos workflows de agentes do Claude Code (`pages/WorkflowsPage.tsx`, componentes em
`components/workflow/`). Regras de desenho no guia §8 "Workflows e Times"; protótipo `#workflows`.

## Topo

- **Time** (`Select`, ícone `UsersRound`): "Todos os times" ou "Global" (workflows sem time). Com um
  time escolhido, a lista mostra os dele e os globais (`filterWorkflows` em `workflowCentral.ts`).
- **Projeto**: aparece só quando algum workflow tem projeto (`workflows.project_id`).
- **Claude Code** (`ClaudeStatusButton`): ponto de estado + versão e validade do login. O clique abre
  um popover com binário, versão, login e MCP, e "Verificar de novo" (relê `claude:status`). O estado
  é lido uma vez ao abrir a tela.
- **Alerta** (`ClaudeStatusAlert`), só quando impede ou vai impedir:
  - não encontrado: "Como instalar" abre a documentação do Claude Code;
  - sem login: "Copiar comando" (`claude auth login`);
  - login acabando em até 3 dias: "Copiar comando" (`claude setup-token`);
  - MCP desligado: "Ligar o MCP" abre Configurações na seção MCP.

  Sem binário ou sem login, "Rodar" fica desabilitado em toda a tela, com o motivo na dica.

## Abas

`?tab=` na URL (`agents`, `skills`, `runs`; sem o parâmetro, Workflows). Abaixo de `md` as abas
viram um `Select`. A aba Execuções mostra quantas execuções houve em 7 dias e o ponto ao vivo quando
há alguma em andamento. Agentes, Skills e Execuções ainda mostram só um estado vazio.

## Aba Workflows

- Busca por nome e descrição, Cards/Tabela (`ticktask:workflows-view`, padrão Tabela; abaixo de `md`
  só cards) e "Novo workflow", que cria um workflow vazio e abre `/workflows/:id`.
- Tabela: Workflow (nome e descrição com reticências e dica), Gatilho (a partir de `lg`), Última
  execução (chip de estado, `#id` e hora; o chip abre `/workflows/runs/:id`), 7 dias (execuções e
  custo, a partir de `xl`), "Rodar" e `⋯`.
- Gatilho: agenda (`CalendarClock`, "· pausada" quando desligada), "Pela task" (`ListTodo`, quando
  algum prompt usa `{{task.*}}`) ou "Manual". Mais de um gatilho mostra `+N` e todos na dica.
- `⋯` (e clique direito no card): Abrir, Rodar…, Duplicar (a cópia nasce com a agenda desligada),
  Pausar/Retomar agenda (só com agenda), Excluir… (confirma; o histórico de execuções sai junto).
- Vazio: convite para montar um workflow ou pedir pelo MCP; com filtro, "Limpar filtros".

## Modal Rodar (`RunWorkflowModal`)

Entrada (`{{entrada}}`), Task (só quando o workflow usa `{{task.*}}`; tasks ativas), e o resumo de
pasta, modelo, permissão e limite por passo. Com uma execução do workflow em andamento, avisa e o
botão vira "Pôr na fila". Workflow com acesso total exige marcar "Entendo e quero rodar com acesso
total" a cada vez. `Ctrl+Enter` roda.

O editor (`/workflows/:id`) e a tela da execução (`/workflows/runs/:id`) ainda não têm rota: até lá,
abrir um workflow ou uma execução mostra o shell vazio.

## Sidebar

Item Workflows (`Waypoints`) no grupo Automação, com o número de execuções pausadas esperando você.
