import { useCallback, useEffect, useState } from 'react'
import { useErrorBoundary } from 'react-error-boundary'
import type { ClaudeStatus, Workflow, WorkflowRunSummary } from '@shared/types'

export interface UseWorkflowsReturn {
  workflows: Workflow[] | null
  runs: WorkflowRunSummary[]
}

export function useWorkflows(): UseWorkflowsReturn {
  const { showBoundary } = useErrorBoundary()
  const [workflows, setWorkflows] = useState<Workflow[] | null>(null)
  const [runs, setRuns] = useState<WorkflowRunSummary[]>([])

  const load = useCallback(async () => {
    const [list, recent] = await Promise.all([
      window.api.listWorkflows(),
      window.api.listWorkflowRuns()
    ])
    setWorkflows(list)
    setRuns(recent)
  }, [])

  useEffect(() => {
    const reload = (): void => void load().catch(showBoundary)
    reload()
    const offRefresh = window.api.onWorkflowsRefresh(reload)
    const offRun = window.api.onWorkflowRunEvent((event) => {
      if (event.text === undefined) reload()
    })
    return () => {
      offRefresh()
      offRun()
    }
  }, [load, showBoundary])

  return { workflows, runs }
}

export interface UseClaudeStatusReturn {
  status: ClaudeStatus | null
  checking: boolean
  recheck: () => Promise<ClaudeStatus | null>
}

export function useClaudeStatus(): UseClaudeStatusReturn {
  const [status, setStatus] = useState<ClaudeStatus | null>(null)
  const [checking, setChecking] = useState(true)

  const recheck = useCallback(async () => {
    setChecking(true)
    try {
      const next = await window.api.getClaudeStatus()
      setStatus(next)
      return next
    } catch (error) {
      console.error('Falha ao conferir o Claude Code:', error)
      return null
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void recheck()
  }, [recheck])

  return { status, checking, recheck }
}
