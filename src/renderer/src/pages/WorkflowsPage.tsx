import { useMemo, useState } from 'react'
import {
  Alert,
  App,
  Button,
  Empty,
  Flex,
  Grid,
  Input,
  Segmented,
  Select,
  Spin,
  Tabs,
  Tooltip,
  Typography,
  theme,
  type MenuProps
} from 'antd'
import {
  Bot,
  CalendarClock,
  CirclePause,
  CopyPlus,
  History,
  LayoutGrid,
  Play,
  Plus,
  Lock,
  Puzzle,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  UsersRound,
  Waypoints,
  type LucideIcon
} from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Workflow, WorkflowRunInput } from '@shared/types'
import { PageContainer } from '@renderer/components/shell/PageContainer'
import { RegionBoundary } from '@renderer/components/shell/RegionBoundary'
import { LiveDot } from '@renderer/components/chips/LiveDot'
import { usePersistedState } from '@renderer/hooks/usePersistedState'
import { useProjects } from '@renderer/hooks/useProjects'
import { useAgents } from '@renderer/hooks/useAgents'
import { useSkills } from '@renderer/hooks/useSkills'
import { useTeams } from '@renderer/hooks/useTeams'
import { TeamLabel } from '@renderer/components/teams/TeamLabel'
import { useClaudeDiscovery, useClaudeStatus, useWorkflows } from '@renderer/hooks/useWorkflows'
import { AgentTable, SkillTable } from '@renderer/components/workflow/CatalogTables'
import {
  NEW_ITEM,
  catalogRows,
  filterCatalog,
  type CatalogKind,
  type SourceFilter
} from '@renderer/components/workflow/catalog'
import { useCatalogDelete } from '@renderer/components/workflow/catalogDelete'
import {
  ClaudeStatusAlert,
  ClaudeStatusButton
} from '@renderer/components/workflow/ClaudeCodeStatus'
import { RunWorkflowModal } from '@renderer/components/workflow/RunWorkflowModal'
import { RunsTab } from '@renderer/components/workflow/RunsTab'
import { WorkflowCards, WorkflowTable } from '@renderer/components/workflow/WorkflowList'
import {
  NO_RUNS,
  claudeState,
  filterWorkflows,
  isActiveRun,
  ranInLastWeek,
  runBlockedReason,
  runStatsByWorkflow,
  scheduleLabel,
  type TeamFilter
} from '@renderer/components/workflow/workflowCentral'

type WorkflowsTab = 'workflows' | 'agents' | 'skills' | 'runs'
type WorkflowsView = 'cards' | 'table'

const ICON = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const

const TABS: { key: WorkflowsTab; label: string; icon: LucideIcon }[] = [
  { key: 'workflows', label: 'Workflows', icon: Waypoints },
  { key: 'agents', label: 'Agentes', icon: Bot },
  { key: 'skills', label: 'Skills', icon: Puzzle },
  { key: 'runs', label: 'Execuções', icon: History }
]

const isTab = (value: string | null): value is WorkflowsTab => TABS.some((t) => t.key === value)

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function WorkflowsPage(): React.JSX.Element {
  const { token } = theme.useToken()
  const screens = Grid.useBreakpoint()
  const narrow = screens.md === false
  const navigate = useNavigate()
  const { message, modal } = App.useApp()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: WorkflowsTab = isTab(tabParam) ? tabParam : 'workflows'
  const setTab = (next: WorkflowsTab): void =>
    setParams(next === 'workflows' ? {} : { tab: next }, { replace: true })

  const { workflows, runs } = useWorkflows()
  const { projects } = useProjects()
  const claude = useClaudeStatus()
  const [storedView, setView] = usePersistedState<WorkflowsView>('ticktask:workflows-view', 'table')
  const view: WorkflowsView = narrow ? 'cards' : storedView
  const teams = useTeams(true) ?? []
  const [team, setTeam] = useState<TeamFilter>(() => {
    const fromParam = Number(params.get('team'))
    return Number.isInteger(fromParam) && fromParam > 0 ? fromParam : 'all'
  })
  const [projectId, setProjectId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [runTarget, setRunTarget] = useState<Workflow | null>(null)
  const [source, setSource] = useState<SourceFilter>('all')
  const { agents, usage } = useAgents()
  const skills = useSkills()
  const discovery = useClaudeDiscovery()
  const catalogDelete = useCatalogDelete()

  const now = new Date()
  const stats = useMemo(() => runStatsByWorkflow(runs, new Date()), [runs])
  const state = claude.status ? claudeState(claude.status, now) : null
  const blocked = runBlockedReason(state)

  const all = workflows ?? []
  const inTeam = filterWorkflows(all, { team, projectId: null, search: '' })
  const rows = filterWorkflows(all, { team, projectId, search })
  const teamIds = new Set(inTeam.map((w) => w.id))
  const teamRuns = runs.filter((r) => teamIds.has(r.workflow_id))
  const runs7 = teamRuns.filter((r) => ranInLastWeek(r, now)).length
  const actives = teamRuns.filter(isActiveRun).length
  const usedProjects = projects.filter((p) => all.some((w) => w.project_id === p.id))
  const filtered = projectId !== null || search.trim() !== ''

  const agentList = agents ?? []
  const skillList = skills ?? []
  const agentRows = filterCatalog(catalogRows(agentList, discovery.found.agents), {
    team,
    source: 'all',
    search: ''
  })
  const skillRows = filterCatalog(catalogRows(skillList, discovery.found.skills), {
    team,
    source: 'all',
    search: ''
  })
  const catalogFilter = { team, source, search }
  const catalogFiltered = source !== 'all' || search.trim() !== ''

  const openWorkflow = (id: number): void => void navigate(`/workflows/${id}`)
  const openRun = (id: number): void => void navigate(`/workflows/runs/${id}`)

  const createWorkflow = async (): Promise<void> => {
    try {
      const created = await window.api.createWorkflow({ name: 'Novo workflow' })
      openWorkflow(created.id)
    } catch (error) {
      message.error(`Não consegui criar o workflow: ${errorText(error)}`)
    }
  }

  const startRun = async (input: WorkflowRunInput): Promise<void> => {
    const target = runTarget
    if (!target) return
    const queued = !!(stats.get(target.id) ?? NO_RUNS).active
    try {
      const created = await window.api.runWorkflow(input)
      setRunTarget(null)
      if (queued)
        message.info(`Execução #${created.id} na fila: ${target.name} já tem uma em andamento.`)
      else message.success(`Execução #${created.id} de ${target.name} disparada.`)
    } catch (error) {
      message.error(`Não consegui rodar: ${errorText(error)}`)
    }
  }

  const menuFor = (w: Workflow): MenuProps => ({
    items: [
      { key: 'open', icon: <Waypoints {...ICON} />, label: 'Abrir' },
      { key: 'run', icon: <Play {...ICON} />, label: 'Rodar…', disabled: !!blocked },
      { key: 'dup', icon: <CopyPlus {...ICON} />, label: 'Duplicar' },
      ...(w.schedule
        ? [
            {
              key: 'sched',
              icon: w.schedule_enabled ? <CirclePause {...ICON} /> : <CalendarClock {...ICON} />,
              label: w.schedule_enabled ? 'Pausar agenda' : 'Retomar agenda'
            }
          ]
        : []),
      { type: 'divider' as const },
      { key: 'del', icon: <Trash2 {...ICON} />, label: 'Excluir…', danger: true }
    ],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation()
      if (key === 'open') openWorkflow(w.id)
      if (key === 'run') setRunTarget(w)
      if (key === 'dup')
        window.api
          .duplicateWorkflow(w.id)
          .then((copy) => message.success(`Cópia criada: ${copy.name}`))
          .catch((error) => message.error(`Não consegui duplicar: ${errorText(error)}`))
      if (key === 'sched')
        window.api
          .updateWorkflow(w.id, { schedule_enabled: !w.schedule_enabled })
          .then(() =>
            message.success(
              w.schedule_enabled
                ? 'Agenda pausada. O workflow ainda roda à mão.'
                : `Agenda retomada: ${w.schedule ? scheduleLabel(w.schedule) : ''}`
            )
          )
          .catch((error) => message.error(`Não consegui mudar a agenda: ${errorText(error)}`))
      if (key === 'del')
        modal.confirm({
          title: `Excluir o workflow ${w.name}?`,
          content:
            'O histórico de execuções dele também sai. Tasks que usam este workflow ficam sem workflow.',
          okText: 'Excluir',
          okButtonProps: { danger: true },
          cancelText: 'Cancelar',
          onOk: async () => {
            try {
              await window.api.deleteWorkflow(w.id)
              message.success('Workflow excluído.')
            } catch (error) {
              message.error(`Não consegui excluir: ${errorText(error)}`)
            }
          }
        })
    }
  })

  const countTag = (n: number): React.ReactNode => (
    <span
      style={{
        fontFamily: token.fontFamilyCode,
        fontVariantNumeric: 'tabular-nums',
        fontSize: 12,
        lineHeight: '18px',
        color: token.colorTextTertiary,
        background: token.colorBgLayout,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadiusSM,
        padding: '0 6px'
      }}
    >
      {n}
    </span>
  )

  const tabItems = TABS.map(({ key, label, icon: Icon }) => ({
    key,
    label: (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Icon size={16} strokeWidth={1.75} color={token.colorTextSecondary} aria-hidden />
        {label}
        {key === 'runs' && actives > 0 && (
          <Tooltip title={`${actives} em andamento`}>
            <span style={{ display: 'inline-flex' }}>
              <LiveDot label={`${actives} em andamento`} />
            </span>
          </Tooltip>
        )}
        {key === 'workflows' && countTag(rows.length)}
        {key === 'agents' && countTag(agentRows.length)}
        {key === 'skills' && countTag(skillRows.length)}
        {key === 'runs' && countTag(runs7)}
      </span>
    )
  }))

  const listProps = {
    workflows: rows,
    teams,
    stats,
    blocked,
    menuFor,
    onOpen: openWorkflow,
    onOpenRun: openRun,
    onRun: setRunTarget
  }

  const searchCatalog = async (kind: CatalogKind): Promise<void> => {
    const found = await discovery.search()
    if (!found) {
      message.error('Não consegui procurar no Claude Code.')
      return
    }
    const n = found[kind].length
    message.success(
      kind === 'agents'
        ? `${n} ${n === 1 ? 'agente do Claude Code encontrado' : 'agentes do Claude Code encontrados'}`
        : `${n} ${n === 1 ? 'skill do Claude Code encontrada' : 'skills do Claude Code encontradas'}`
    )
  }

  const catalogToolbar = (kind: CatalogKind): React.ReactNode => {
    const agentsTab = kind === 'agents'
    return (
      <Flex gap={8} wrap="wrap" align="center" style={{ marginBottom: 12 }}>
        <Input
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={agentsTab ? 'Buscar agentes' : 'Buscar skills'}
          aria-label={agentsTab ? 'Buscar agentes' : 'Buscar skills'}
          prefix={<Search size={16} strokeWidth={1.75} aria-hidden />}
          style={{ flex: '1 1 220px', maxWidth: 340 }}
        />
        <Segmented<SourceFilter>
          value={source}
          onChange={setSource}
          aria-label="Origem"
          options={[
            { value: 'all', label: 'Todos' },
            { value: 'local', label: 'CrafyTask' },
            { value: 'claude', icon: <Lock {...ICON} />, label: 'Claude Code' }
          ]}
        />
        <div style={{ flex: 1 }} />
        <Tooltip
          title={`Procura ${agentsTab ? 'agentes' : 'skills'} em ~/.claude, nas pastas dos projetos e nos plugins`}
        >
          <Button
            icon={<RefreshCw {...ICON} />}
            loading={discovery.searching}
            aria-label="Procurar no Claude Code"
            onClick={() => void searchCatalog(kind)}
          >
            {screens.lg ? 'Procurar no Claude Code' : null}
          </Button>
        </Tooltip>
        <Button
          type="primary"
          icon={<Plus {...ICON} />}
          aria-label={agentsTab ? 'Novo agente' : 'Nova skill'}
          onClick={() => void navigate(`/workflows/${kind}/${NEW_ITEM}`)}
        >
          {screens.sm ? (agentsTab ? 'Novo agente' : 'Nova skill') : null}
        </Button>
      </Flex>
    )
  }

  const noLocalAlert = (kind: CatalogKind): React.ReactNode => {
    const agentsTab = kind === 'agents'
    if ((agentsTab ? agentList : skillList).some((item) => item.source === 'local')) return null
    return (
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={
          agentsTab ? 'Nenhum agente do CrafyTask ainda' : 'Nenhuma skill do CrafyTask ainda'
        }
        description={
          agentsTab
            ? 'Os agentes do Claude Code aparecem aqui sozinhos, só para leitura. Crie um agente para dar instruções, modelo e ferramentas próprias.'
            : 'Skills instaladas no Claude Code aparecem aqui, só para leitura. Uma skill diz ao agente quando e como fazer algo.'
        }
        action={
          <Button
            size="small"
            type="primary"
            onClick={() => void navigate(`/workflows/${kind}/${NEW_ITEM}`)}
          >
            {agentsTab ? 'Novo agente' : 'Nova skill'}
          </Button>
        }
      />
    )
  }

  const catalogEmpty = (kind: CatalogKind): React.ReactNode => (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      style={{ padding: '32px 0' }}
      description={
        catalogFiltered
          ? kind === 'agents'
            ? 'Nenhum agente com esses filtros.'
            : 'Nenhuma skill com esses filtros.'
          : kind === 'agents'
            ? 'Nenhum agente ainda.'
            : 'Nenhuma skill ainda.'
      }
    >
      {catalogFiltered && (
        <Button
          onClick={() => {
            setSearch('')
            setSource('all')
          }}
        >
          Limpar filtros
        </Button>
      )}
    </Empty>
  )

  const loading = (
    <Flex justify="center" style={{ padding: 48 }}>
      <Spin />
    </Flex>
  )

  let body: React.ReactNode
  if (tab === 'agents') {
    const shown = filterCatalog(agentRows, catalogFilter)
    body = !agents ? (
      loading
    ) : (
      <>
        {catalogToolbar('agents')}
        {noLocalAlert('agents')}
        {shown.length ? (
          <AgentTable
            rows={shown}
            teams={teams}
            agents={agentList}
            skills={skillList}
            usage={usage}
            onOpen={(route) => void navigate(route)}
            onDelete={(agent) => catalogDelete.deleteAgent(agent, usage.get(agent.id))}
          />
        ) : (
          catalogEmpty('agents')
        )}
      </>
    )
  } else if (tab === 'skills') {
    const shown = filterCatalog(skillRows, catalogFilter)
    body = !skills ? (
      loading
    ) : (
      <>
        {catalogToolbar('skills')}
        {noLocalAlert('skills')}
        {shown.length ? (
          <SkillTable
            rows={shown}
            teams={teams}
            skills={skillList}
            agents={agentList}
            onOpen={(route) => void navigate(route)}
            onDelete={(skill) => catalogDelete.deleteSkill(skill, agentList)}
          />
        ) : (
          catalogEmpty('skills')
        )}
      </>
    )
  } else if (tab === 'runs') {
    body = (
      <RegionBoundary region="Execuções">
        <RunsTab
          workflows={inTeam}
          recentRuns={teamRuns}
          scope={team === 'all' ? null : teamIds}
          onOpenRun={openRun}
        />
      </RegionBoundary>
    )
  } else if (!workflows) {
    body = loading
  } else if (rows.length === 0) {
    body = (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        style={{ padding: '32px 0' }}
        description={
          filtered ? (
            projectId === null ? (
              'Nenhum workflow com essa busca.'
            ) : (
              'Nenhum workflow com esses filtros.'
            )
          ) : (
            <span>
              Nenhum workflow ainda.
              <br />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Monte um no canvas ou peça ao Claude Code pelo MCP: “crie um workflow que revisa
                meus PRs”.
              </Typography.Text>
            </span>
          )
        }
      >
        {filtered ? (
          <Button
            onClick={() => {
              setSearch('')
              setProjectId(null)
            }}
          >
            {projectId === null ? 'Limpar busca' : 'Limpar filtros'}
          </Button>
        ) : (
          <Button type="primary" icon={<Plus {...ICON} />} onClick={() => void createWorkflow()}>
            Novo workflow
          </Button>
        )}
      </Empty>
    )
  } else {
    body = view === 'cards' ? <WorkflowCards {...listProps} /> : <WorkflowTable {...listProps} />
  }

  return (
    <div className="h-full overflow-y-auto">
      <PageContainer>
        <Flex gap={8} wrap="wrap" align="center" style={{ marginBottom: 8 }}>
          <UsersRound {...ICON} style={{ color: token.colorTextTertiary }} />
          <Select<TeamFilter>
            value={team}
            onChange={setTeam}
            style={{ width: 200 }}
            aria-label="Time"
            options={[
              { value: 'all', label: 'Todos os times' },
              { value: 'global', label: <TeamLabel team={null} /> },
              ...teams.map((t) => ({ value: t.id, label: <TeamLabel team={t} /> }))
            ]}
          />
          <Tooltip title="Criar e configurar times: organograma, entrada, fila e limites">
            <Button
              icon={<UsersRound {...ICON} />}
              aria-label="Times"
              onClick={() => void navigate('/teams')}
            >
              {screens.sm ? 'Times' : null}
            </Button>
          </Tooltip>
          {usedProjects.length > 0 && (
            <Select<number>
              allowClear
              value={projectId ?? undefined}
              onChange={(value?: number) => setProjectId(value ?? null)}
              placeholder="Todos os projetos"
              style={{ width: 200 }}
              aria-label="Projeto"
              options={usedProjects.map((p) => ({ value: p.id, label: p.name }))}
            />
          )}
          <span style={{ flex: 1 }} />
          <ClaudeStatusButton
            status={claude.status}
            checking={claude.checking}
            compact={!screens.lg}
            onRecheck={claude.recheck}
          />
        </Flex>
        <ClaudeStatusAlert
          status={claude.status}
          checking={claude.checking}
          onRecheck={claude.recheck}
          onPickBinary={claude.pickBinary}
        />
        {narrow ? (
          <Select<WorkflowsTab>
            value={tab}
            onChange={setTab}
            style={{ width: '100%', marginBottom: 12 }}
            aria-label="Aba"
            options={tabItems.map((item) => ({ value: item.key, label: item.label }))}
          />
        ) : (
          <Tabs
            activeKey={tab}
            onChange={(key) => setTab(key as WorkflowsTab)}
            items={tabItems}
            style={{ marginBottom: 4 }}
          />
        )}
        {tab === 'workflows' && (
          <Flex gap={8} wrap="wrap" align="center" style={{ marginBottom: 12 }}>
            <Input
              allowClear
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar workflows"
              aria-label="Buscar workflows"
              prefix={<Search size={16} strokeWidth={1.75} aria-hidden />}
              style={{ flex: '1 1 220px', maxWidth: 340 }}
            />
            <div style={{ flex: 1 }} />
            {!narrow && (
              <Segmented<WorkflowsView>
                value={view}
                onChange={setView}
                aria-label="Visualização"
                options={[
                  {
                    value: 'cards',
                    icon: <LayoutGrid {...ICON} />,
                    label: screens.lg ? 'Cards' : undefined,
                    title: 'Cards'
                  },
                  {
                    value: 'table',
                    icon: <Table2 {...ICON} />,
                    label: screens.lg ? 'Tabela' : undefined,
                    title: 'Tabela'
                  }
                ]}
              />
            )}
            <Button
              type="primary"
              icon={<Plus {...ICON} />}
              aria-label="Novo workflow"
              onClick={() => void createWorkflow()}
            >
              {screens.sm ? 'Novo workflow' : null}
            </Button>
          </Flex>
        )}
        {body}
      </PageContainer>
      <RunWorkflowModal
        workflow={runTarget}
        active={runTarget ? (stats.get(runTarget.id) ?? NO_RUNS).active : null}
        blocked={blocked}
        onClose={() => setRunTarget(null)}
        onRun={startRun}
      />
    </div>
  )
}
