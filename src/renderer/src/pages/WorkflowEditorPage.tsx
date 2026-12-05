import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  App,
  Button,
  Drawer,
  Empty,
  Flex,
  Grid,
  Input,
  Spin,
  Tooltip,
  Typography
} from 'antd'
import {
  ArrowLeft,
  PanelRightOpen,
  Play,
  Plus,
  Save,
  Settings2,
  ShieldAlert,
  UsersRound
} from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import type {
  Agent,
  AgentSkill,
  Project,
  Workflow,
  WorkflowEditorContext,
  WorkflowGraph,
  WorkflowNode,
  WorkflowRunInput,
  WorkflowRunSummary
} from '@shared/types'
import { canConnect, validateWorkflowGraph, type Connection } from '@shared/workflowGraph'
import { RegionBoundary } from '@renderer/components/shell/RegionBoundary'
import { useAgents } from '@renderer/hooks/useAgents'
import { useSkills } from '@renderer/hooks/useSkills'
import { useProjects } from '@renderer/hooks/useProjects'
import { useClaudeStatus } from '@renderer/hooks/useWorkflows'
import { inlineEditStyle } from '@renderer/lib/inlineEdit'
import { SaveIndicator } from '@renderer/components/workflow/CatalogEditor'
import { useSaveState } from '@renderer/components/workflow/useSaveState'
import { RunWorkflowModal } from '@renderer/components/workflow/RunWorkflowModal'
import { RUN_STATES } from '@renderer/components/workflow/runStateMeta'
import { claudeState, runBlockedReason } from '@renderer/components/workflow/workflowCentral'
import {
  WfCanvas,
  type HandleSides,
  type WfCanvasApi
} from '@renderer/components/workflow/WfCanvas'
import { WfNodeCard, type WfView } from '@renderer/components/workflow/WfNode'
import { WfPalette } from '@renderer/components/workflow/WfPalette'
import { WfProps } from '@renderer/components/workflow/WfProps'
import {
  ProblemsButton,
  WfOptions,
  type WorkflowPatch
} from '@renderer/components/workflow/WfOptions'
import {
  addSkill,
  connect,
  createNode,
  graphContext,
  removeSelection,
  stepSessions,
  teamOf,
  type PaletteItem,
  type Selection
} from '@renderer/components/workflow/workflowEditor'
import { errorMessage } from '@renderer/components/settings/settingsStatus'

const ICON = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const AUTOSAVE_MS = 1500
const NO_CONTEXT: WorkflowEditorContext = { teams: [], members: [] }

const toInput = (w: Workflow): WorkflowPatch & { graph: WorkflowGraph } => ({
  name: w.name.trim() || 'Workflow sem nome',
  description: w.description,
  team_id: w.team_id,
  project_id: w.project_id,
  working_dir: w.working_dir?.trim() || null,
  default_model: w.default_model?.trim() || null,
  session_mode: w.session_mode,
  permission_mode: w.permission_mode,
  step_timeout_seconds: w.step_timeout_seconds,
  graph: w.graph
})

export function WorkflowEditorPage(): React.JSX.Element {
  const { id } = useParams()
  const navigate = useNavigate()
  const workflowId = id && /^\d+$/.test(id) ? Number(id) : null
  const [loaded, setLoaded] = useState<Workflow | null | undefined>(undefined)
  const [context, setContext] = useState<WorkflowEditorContext>(NO_CONTEXT)
  const { agents } = useAgents()
  const skills = useSkills()
  const { projects } = useProjects()

  useEffect(() => {
    if (workflowId === null) return setLoaded(null)
    window.api
      .getWorkflow(workflowId)
      .then(setLoaded)
      .catch(() => setLoaded(null))
  }, [workflowId])

  useEffect(() => {
    const load = (): void =>
      void window.api
        .getWorkflowEditorContext()
        .then(setContext)
        .catch((error) => console.error('Falha ao carregar times e membros:', error))
    load()
    return window.api.onWorkflowsRefresh(load)
  }, [])

  if (loaded && agents && skills)
    return (
      <WorkflowEditor
        key={loaded.id}
        initial={loaded}
        agents={agents}
        skills={skills}
        projects={projects}
        context={context}
      />
    )
  return (
    <Flex className="h-full" vertical align="center" justify="center" gap={12}>
      {loaded === null ? (
        <>
          <Empty description="Este workflow não existe mais." />
          <Button icon={<ArrowLeft {...ICON} />} onClick={() => void navigate('/workflows')}>
            Workflows
          </Button>
        </>
      ) : (
        <Spin />
      )}
    </Flex>
  )
}

interface EditorProps {
  initial: Workflow
  agents: Agent[]
  skills: AgentSkill[]
  projects: Project[]
  context: WorkflowEditorContext
}

function WorkflowEditor({
  initial,
  agents,
  skills,
  projects,
  context
}: EditorProps): React.JSX.Element {
  const { message } = App.useApp()
  const navigate = useNavigate()
  const screens = Grid.useBreakpoint()
  const wide = !!screens.xl
  const canEdit = !!screens.md
  const save = useSaveState()
  const [wf, setWf] = useState(initial)
  const [selection, setSelection] = useState<Selection>(null)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [propsOpen, setPropsOpen] = useState(false)
  const [runOpen, setRunOpen] = useState(false)
  const [active, setActive] = useState<WorkflowRunSummary | null>(null)
  const claude = useClaudeStatus()
  const canvas = useRef<WfCanvasApi | null>(null)
  const editor = useRef<HTMLDivElement>(null)
  const latest = useRef(wf)
  const dirty = useRef(false)
  latest.current = wf

  const { track, markDirty } = save
  const persist = useCallback(async () => {
    if (!dirty.current) return
    dirty.current = false
    const w = latest.current
    await track(
      window.api.updateWorkflow(w.id, toInput(w)).catch((error: unknown) => {
        dirty.current = true
        throw error
      })
    )
  }, [track])

  useEffect(() => {
    if (!dirty.current) return
    const t = setTimeout(() => void persist(), AUTOSAVE_MS)
    return () => clearTimeout(t)
  }, [wf, persist])

  useEffect(() => {
    const pending = dirty
    const current = latest
    return () => {
      if (pending.current)
        void window.api
          .updateWorkflow(current.current.id, toInput(current.current))
          .catch((error) => console.error('Falha ao salvar o workflow ao sair:', error))
    }
  }, [])

  useEffect(() => {
    const load = (): void =>
      void window.api
        .listWorkflowRuns({
          workflow_id: initial.id,
          status: ['fila', 'rodando', 'pausada'],
          limit: 1
        })
        .then((runs) => setActive(runs[0] ?? null))
        .catch((error) => console.error('Falha ao carregar as execuções:', error))
    load()
    return window.api.onWorkflowRunEvent((event) => {
      if (event.text === undefined) load()
    })
  }, [initial.id])

  const change = useCallback(
    (patch: WorkflowPatch) => {
      dirty.current = true
      markDirty()
      setWf((w) => ({ ...w, ...patch }))
    },
    [markDirty]
  )
  const setGraph = useCallback(
    (update: (graph: WorkflowGraph) => WorkflowGraph) => {
      dirty.current = true
      markDirty()
      setWf((w) => ({ ...w, graph: update(w.graph) }))
    },
    [markDirty]
  )

  const team = teamOf(context.teams, wf.team_id)
  const members = context.members
  const issues = useMemo(
    () => validateWorkflowGraph(wf.graph, graphContext(wf, agents, members)),
    [wf, agents, members]
  )
  const errors = issues.filter((i) => i.level === 'erro').length
  const sessions = useMemo(
    () => stepSessions(wf.graph, wf.session_mode),
    [wf.graph, wf.session_mode]
  )
  const view = useMemo<WfView>(
    () => ({ workflow: wf, agents, skills, members, team, sessions, issues }),
    [wf, agents, skills, members, team, sessions, issues]
  )
  const renderNode = useCallback(
    (node: WorkflowNode, selected: boolean, sides: HandleSides) => (
      <WfNodeCard node={node} selected={selected} sides={sides} view={view} />
    ),
    [view]
  )

  const addItem = (
    item: PaletteItem,
    at?: { x: number; y: number },
    target?: string | null
  ): void => {
    if (item.kind === 'skill') {
      const nodeId =
        target !== undefined ? target : selection?.kind === 'node' ? selection.id : null
      const node = wf.graph.nodes.find((n) => n.id === nodeId)
      const name = skills.find((s) => s.id === item.id)?.name ?? 'A skill'
      if (node?.type !== 'agente') {
        message.info(
          target === undefined
            ? 'Selecione um nó Agente ou arraste a skill para cima dele.'
            : 'Solte a skill em cima de um nó Agente.'
        )
        return
      }
      const next = addSkill(wf.graph, node.id, item.id, agents)
      if (!next) return void message.info(`Este passo já usa ${name}.`)
      setGraph(() => next)
      message.success(`${name} só neste passo`)
      return
    }
    const name =
      item.kind === 'agent'
        ? agents.find((a) => a.id === item.id)?.name
        : item.kind === 'member'
          ? members.find((m) => m.id === item.id)?.role
          : undefined
    const node = createNode(
      wf.graph,
      item,
      at ?? canvas.current?.center() ?? { x: 320, y: 160 },
      name
    )
    setGraph((g) => ({ ...g, nodes: [...g.nodes, node] }))
    setSelection({ kind: 'node', id: node.id })
    setPaletteOpen(false)
  }

  const onDropItem = (data: string, at: { x: number; y: number }, target: string | null): void => {
    try {
      addItem(JSON.parse(data) as PaletteItem, { x: at.x - 40, y: at.y - 24 }, target)
    } catch {
      message.error('Não reconheci o item arrastado.')
    }
  }

  const onConnect = (conn: Connection): void => {
    const result = connect(wf.graph, conn)
    if ('error' in result) return void message.warning(result.error)
    setGraph(() => result.graph)
    if (result.loop)
      message.info(
        'Laço criado: volta até 3 vezes. Clique na ligação tracejada para mudar o limite.'
      )
  }

  const remove = (): void => {
    const node = selection?.kind === 'node' && wf.graph.nodes.find((n) => n.id === selection.id)
    if (node && node.type === 'inicio')
      return void message.info('O Início nasce com o workflow e não pode ser apagado.')
    setGraph((g) => removeSelection(g, selection))
    setSelection(null)
  }

  const pick = (issue: (typeof issues)[number]): void => {
    if (issue.node_id) {
      setSelection({ kind: 'node', id: issue.node_id })
      canvas.current?.focus(issue.node_id)
    } else if (issue.edge_id) setSelection({ kind: 'edge', id: issue.edge_id })
    if (!wide) setPropsOpen(true)
  }

  const blocked = runBlockedReason(claude.status ? claudeState(claude.status, new Date()) : null)
  const tryRun = async (): Promise<void> => {
    if (errors)
      return void message.error(
        `Corrija ${errors} ${errors === 1 ? 'erro' : 'erros'} para rodar. O workflow fica salvo como rascunho.`
      )
    await persist()
    setRunOpen(true)
  }
  const startRun = async (input: WorkflowRunInput): Promise<void> => {
    try {
      const created = await window.api.runWorkflow(input)
      setRunOpen(false)
      if (active)
        message.info(`Execução #${created.id} na fila: ${wf.name} já tem uma em andamento.`)
      else message.success(`Execução #${created.id} de ${wf.name} disparada.`)
    } catch (error) {
      message.error(`Não consegui rodar: ${errorMessage(error)}`)
    }
  }

  const keys = useRef({ persist, tryRun, remove })
  keys.current = { persist, tryRun, remove }
  const hasSelection = useRef(selection)
  hasSelection.current = selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void keys.current.persist()
        return
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault()
        void keys.current.tryRun()
        return
      }
      const el = e.target as HTMLElement
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable
      if (typing || !(el === document.body || editor.current?.contains(el))) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && hasSelection.current) {
        e.preventDefault()
        keys.current.remove()
      } else if (e.key === 'Escape') setSelection(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const project = projects.find((p) => p.id === wf.project_id)
  const total = (wf.permission_mode ?? team?.permission_mode) === 'total'
  const runTip = errors
    ? `Corrija ${errors} ${errors === 1 ? 'erro' : 'erros'} para rodar`
    : (blocked ??
      (active
        ? 'Já há uma execução em andamento: esta entra na fila (Ctrl+Enter)'
        : 'Rodar (Ctrl+Enter)'))
  const activeState = active ? RUN_STATES[active.status] : null

  const palette = (
    <RegionBoundary region="paleta" resetKeys={[wf.id]}>
      <WfPalette
        team={team}
        agents={agents}
        skills={skills}
        members={members}
        onAdd={(item) => addItem(item)}
      />
    </RegionBoundary>
  )
  const properties = (
    <RegionBoundary region="propriedades" resetKeys={[selection?.id]}>
      <WfProps
        view={view}
        projects={projects}
        selection={selection}
        onGraph={setGraph}
        onSelect={setSelection}
        onRemove={remove}
        onOptions={() => setOptionsOpen(true)}
      />
    </RegionBoundary>
  )
  const canvasRegion = (
    <RegionBoundary region="canvas do workflow" resetKeys={[wf.id]}>
      <WfCanvas
        graph={wf.graph}
        renderNode={renderNode}
        selection={selection}
        onSelect={setSelection}
        readOnly={!canEdit}
        label={canEdit ? 'Canvas do workflow' : 'Canvas do workflow, só leitura'}
        onGraph={(g) => setGraph(() => g)}
        onConnect={onConnect}
        isValidConnection={(c) => canConnect(wf.graph, c).ok}
        onDropItem={onDropItem}
        apiRef={canvas}
        emptyHint="Arraste um nó da paleta para o canvas e ligue o Início a ele"
      />
    </RegionBoundary>
  )

  return (
    <div ref={editor} className={`ct-wf-editor h-full${screens.md ? '' : ' narrow'}`}>
      <div className="ct-wf-head">
        <Flex align="center" gap={4} style={{ minWidth: 0 }}>
          <Button
            size="small"
            type="text"
            icon={<ArrowLeft {...ICON} />}
            onClick={() => void navigate('/workflows')}
            style={{ marginInline: -7 }}
          >
            Workflows
          </Button>
          {project && (
            <>
              <Typography.Text type="secondary">/</Typography.Text>
              <Button
                size="small"
                type="text"
                onClick={() => void navigate(`/project/${project.id}`)}
                style={{ minWidth: 0, maxWidth: 260 }}
              >
                <Typography.Text type="secondary" ellipsis={{ tooltip: project.name }}>
                  {project.name}
                </Typography.Text>
              </Button>
            </>
          )}
        </Flex>
        <Flex align="center" gap={8} wrap="wrap" style={{ minWidth: 0 }}>
          <Flex align="center" gap={8} style={{ flex: '1 1 280px', minWidth: 0 }}>
            <Input
              variant="borderless"
              value={wf.name}
              placeholder="Workflow sem nome"
              aria-label="Nome do workflow"
              title={wf.name}
              onChange={(e) => change({ name: e.target.value })}
              onPressEnter={(e) => e.currentTarget.blur()}
              style={inlineEditStyle({
                fontSize: 16,
                fontWeight: 600,
                flex: '0 1 420px',
                minWidth: 120
              })}
            />
            <span className="ct-wf-team">
              <UsersRound {...ICON} />
              <Typography.Text type="secondary" ellipsis={{ tooltip: team?.name ?? 'Global' }}>
                {team?.name ?? 'Global'}
              </Typography.Text>
            </span>
            {total && (
              <Tooltip title="Roda com --dangerously-skip-permissions. Mude em Opções.">
                <Typography.Text type="warning" style={{ whiteSpace: 'nowrap' }}>
                  <ShieldAlert {...ICON} style={{ verticalAlign: -2 }} /> Acesso total
                </Typography.Text>
              </Tooltip>
            )}
            {active && activeState && (
              <Tooltip title="Ver a execução em andamento">
                <Button
                  size="small"
                  shape="round"
                  icon={
                    active.status === 'rodando' ? (
                      <span className="ct-wf-live ct-live" aria-hidden />
                    ) : (
                      <activeState.icon {...ICON} />
                    )
                  }
                  onClick={() => void navigate(`/workflows/runs/${active.id}`)}
                >
                  <span className="ct-wf-mono">#{active.id}</span> {activeState.label.toLowerCase()}
                </Button>
              </Tooltip>
            )}
          </Flex>
          <Flex align="center" gap={8} wrap="wrap" justify="end">
            <SaveIndicator state={save.state} />
            <ProblemsButton issues={issues} graph={wf.graph} compact={!wide} onPick={pick} />
            <Tooltip title={wide ? '' : 'Opções do workflow'}>
              <Button
                aria-label="Opções do workflow"
                icon={<Settings2 {...ICON} />}
                onClick={() => setOptionsOpen(true)}
              >
                {wide ? 'Opções' : null}
              </Button>
            </Tooltip>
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
            <Tooltip title={runTip}>
              <Button
                type="primary"
                icon={<Play {...ICON} />}
                disabled={errors > 0 || !!blocked}
                onClick={() => void tryRun()}
              >
                Rodar
              </Button>
            </Tooltip>
          </Flex>
        </Flex>
      </div>
      {wide ? (
        <div className="ct-wf-body">
          <aside className="ct-wf-panel" aria-label="Paleta">
            {palette}
          </aside>
          {canvasRegion}
          <aside className="ct-wf-panel" aria-label="Propriedades">
            {properties}
          </aside>
        </div>
      ) : (
        <Flex vertical gap={12} style={{ flex: 1, minHeight: 0 }}>
          {canEdit ? (
            <Flex gap={8}>
              <Button icon={<Plus {...ICON} />} onClick={() => setPaletteOpen(true)}>
                Adicionar nó
              </Button>
              <Button icon={<PanelRightOpen {...ICON} />} onClick={() => setPropsOpen(true)}>
                Propriedades
              </Button>
            </Flex>
          ) : (
            <Alert
              type="info"
              showIcon
              message="Para editar o canvas, use uma janela com pelo menos 768px. Aqui dá para ver, rodar e mudar as opções."
            />
          )}
          <div className="ct-wf-body narrow">{canvasRegion}</div>
          <Drawer
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            placement="left"
            size={280}
            title={null}
            closable={false}
            styles={{ body: { padding: 0 } }}
          >
            {palette}
          </Drawer>
          <Drawer
            open={propsOpen}
            onClose={() => setPropsOpen(false)}
            size={Math.min(380, window.innerWidth)}
            title={null}
            closable={false}
            styles={{ body: { padding: 0 } }}
          >
            {properties}
          </Drawer>
        </Flex>
      )}
      <WfOptions
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        workflow={wf}
        teams={context.teams}
        projects={projects}
        onChange={change}
      />
      <RunWorkflowModal
        workflow={runOpen ? wf : null}
        active={active}
        blocked={blocked}
        onClose={() => setRunOpen(false)}
        onRun={startRun}
      />
    </div>
  )
}
