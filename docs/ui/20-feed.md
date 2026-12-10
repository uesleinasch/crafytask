# Feed — sino do header e painel

O lugar para tudo o que a Pamis quer contar ou perguntar: avisos de workflows, times, prazos,
integrações, MCP e sistema, e as perguntas que esperam resposta. Regras de desenho no guia §7 (sino)
e §8 "Feed"; protótipo: o sino no header e `#feed`. Cada entrada é um **item do Feed**; "notificação
do sistema" é só o aviso nativo do sistema operacional.

Os dados vêm de `hooks/useFeed.ts`: `useFeedCounts` (`feed:counts`) e `useFeed(filtros)`
(`feed:list`), os dois relidos no evento `feed:refresh`, que o main emite em toda escrita (publicar,
marcar, responder, poda). As regras puras de exibição (destino do clique, contexto, grupos por dia,
texto da resposta) ficam em `lib/feedView.ts`.

## Sino (`components/shell/FeedBell.tsx`)

- Botão padrão do header com o ícone `Bell`, entre Aparência e Nova tarefa.
- `Badge` pequeno com o número de **não lidos**, na cor primária; com pergunta esperando resposta,
  na cor de aviso (`warning`). O texto do badge usa `colorTextLightSolid` (o `onPrimary` da paleta),
  legível nos dois temas.
- Dica e rótulo acessível dizem as duas contas: "Feed: 6 não lidos, 3 precisam de você" (ou "Feed:
  Nenhum não lido").
- Clicar abre e fecha o painel.

## Painel (`components/feed/FeedDrawer.tsx`)

`Drawer` à direita, 420px (tela cheia abaixo de `sm`). Só busca os itens enquanto está aberto.

- **Título** Feed; no `extra`, **Marcar todas como lidas** (`CheckCheck`, desligado sem não lidos)
  e **Configurar o Feed** (`Settings2`, abre `/settings?section=feed`; até a seção Feed
  existir em Configurações, abre a última seção usada).
- **`Segmented` em bloco**: Todos, Não lidos e Precisam de você ("Para você" abaixo de `sm`), com as
  contas em mono.
  - Todos: até 100 itens mais recentes e, sempre, todas as perguntas esperando (lidas à parte, para
    nenhuma ficar de fora pelo limite). As perguntas esperando vêm no grupo "Precisam de você"
    (`MessageCircleQuestion` em `warning`) no topo.
  - Não lidos: `unread: true`. Precisam de você: `state: 'aguardando'`.
- **Grupos por dia** (Hoje, Ontem, "Sexta-feira, 13 de novembro"; o ano aparece quando não é o
  atual), do mais novo ao mais velho, cada um com a conta em mono. Cada grupo é uma lista
  (`role="list"`, itens `listitem`).
- **Vazio**: `Empty` com o texto da aba ("O Feed está vazio…", "Tudo lido.", "Nenhuma pergunta
  esperando você."). Carregando: `Spin`. Falha na primeira leitura: `Empty` com Tentar de novo.
- **Rodapé**: "Lidos e respondidos somem em 30 dias" e **Abrir o Feed** (`ArrowRight`), que leva a
  `/feed` com o filtro da aba (`?state=nao_lido` ou `?state=aguardando`). A rota `/feed` chega com a
  tela do Feed (N.3); até lá o link abre uma área vazia.

### Item (`components/feed/FeedListItem.tsx`)

Reaproveitado pela tela `/feed` abaixo de `md`.

- Ícone em quadro de 28px (`FeedIcon`): o da origem (Workflow `Waypoints`, Time `UsersRound`, Prazo
  `CalendarClock`, Integrações `RefreshCw`, MCP `Cable`, Sistema `Monitor`), ou
  `MessageCircleQuestion` para pergunta e `ShieldQuestion` para permissão. Cor `warning` para
  pergunta esperando e aviso, `error` para falha, `textSecondary` no resto (`feedIcons.ts`).
- Linha de cima: origem (com a sub-origem e "permissão", reticências), hora em mono e o ponto
  primário de não lido.
- Título (um `button`, que leva o foco do teclado; até 2 linhas, quebra em qualquer ponto), texto em
  até 2 linhas e o contexto (workflow, execução, passo, membro · time, tarefa; números em mono) numa
  linha com reticências.
- Pergunta: a peça de resposta (abaixo). Botão **Marcar como lido / não lido** (`MailOpen`/`Mail`).
- Não lido: fundo `primarySoft` (variável `--ct-feed-unread`, posta no próprio item, um pouco mais claro no hover) e título
  em 600.
- **Clique** marca como lido e leva ao destino: `route` do item; sem ela, a execução, a tarefa, o
  time ou o workflow (`feedRoute`). Sem destino, só marca como lido e o painel fica aberto.

### Peça de resposta (`components/feed/FeedAnswer.tsx`)

A mesma no painel e na tela. Grava por `feed:answer`, que marca o item como lido; sucesso avisa por
`message` ("Resposta enviada: a execução #66 segue."), falha mostra o erro do main.

- **Confirmar ou negar**: Confirmar (primário, `Check`) e Negar (`X`, padrão).
- **Texto**: `TextArea` de 2 a 6 linhas, até 2.000 caracteres, "Ctrl+Enter envia" e Responder
  (`Send`, desligado vazio).
- **Permissão de ferramenta**: a ferramenta e a entrada num bloco mono que quebra em qualquer ponto,
  o `Checkbox` "Sempre permitir `<regra>` neste workflow" e Permitir (primário, `ShieldCheck`) e
  Negar. Marcado, Permitir envia `sempre`.
- **Respondida**: `CircleCheck` "Você respondeu **Confirmado** às 16:25" (dia e hora quando não é
  hoje; "(sempre neste workflow)" quando foi `sempre`). **Expirada**: `Hourglass` "Expirou sem
  resposta." e o motivo.
