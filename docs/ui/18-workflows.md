# Workflows — rota `/workflows`, `/workflows/agents/:id` e `/workflows/skills/:id`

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
há alguma em andamento; Agentes e Skills mostram quantos há com o time escolhido. Execuções ainda
mostra só um estado vazio.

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

## Abas Agentes e Skills

Tabelas em `components/workflow/CatalogTables.tsx`; dados de `useAgents`, `useSkills` e
`useClaudeDiscovery` (`claude:discover`, sem pasta de projeto: lê `~/.claude` e os plugins).

- **Linhas** (`catalogRows` em `catalog.ts`): os do banco (`agent:list`, `skill:list`) mais os
  achados no Claude Code que ainda não têm registro com `source = 'claude'` e o mesmo
  `external_name`. Os do Claude Code levam `Lock` no lugar do ícone e o selo "Claude Code" na
  Origem, e abrem só para leitura.
- **Barra**: busca (nome e descrição), origem (Todos, CrafyTask, Claude Code), "Procurar no Claude
  Code" (relê a descoberta e diz quantos achou) e "Novo agente" / "Nova skill". O filtro de time do
  topo vale aqui como na aba Workflows. Sem nenhum item do CrafyTask, um `Alert` explica e oferece
  criar.
- **Agentes**: Agente (nome e descrição com reticências e dica), Origem, Modelo ("herda" quando
  vazio), Skills (até duas e `+N`, a partir de `xl`), Usado em ("N workflows · N cargos", com a
  lista na dica, a partir de `md`; vem de `agent:usage`) e `⋯` (Editar ou Ver, Excluir…).
- **Skills**: Skill, Origem, Agentes que usam (a partir de `md`) e `⋯`.
- **Excluir** (`catalogDelete.tsx`): agente usado em workflow ou cargo, ou skill vinculada a algum
  agente, é recusado num aviso "Não dá para excluir…" com a lista de onde é usado. O main também
  recusa (agente em workflow ou cargo, skill em passo de workflow) e a mensagem dele vira o mesmo
  aviso.

## Agente e skill (`pages/AgentPage.tsx`, `pages/SkillPage.tsx`)

`:id` é o id do banco (lido com `agent:get` / `skill:get`), `novo`, ou `claude?name=<nome>` para um
item do Claude Code que ainda não tem registro. Peças em `components/workflow/CatalogEditor.tsx`.

- **Cabeçalho**: voltar para a aba, ícone, origem, nome (skill em fonte mono, placeholder
  `nome-da-skill`) e descrição ("Quando usar") editáveis no lugar, gravados ao sair do campo; à
  direita, "Salvo / Salvando… / Não salvo" e `⋯` (agente: Duplicar e Excluir…; skill: Excluir…). No
  modo novo, "Criar agente" / "Criar skill" grava tudo de uma vez e volta para a aba.
- **Instruções / Corpo**: o editor de notas (`TaskNotesEditor`) sem dono de assets (`owner={null}`):
  sem colar nem soltar imagem e sem o item Imagem no menu `/`. O texto é Markdown no banco
  (`agents.instructions`, `agent_skills.body`) e vira o documento do editor e volta por
  `shared/catalogMarkdown.ts`, sobre `notesMarkdown.ts` e `markdownToProsemirror.ts`. Um frontmatter
  no começo do texto fica fora do editor e volta igual ao salvar (o do `SKILL.md` é gerado na
  execução a partir de nome e descrição). Grava 400 ms depois da última tecla.
- **Lateral do agente**: Configuração (Modelo com "Herdar do workflow" e as sugestões opus, sonnet e
  haiku; Ferramentas em tags), Skills vinculadas (vincular uma skill do Claude Code cria o registro
  dela; `X` desvincula), Usado em (workflows) e Usado pelos membros (cargo · time).
- **Lateral da skill**: Configuração (só a explicação) e Agentes que usam.
- **Do Claude Code**: `Alert` "… · só leitura" com o arquivo de origem, campos desabilitados, seção
  Arquivo com o caminho para copiar. O CrafyTask não copia o texto do arquivo: o Claude Code o lê na
  hora de rodar.
- Abaixo de `lg`, a lateral desce para baixo do editor.

O campo Time do protótipo ainda não aparece: entra com a tela de Times.

## Modal Rodar (`RunWorkflowModal`)

Entrada (`{{entrada}}`), Task (só quando o workflow usa `{{task.*}}`; tasks ativas), e o resumo de
pasta, modelo, permissão e limite por passo. Com uma execução do workflow em andamento, avisa e o
botão vira "Pôr na fila". Workflow com acesso total exige marcar "Entendo e quero rodar com acesso
total" a cada vez. `Ctrl+Enter` roda.

O editor (`/workflows/:id`) e a tela da execução (`/workflows/runs/:id`) ainda não têm rota: até lá,
abrir um workflow ou uma execução mostra o shell vazio.

## Sidebar

Item Workflows (`Waypoints`) no grupo Automação, com o número de execuções pausadas esperando você.
