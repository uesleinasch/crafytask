import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Button,
  Dropdown,
  Empty,
  Flex,
  Grid,
  Input,
  Result,
  Spin,
  Tabs,
  Tooltip,
  theme
} from 'antd'
import {
  ArrowDownToLine,
  ArrowLeft,
  Ellipsis,
  ListOrdered,
  ListTodo,
  Network,
  Save,
  Settings2,
  Trash2,
  Waypoints,
  type LucideIcon
} from 'lucide-react'
import { useErrorBoundary } from 'react-error-boundary'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Team, UpdateTeamInput } from '@shared/types'
import { PageContainer } from '@renderer/components/shell/PageContainer'
import { LiveDot } from '@renderer/components/chips/LiveDot'
import { SaveIndicator } from '@renderer/components/workflow/CatalogEditor'
import { useSaveState } from '@renderer/components/workflow/useSaveState'
import { TeamConfigTab } from '@renderer/components/teams/TeamConfigTab'
import { TeamDot, TeamQueueChip } from '@renderer/components/teams/TeamLabel'
import { useTeamDelete } from '@renderer/components/teams/useTeamDelete'
import { isTeamTab, teamQueueState, type TeamTab } from '@renderer/components/teams/teamMeta'
import { useTeams } from '@renderer/hooks/useTeams'
import { inlineEditStyle } from '@renderer/lib/inlineEdit'

const ICON = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const AUTOSAVE_MS = 1500

const TAB_META: Record<TeamTab, { label: string; icon: LucideIcon; soon?: string }> = {
  org: {
    label: 'Organograma',
    icon: Network,
    soon: 'O organograma do time, com os cargos e quem responde a quem, vai aparecer aqui.'
  },
  tarefas: {
    label: 'Tarefas',
    icon: ListTodo,
    soon: 'As tarefas entregues ao time vão aparecer aqui.'
  },
  entrada: {
    label: 'Entrada',
    icon: ArrowDownToLine,
    soon: 'Os workflows que rodam quando o time recebe uma tarefa vão aparecer aqui.'
  },
  fila: {
    label: 'Fila',
    icon: ListOrdered,
    soon: 'Os recebimentos em curso e os que esperam a vez vão aparecer aqui.'
  },
  config: { label: 'Configuração', icon: Settings2 }
}

const toInput = (t: Team): UpdateTeamInput => ({
  name: t.name,
  color: t.color,
  working_dir: t.working_dir,
  default_model: t.default_model,
  permission_mode: t.permission_mode,
  max_delegation_depth: t.max_delegation_depth,
  max_delegations_per_run: t.max_delegations_per_run,
  run_budget_usd: t.run_budget_usd
})

export function TeamPage(): React.JSX.Element {
  const { id } = useParams()
  const navigate = useNavigate()
  const { showBoundary } = useErrorBoundary()
  const [team, setTeam] = useState<Team | null | undefined>(undefined)

  useEffect(() => {
    setTeam(undefined)
    const teamId = Number(id)
    if (!Number.isInteger(teamId) || teamId <= 0) {
      setTeam(null)
      return
    }
    window.api
      .getTeam(teamId)
      .then(setTeam)
      .catch((error: unknown) => {
        if (error instanceof Error && /não encontrado/.test(error.message)) setTeam(null)
        else showBoundary(error)
      })
  }, [id, showBoundary])

  if (team === undefined)
    return (
      <Flex justify="center" style={{ padding: 48 }}>
        <Spin />
      </Flex>
    )
  if (team === null)
    return (
      <Result
        status="404"
        title="Time não encontrado"
        subTitle="Ele pode ter sido excluído."
        extra={
          <Button type="primary" onClick={() => void navigate('/teams')}>
            Ir para Times
          </Button>
        }
      />
    )
  return <TeamView key={team.id} initial={team} />
}

function TeamView({ initial }: { initial: Team }): React.JSX.Element {
  const { token } = theme.useToken()
  const screens = Grid.useBreakpoint()
  const wide = screens.xl === true
  const narrow = screens.md === false
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: TeamTab = isTeamTab(tabParam) ? tabParam : 'org'
  const setTab = (next: TeamTab): void =>
    setParams(next === 'org' ? {} : { tab: next }, { replace: true })

  const summary = useTeams()?.find((t) => t.id === initial.id)
  const deleteTeam = useTeamDelete()
  const save = useSaveState()
  const [team, setTeam] = useState(initial)
  const latest = useRef(initial)
  const dirty = useRef(false)

  const change = (patch: UpdateTeamInput): void => {
    setTeam((t) => {
      const next = { ...t, ...patch } as Team
      latest.current = next
      return next
    })
    dirty.current = true
    save.markDirty()
  }

  const { track } = save
  const persist = useCallback(async () => {
    if (!dirty.current || !latest.current.name.trim()) return
    dirty.current = false
    const t = latest.current
    await track(
      window.api.updateTeam(t.id, toInput(t)).catch((error: unknown) => {
        dirty.current = true
        throw error
      })
    )
  }, [track])

  useEffect(() => {
    if (!dirty.current) return
    const timer = setTimeout(() => void persist(), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [team, persist])

  useEffect(() => {
    const pending = dirty
    const current = latest
    return () => {
      if (pending.current && current.current.name.trim())
        void window.api
          .updateTeam(current.current.id, toInput(current.current))
          .catch((error) => console.error('Falha ao salvar o time ao sair:', error))
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void persist()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [persist])

  const queue = summary ? teamQueueState(summary) : 'vazia'
  const counts: Partial<Record<TeamTab, number>> = {
    org: summary?.member_count,
    tarefas: summary?.task_count,
    entrada: summary?.entry.length,
    fila: summary ? summary.running_runs + summary.paused_runs : undefined
  }

  const remove = (): void =>
    deleteTeam(team, summary?.task_count ?? 0, () => {
      dirty.current = false
      void navigate('/teams')
    })

  const tabs = (Object.keys(TAB_META) as TeamTab[]).map((key) => {
    const { label, icon: Icon } = TAB_META[key]
    const n = counts[key]
    return {
      key,
      label: (
        <Flex component="span" align="center" gap={6}>
          <Icon {...ICON} style={{ color: token.colorTextSecondary }} />
          {label}
          {key === 'fila' && queue === 'andando' && <LiveDot />}
          {n !== undefined && (
            <span
              className="ct-wf-mono"
              style={{
                fontSize: 12,
                color: token.colorTextTertiary,
                background: token.colorBgLayout,
                border: `1px solid ${token.colorBorderSecondary}`,
                borderRadius: token.borderRadiusSM,
                padding: '0 6px'
              }}
            >
              {n}
            </span>
          )}
        </Flex>
      )
    }
  })

  const soon = TAB_META[tab].soon

  return (
    <div className="h-full overflow-y-auto">
      <PageContainer>
        <Flex vertical gap={12}>
          <div className="ct-wf-head" style={{ paddingBottom: 0 }}>
            <Flex align="center" gap={4}>
              <Button
                size="small"
                type="text"
                icon={<ArrowLeft {...ICON} />}
                onClick={() => void navigate('/teams')}
                style={{ marginInline: -7 }}
              >
                Times
              </Button>
            </Flex>
            <Flex align="center" gap={8} wrap="wrap" style={{ minWidth: 0 }}>
              <Flex align="center" gap={8} style={{ flex: '1 1 280px', minWidth: 0 }}>
                <TeamDot color={team.color} size={10} />
                <Input
                  variant="borderless"
                  value={team.name}
                  placeholder="Time sem nome"
                  aria-label="Nome do time"
                  title={team.name}
                  status={team.name.trim() ? undefined : 'error'}
                  onChange={(e) => change({ name: e.target.value })}
                  onPressEnter={(e) => e.currentTarget.blur()}
                  style={inlineEditStyle({
                    fontSize: 16,
                    fontWeight: 600,
                    flex: '0 1 420px',
                    minWidth: 120
                  })}
                />
                <TeamQueueChip state={queue} />
              </Flex>
              <Flex align="center" gap={8} justify="end">
                <SaveIndicator state={save.state} />
                <Tooltip title="Salvar agora (Ctrl+S)">
                  <Button
                    aria-label="Salvar"
                    icon={<Save {...ICON} />}
                    disabled={save.state === 'saved'}
                    onClick={() => void persist()}
                  >
                    {wide ? 'Salvar' : null}
                  </Button>
                </Tooltip>
                <Dropdown
                  trigger={['click']}
                  placement="bottomRight"
                  menu={{
                    items: [
                      { key: 'wfs', icon: <Waypoints {...ICON} />, label: 'Ver workflows do time' },
                      { type: 'divider' },
                      {
                        key: 'del',
                        icon: <Trash2 {...ICON} />,
                        label: 'Excluir time…',
                        danger: true
                      }
                    ],
                    onClick: ({ key }) => {
                      if (key === 'del') remove()
                      if (key === 'wfs') void navigate(`/workflows?team=${team.id}`)
                    }
                  }}
                >
                  <Button aria-label="Mais ações" icon={<Ellipsis {...ICON} />} />
                </Dropdown>
              </Flex>
            </Flex>
            <Tabs
              activeKey={tab}
              onChange={(key) => setTab(key as TeamTab)}
              items={tabs}
              size={narrow ? 'small' : undefined}
              tabBarStyle={{ marginBottom: 0 }}
            />
          </div>
          {soon ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={soon}
              style={{ padding: '32px 0' }}
            />
          ) : (
            <TeamConfigTab team={team} onChange={change} onDelete={remove} />
          )}
        </Flex>
      </PageContainer>
    </div>
  )
}
