import {
  Alert,
  Button,
  Collapse,
  Divider,
  Flex,
  Form,
  Input,
  Select,
  Switch,
  Tag,
  Tooltip,
  Typography
} from 'antd'
import {
  Crown,
  ExternalLink,
  FileText,
  Info,
  Keyboard,
  Network,
  SlidersHorizontal,
  Spline,
  Trash2,
  Unplug,
  UserRound
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { UseClaudeAgentsReturn } from '@renderer/hooks/useClaudeAgents'
import type { Agent, Workflow } from '@shared/types'
import { memberIdentity } from '@shared/teamTree'
import { Field, Section } from '@renderer/components/shell/SectionHeader'
import { KeyCombo } from '@renderer/components/shell/Kbd'
import {
  CLAUDE_AGENT,
  catalogRoute,
  claudeAgentOptions,
  type AgentOption
} from '@renderer/components/workflow/catalog'
import { F, Head } from '@renderer/components/workflow/WfProps'
import { formatUsd } from '@renderer/components/workflow/workflowCentral'
import type { Selection } from '@renderer/components/workflow/workflowEditor'
import { memberOfEdge, memberOfNode, orgLevels, reportsOf, roleOf, type OrgDraft } from './orgChart'
import type { OrgView } from './OrgNode'

const ICON = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const SHORTCUTS: [string, string][] = [
  ['Delete', 'Apaga a seleção'],
  ['Ctrl+Z', 'Desfaz'],
  ['Ctrl+Shift+Z', 'Refaz'],
  ['Ctrl+S', 'Salva agora'],
  ['Shift+1', 'Ajusta à tela'],
  ['Esc', 'Limpa a seleção']
]

type Patch = Partial<Omit<OrgDraft, 'id' | 'team_id'>>

export interface OrgPropsProps {
  view: OrgView
  claude: UseClaudeAgentsReturn
  workflows: Workflow[]
  selection: Selection
  savedId: (id: number) => number
  onUpdate: (id: number, patch: Patch, key?: string) => void
  onLink: (bossId: number, memberId: number) => void
  onLeader: (id: number) => void
  onUnlink: (id: number) => void
  onRemove: (id: number) => void
}

function Summary({ view }: { view: OrgView }): React.JSX.Element {
  const leaders = view.members.filter((m) => view.leaderIds.includes(m.id))
  const names = leaders.map(roleOf).join(', ')
  return (
    <>
      <Head icon={Network} title="Organograma" />
      <div className="ct-wf-panel-body">
        <Flex vertical gap={18}>
          <Section icon={SlidersHorizontal} title="Resumo">
            <Field label={leaders.length > 1 ? 'Líderes' : 'Líder'}>
              {leaders.length ? (
                <Flex gap={6} align="center" style={{ minWidth: 0 }}>
                  <Crown {...ICON} style={{ flex: 'none' }} />
                  <Typography.Text ellipsis={{ tooltip: names }}>{names}</Typography.Text>
                </Flex>
              ) : (
                <Typography.Text type="secondary">Nenhum</Typography.Text>
              )}
            </Field>
            <Field label="Membros">
              <span className="ct-wf-mono">{view.members.length}</span>
            </Field>
            <Field label="Níveis">
              <span>
                <span className="ct-wf-mono">{orgLevels(view.members)}</span> abaixo do líder{' '}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  · delegação vai até {view.team.max_delegation_depth}
                </Typography.Text>
              </span>
            </Field>
          </Section>
          <Section icon={Info} title="Regras">
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              Quem não responde a ninguém é líder, no topo do seu ramo; Tornar líder junta os ramos
              sob um só. Cada membro responde a um chefe; ligação que fecha ciclo é recusada. Na
              delegação livre, cada um passa trabalho só a quem está logo abaixo dele. No workflow,
              o nó Membro chama qualquer membro, em qualquer ordem.
            </Typography.Text>
          </Section>
          <Section icon={Keyboard} title="Atalhos">
            {SHORTCUTS.map(([keys, text]) => (
              <Flex key={keys} justify="space-between" align="center" gap={8}>
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  {text}
                </Typography.Text>
                <KeyCombo keys={keys.split('+')} />
              </Flex>
            ))}
          </Section>
        </Flex>
      </div>
    </>
  )
}

export function OrgProps(props: OrgPropsProps): React.JSX.Element | null {
  const {
    view,
    claude,
    workflows,
    selection,
    savedId,
    onUpdate,
    onLink,
    onLeader,
    onUnlink,
    onRemove
  } = props
  const navigate = useNavigate()
  const { team, members, agents } = view
  if (!selection || selection.kind === 'nodes') return <Summary view={view} />

  if (selection.kind === 'edge') {
    const member = memberOfEdge(members, selection.id)
    const boss = members.find((m) => m.id === member?.reports_to_member_id)
    if (!member || !boss) return <Summary view={view} />
    return (
      <>
        <Head icon={Spline} title="Reporta a" />
        <div className="ct-wf-panel-body">
          <Flex vertical gap={14}>
            <Typography.Paragraph style={{ margin: 0, overflowWrap: 'anywhere' }}>
              <b>{roleOf(member)}</b> <Typography.Text type="secondary">responde a</Typography.Text>{' '}
              <b>{roleOf(boss)}</b>
            </Typography.Paragraph>
            <Typography.Text type="secondary">
              Para trocar o chefe, puxe a base de outro membro até este, ou escolha no painel do
              membro. Desligado, ele vira líder do próprio ramo e leva quem está abaixo dele.
            </Typography.Text>
            <Tooltip title="Delete">
              <Button
                danger
                icon={<Unplug {...ICON} />}
                onClick={() => onUnlink(member.id)}
                style={{ alignSelf: 'start' }}
              >
                Desligar
              </Button>
            </Tooltip>
          </Flex>
        </div>
      </>
    )
  }

  const member = memberOfNode(members, selection.id)
  if (!member) return <Summary view={view} />
  const leader = view.leaderIds.includes(member.id)
  const soleLeader = leader && view.leaderIds.length === 1
  const boss = members.find((m) => m.id === member.reports_to_member_id) ?? null
  const subs = reportsOf(members, member.id)
  const below = new Set<number>()
  const walk = (id: number): void =>
    reportsOf(members, id).forEach((s) => {
      below.add(s.id)
      walk(s.id)
    })
  walk(member.id)
  const agent = agents.find((a) => a.id === member.agent_id)
  const issues = view.issues.filter((i) => i.node_id === selection.id)
  const set = (patch: Patch, key?: string): void => onUpdate(member.id, patch, key)
  const title = roleOf(member)

  const option = (a: Agent): AgentOption => ({ value: a.id, label: a.name })
  const agentGroups = [
    {
      label: `Do time ${team.name}`,
      options: agents.filter((a) => a.team_id === team.id && a.source !== 'claude').map(option)
    },
    {
      label: 'Globais',
      options: agents.filter((a) => a.team_id === null && a.source !== 'claude').map(option)
    },
    {
      label: 'Do Claude Code',
      options: claudeAgentOptions(
        agents.filter(
          (a) => a.source === 'claude' && (a.team_id === null || a.team_id === team.id)
        ),
        claude.pending
      )
    }
  ].filter((g) => g.options.length)
  const workflowOptions = workflows
    .filter((w) => w.team_id === null || w.team_id === team.id)
    .map((w) => ({ value: w.id, label: w.name }))
  const delegate = member.can_delegate && subs.length > 0
  const identity = memberIdentity(
    {
      member: { ...member, id: savedId(member.id), role: member.role.trim() || '<cargo>' },
      teamName: team.name,
      boss,
      reports: subs.map((s) => ({ ...s, id: savedId(s.id) }))
    },
    delegate
  )

  return (
    <>
      <Head icon={leader ? Crown : UserRound} title={`${leader ? 'Líder' : 'Membro'} · ${title}`} />
      <div className="ct-wf-panel-body">
        {issues.map((issue) => (
          <Alert
            key={issue.message}
            type={issue.level === 'erro' ? 'error' : 'warning'}
            showIcon
            title={issue.message}
            style={{ marginBottom: 8, overflowWrap: 'anywhere' }}
          />
        ))}
        <Form layout="vertical" component="div">
          <F label="Cargo">
            <Input
              value={member.role}
              status={member.role.trim() ? undefined : 'error'}
              placeholder="Ex.: Engenheiro de backend"
              aria-label="Cargo"
              maxLength={200}
              onChange={(e) => set({ role: e.target.value }, `role:${member.id}`)}
            />
          </F>
          <F label="Responsabilidade" extra="É o que o chefe lê para escolher a quem delegar.">
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 4 }}
              value={member.responsibility}
              placeholder="Uma ou duas frases"
              aria-label="Responsabilidade"
              maxLength={4000}
              onChange={(e) => set({ responsibility: e.target.value }, `resp:${member.id}`)}
            />
          </F>
          <F
            label="Agente"
            extra="Instruções, modelo, ferramentas e skills vêm do agente. O membro só dá o cargo e o lugar na árvore."
          >
            <Select
              showSearch={{ optionFilterProp: 'label' }}
              placeholder="Escolha o agente"
              aria-label="Agente"
              value={agent?.id}
              status={agent ? undefined : 'error'}
              loading={claude.busy}
              disabled={claude.busy}
              options={agentGroups}
              onChange={(v: number | string) => {
                if (typeof v === 'number') return set({ agent_id: v })
                void claude
                  .adopt(v.slice(CLAUDE_AGENT.length))
                  .then((picked) => picked && set({ agent_id: picked.id }))
              }}
              style={{ width: '100%' }}
            />
            {agent && (
              <Button
                type="link"
                size="small"
                icon={<ExternalLink {...ICON} size={12} />}
                onClick={() => void navigate(catalogRoute('agents', agent))}
                style={{ paddingInline: 0, marginTop: 4 }}
              >
                Abrir agente{agent.source === 'claude' ? ' (só leitura)' : ''}
              </Button>
            )}
          </F>
          <F
            label="Reporta a"
            extra={soleLeader ? undefined : 'Quem está abaixo dele não aparece: fecharia um ciclo.'}
          >
            {soleLeader ? (
              <Typography.Text type="secondary">
                <Crown {...ICON} style={{ verticalAlign: -2 }} /> Líder do time: fica no topo e não
                responde a ninguém.
              </Typography.Text>
            ) : (
              <Select
                placeholder={leader ? 'Ninguém: lidera o próprio ramo' : 'Escolha o chefe'}
                aria-label="Reporta a"
                value={boss?.id}
                options={members
                  .filter((m) => m.id !== member.id && !below.has(m.id))
                  .map((m) => ({ value: m.id, label: roleOf(m) }))}
                onChange={(v: number) => onLink(v, member.id)}
                style={{ width: '100%' }}
              />
            )}
          </F>
          <F label="Abaixo dele">
            {subs.length ? (
              <Flex gap={4} wrap="wrap">
                {subs.map((s) => (
                  <Tooltip key={s.id} title={roleOf(s)}>
                    <Tag
                      variant="filled"
                      icon={<UserRound {...ICON} size={12} />}
                      style={{
                        margin: 0,
                        maxWidth: '100%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4
                      }}
                    >
                      <span className="ct-ellipsis">{roleOf(s)}</span>
                    </Tag>
                  </Tooltip>
                ))}
              </Flex>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                Ninguém
              </Typography.Text>
            )}
          </F>
          <F
            label="Pode delegar"
            extra={
              subs.length
                ? `Só a quem está logo abaixo: ${subs.map(roleOf).join(', ')}. Limites do time: até ${team.max_delegation_depth} níveis, ${team.max_delegations_per_run} delegações e ${formatUsd(team.run_budget_usd)} por execução.`
                : 'Sem ninguém abaixo, não há a quem delegar.'
            }
          >
            <Switch
              checked={member.can_delegate}
              disabled={!subs.length && !member.can_delegate}
              onChange={(v) => set({ can_delegate: v })}
              aria-label="Pode delegar"
            />
          </F>
          <F
            label="Workflows que dispara"
            extra="Ele pode rodar estes sozinho, pela tool run_workflow. Viram sub-execuções e contam nos limites do time."
          >
            <Select
              mode="multiple"
              allowClear
              placeholder="Nenhum"
              value={member.workflow_ids}
              options={workflowOptions}
              showSearch={{ optionFilterProp: 'label' }}
              maxTagTextLength={24}
              onChange={(v: number[]) => set({ workflow_ids: v })}
              style={{ width: '100%' }}
              aria-label="Workflows que dispara"
            />
          </F>
        </Form>
        <Collapse
          size="small"
          ghost
          items={[
            {
              key: 'id',
              label: (
                <span style={{ fontSize: 13 }}>
                  <FileText {...ICON} style={{ verticalAlign: -2 }} /> O que o Claude Code recebe
                </span>
              ),
              children: <div className="ct-wf-log prose">{identity}</div>
            }
          ]}
        />
        <Divider style={{ margin: '8px 0 12px' }} />
        <Flex gap={8} wrap="wrap">
          {!soleLeader && (
            <Button icon={<Crown {...ICON} />} onClick={() => onLeader(member.id)}>
              Tornar líder
            </Button>
          )}
          {boss && (
            <Button icon={<Unplug {...ICON} />} onClick={() => onUnlink(member.id)}>
              Desligar do chefe
            </Button>
          )}
          <Tooltip title="Delete">
            <Button danger icon={<Trash2 {...ICON} />} onClick={() => onRemove(member.id)}>
              Apagar membro
            </Button>
          </Tooltip>
        </Flex>
      </div>
    </>
  )
}
