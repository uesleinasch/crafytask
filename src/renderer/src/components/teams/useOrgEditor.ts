import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { App } from 'antd'
import type { Agent, Workflow } from '@shared/types'
import type { WfCanvasApi } from '@renderer/components/workflow/WfCanvas'
import type { Selection } from '@renderer/components/workflow/workflowEditor'
import type { UseSaveState } from '@renderer/components/workflow/useSaveState'
import { errorMessage } from '@renderer/components/settings/settingsStatus'
import { useEditHistory } from '@renderer/components/workflow/useEditHistory'
import { useClaudeAgents, type UseClaudeAgentsReturn } from '@renderer/hooks/useClaudeAgents'
import {
  arrangeIfStacked,
  canSave,
  orgIssues,
  orgPayload,
  realId,
  savableDraft,
  toDraft,
  type OrgDraft,
  type OrgIssue
} from './orgChart'

const AUTOSAVE_MS = 1500

export interface OrgEditor {
  members: OrgDraft[] | null
  loadError: unknown
  agents: Agent[]
  claude: UseClaudeAgentsReturn
  workflows: Workflow[]
  issues: OrgIssue[]
  selection: Selection
  setSelection: (selection: Selection) => void
  panelOpen: boolean
  setPanelOpen: (open: boolean) => void
  canvas: React.RefObject<WfCanvasApi | null>
  change: (update: (members: OrgDraft[]) => OrgDraft[], key?: string) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  pick: (issue: OrgIssue) => void
  persist: () => Promise<void>
  savedId: (id: number) => number
}

export function useOrgEditor(
  teamId: number,
  save: UseSaveState,
  initialMember: number | null
): OrgEditor {
  const { message } = App.useApp()
  const [members, setMembers] = useState<OrgDraft[] | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [selection, setSelection] = useState<Selection>(
    initialMember ? { kind: 'node', id: String(initialMember) } : null
  )
  const [panelOpen, setPanelOpen] = useState(false)
  const canvas = useRef<WfCanvasApi | null>(null)
  const latest = useRef<OrgDraft[] | null>(null)
  const dirty = useRef(false)
  const saved = useRef(new Map<number, number>())
  const queue = useRef<Promise<void>>(Promise.resolve())
  const { record, undo, redo, canUndo, canRedo } = useEditHistory<OrgDraft[]>()
  const { track, markDirty } = save

  useEffect(() => {
    window.api
      .listMembers(teamId)
      .then((list) => {
        const draft = arrangeIfStacked(list.map(toDraft))
        latest.current = draft
        setMembers(draft)
      })
      .catch(setLoadError)
  }, [teamId])

  useEffect(() => {
    const load = (): void =>
      void Promise.all([window.api.listAgents(), window.api.listWorkflows()])
        .then(([a, w]) => {
          setAgents(a)
          setWorkflows(w)
        })
        .catch((error) =>
          message.error(`Não consegui carregar os agentes e workflows: ${errorMessage(error)}`)
        )
    load()
    return window.api.onWorkflowsRefresh(load)
  }, [message])

  const put = useCallback(
    (next: OrgDraft[]) => {
      latest.current = next
      dirty.current = true
      markDirty()
      setMembers(next)
    },
    [markDirty]
  )

  const change = useCallback(
    (update: (members: OrgDraft[]) => OrgDraft[], key?: string) => {
      const previous = latest.current
      if (!previous) return
      const next = update(previous)
      if (next === previous) return
      record(previous, key)
      put(next)
    },
    [record, put]
  )

  const travel = (step: (current: OrgDraft[]) => OrgDraft[] | null): void => {
    const next = latest.current && step(latest.current)
    if (!next) return
    put(next)
    setSelection((s) => (s?.kind === 'node' && !next.some((m) => String(m.id) === s.id) ? null : s))
  }

  const persist = useCallback(async () => {
    const write = async (): Promise<void> => {
      const draft = latest.current && savableDraft(latest.current)
      if (!dirty.current || !draft || !canSave(draft)) return
      dirty.current = false
      await track(
        window.api
          .saveTeamOrg(teamId, orgPayload(draft, saved.current))
          .then((pairs) => pairs.forEach(([from, to]) => saved.current.set(from, to)))
          .catch((error: unknown) => {
            dirty.current = true
            throw error
          })
      )
    }
    queue.current = queue.current.then(write)
    await queue.current
  }, [teamId, track])

  useEffect(() => {
    if (!dirty.current) return
    const timer = setTimeout(() => void persist(), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [members, persist])

  useEffect(() => {
    const pending = dirty
    const current = latest
    const ids = saved.current
    return () => {
      const draft = current.current && savableDraft(current.current)
      if (pending.current && draft && canSave(draft))
        void window.api
          .saveTeamOrg(teamId, orgPayload(draft, ids))
          .catch((error) => console.error('Falha ao salvar o organograma ao sair:', error))
    }
  }, [teamId])

  const claude = useClaudeAgents(agents)
  const issues = useMemo(
    () => (members ? orgIssues(members, agents, claude.found) : []),
    [members, agents, claude.found]
  )

  const pick = (issue: OrgIssue): void => {
    if (!issue.node_id) return
    setSelection({ kind: 'node', id: issue.node_id })
    canvas.current?.focus(issue.node_id)
    setPanelOpen(true)
  }

  return {
    members,
    loadError,
    agents: agents ?? [],
    claude,
    workflows,
    issues,
    selection,
    setSelection,
    panelOpen,
    setPanelOpen,
    canvas,
    change,
    undo: () => travel(undo),
    redo: () => travel(redo),
    canUndo,
    canRedo,
    pick,
    persist,
    savedId: (id) => realId(id, saved.current)
  }
}
