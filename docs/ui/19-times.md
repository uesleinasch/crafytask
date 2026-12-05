# Times — rotas `/teams` e `/teams/:id`

Lista de times e a tela de cada time (`pages/TeamsPage.tsx`, `pages/TeamPage.tsx`, componentes em
`components/teams/`). Regras de desenho no guia §8 "Workflows e Times"; protótipo `#times` e `#time`.
Os dados vêm de `useTeams` (`team:list`, relido em `workflows:refresh` e nos eventos de execução).

## Lista (`/teams`)

- Frase curta do que é um time, Cards/Tabela (`ticktask:teams-view`, padrão Cards; abaixo de `md`
  só cards) e **Novo time**.
- **Card**: ponto de cor, nome (link, reticências e dica), estado da fila (`TeamQueueChip`), `⋯`;
  Líder (`Crown`, cargo · agente, ou "Sem organograma"), Membros, Tarefas (link para a aba Tarefas,
  ou "Nenhuma"), Entrada (a cadeia de workflows ligados, com a lista numerada na dica), Fila (`#id`
  da tarefa em curso, que abre a tarefa; "N na fila" quando há execução ativa sem tarefa; senão "Vazia") e o custo de 7 dias no rodapé.
- **Tabela**: Time e Fila sempre; Líder a partir de `lg`; Membros, Em curso a partir de `xl`;
  Entrada a partir de `md` (o primeiro workflow e `+N`, a lista na dica); 7 dias a partir de `xxl`.
- `⋯` e clique direito (card e linha): Abrir organograma, Tarefas, Entrada, Fila (abrem a tela do
  time na aba), Ver workflows do time (`/workflows?team=<id>`) e Excluir….
- **Vazio**: "Nenhum time ainda", com o que é um cargo, e Novo time.
- **Novo time** (`NewTeamModal`): nome e cor (`ColorSwatches`, que lê o nome da cor ao leitor de
  tela). Salvar cria e abre o time.

O estado da fila sai das execuções de topo do time (`teamQueueState` em `teamMeta.ts`): alguma
pausada é "Fila parada"; alguma na fila ou rodando, "Trabalhando" (com ponto ao vivo); senão, "Sem
fila". O custo de 7 dias soma só as execuções de topo, que já incluem as sub-execuções dos membros
(`listTeamSummaries` em `teamQueries.ts`).

## Tela do time (`/teams/:id`)

- Cabeçalho: "Times" (volta à lista), ponto de cor, nome editável no lugar (o campo acompanha o
  tamanho do texto, classe `ct-autow`; fica vermelho vazio e não salva assim), estado da fila a 8 px
  do nome, indicador de salvo, **Salvar** (Ctrl+S; texto só
  a partir de `xl`) e `⋯` (Ver workflows do time, Excluir time…).
- Salvar é automático 1,5 s depois da última mudança e ao sair da tela (`team:update` com o time
  inteiro), como no editor de workflow.
- Abas em `?tab=` (`tarefas`, `entrada`, `fila`, `config`; sem o parâmetro, Organograma), cada uma
  com ícone e contagem: membros, tarefas, workflows de entrada e execuções ativas; Fila ganha o ponto
  ao vivo quando o time trabalha. Organograma, Tarefas, Entrada e Fila ainda mostram só um aviso.
- Time inexistente: "Time não encontrado" com o botão para a lista.

## Aba Configuração (`TeamConfigTab`)

- **Geral**: Nome, Cor (`ColorSwatches`), Pasta de trabalho (campo + "Escolher pasta", o mesmo
  seletor do workflow), Modelo padrão (opus, sonnet, haiku ou outro; vazio = padrão do Claude Code).
- **Permissões**: Restrita (padrão) ou Acesso total. Acesso total pede confirmação ("Dar acesso
  total ao time?") e deixa um aviso fixo na aba.
- **Limites por execução**: profundidade (1–5 níveis), delegações (1–50) e teto de gasto (US$ 0,50 a
  100). Nos de fábrica (3, 10, US$ 5) o cartão diz "Valores de fábrica"; fora deles aparece **Voltar
  aos de fábrica**.
- **Excluir**: recusa com "Não dá para excluir o time …" quando há tarefas com o time ou workflows
  dele (`teamDeleteBlockers`); o main também recusa time usado em nó Membro ou com execução ativa, e
  o motivo aparece no mesmo aviso.

## Paleta e sidebar

- Item **Times** (`UsersRound`) no grupo Automação, acima de Workflows; `/teams/:id` mantém o item
  marcado e o título "Time".
- Ctrl+K: "Ir para Times" e, por time, "Time <nome> · organograma", "· tarefas" e "· fila"
  (grupo Times), cada um abrindo a aba.
- `open_in_app` do MCP aceita `screen: teams`.
